/**
 * Generate narration with morioki (AivisSpeech Engine, ノーマル).
 * The voice is required: failed synthesis stops before rendering/posting, without an Edge fallback.
 * Output: public/audio/*.mp3 + output/audio-durations.json
 *
 * Usage:
 *   node scripts/generate-audio.mjs                         # use hardcoded defaults
 *   node scripts/generate-audio.mjs --data=output/trending-data.json  # from data file
 *   node scripts/generate-audio.mjs --rate=+25%             # same voice, faster for a long video
 */

import { synthesizeOnce } from "./aivis-tts.mjs";
import { forSpeech } from "./tts-reading.mjs";
import { readFileSync, writeFileSync, mkdirSync, statSync, rmSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");
const audioDir = join(rootDir, "public", "audio");
const outputDir = join(rootDir, "output");

const voiceArg = process.argv.find((a) => a.startsWith("--voice="));
const requestedVoice = voiceArg?.slice("--voice=".length) || process.env.TTS_VOICE || "morioki";
// Preserve the pipeline's +15% / +25% / +35% duration-retry steps in the same voice.
const rateArg = process.argv.find((a) => a.startsWith("--rate="))?.split("=")[1];
const speakingRate = /^[+-]\d{1,2}%$/.test(rateArg || "") ? rateArg : "+15%";
const speedScale = 1 + Number(speakingRate.slice(0, -1)) / 100;
const TTS_BUDGET_MS = 4 * 60_000;

// Default narrations (fallback when no --data is provided)
const defaultNarrations = [
  {
    filename: "opening",
    text: "OPEN GROUND Coffee。今日のコーヒー豆知識をお届けします。",
  },
  {
    filename: "project-1",
    text: "今日のコーヒー豆知識。エチオピア、イルガチェフェ。コーヒー発祥の地エチオピアを代表する銘柄。フローラルで紅茶のような華やかな香りが特徴です。",
  },
  {
    filename: "project-2",
    text: "標高1800メートルから2200メートルの高地で栽培され、ウォッシュド精製が主流。ジャスミンやベルガモットのような花の香り、レモンやピーチのような果実味が楽しめます。浅煎りでその個性が最も引き立ちます。",
  },
  {
    filename: "project-3",
    text: "この豆のキーワードは、アフリカ、フローラル、浅煎り向き。ぜひ試してみてください。",
  },
  {
    filename: "ending",
    text: "以上、今日のコーヒー豆知識でした。フォローといいねで、毎日のコーヒー情報をチェックしましょう。",
  },
];

function loadNarrations() {
  const dataArg = process.argv.find((a) => a.startsWith("--data="));
  if (!dataArg) return defaultNarrations;

  const dataPath = dataArg.split("=")[1];
  const data = JSON.parse(readFileSync(dataPath, "utf-8"));

  const narrations = [];
  if (data.openingNarration && data.openingNarration.trim()) {
    narrations.push({ filename: "opening", text: data.openingNarration });
  }
  data.projects.forEach((p, i) => {
    narrations.push({ filename: `project-${i + 1}`, text: p.narration });
  });
  narrations.push({ filename: "ending", text: data.endingNarration });

  return narrations;
}

function getAudioDuration(filePath) {
  // AivisSpeech client returns 48 kbps CBR MP3 = ~6000 bytes/sec.
  const size = statSync(filePath).size;
  return Math.round((size / 6000) * 100) / 100;
}

// The pipeline shares this deadline across its faster/shorter re-synthesis passes.
const deadlineFromEnv = process.env.MORIOKI_DEADLINE_MS === undefined ? null : Number(process.env.MORIOKI_DEADLINE_MS);
const deadline = Math.min(Date.now() + TTS_BUDGET_MS, deadlineFromEnv ?? Infinity);
const TTS_ATTEMPTS = 2;

async function synthesize(text, outputPath) {
  const errors = [];
  for (let attempt = 1; attempt <= TTS_ATTEMPTS; attempt++) {
    try {
      // the voice gets kana for the words in data/tts-readings.json; the subtitle words keep the original spelling
      const speech = forSpeech(text);
      if (deadline <= Date.now()) throw new Error("morioki narration exceeded its shared four-minute budget");
      const { audio, words } = await synthesizeOnce(speech.spoken, {
        speakerName: "morioki", styleName: "ノーマル", speedScale, timeoutMs: 60_000, deadline,
      });
      writeFileSync(outputPath, audio);
      return { bytes: audio.length, wordBoundaries: speech.restoreWords(words) };
    } catch (err) {
      errors.push(err.message);
      console.error(`\n  TTS attempt ${attempt}/${TTS_ATTEMPTS} failed: ${err.message}`);
      const left = deadline - Date.now();
      if (left <= 0) break;
      if (attempt < TTS_ATTEMPTS) await new Promise((r) => setTimeout(r, Math.min(2000 * attempt, left)));
    }
  }
  throw new Error(
    `morioki の音声を生成できません: 最大 ${TTS_ATTEMPTS} 回試行、全体4分の上限 — ${errors.join(" / ")}`,
  );
}

async function main() {
  mkdirSync(audioDir, { recursive: true });
  mkdirSync(outputDir, { recursive: true });

  for (const name of ["audio-durations.json", "subtitles.json"]) rmSync(join(outputDir, name), { force: true });
  if (requestedVoice.trim().toLowerCase() !== "morioki") throw new Error(`Voice must be morioki; refusing override ${requestedVoice}`);
  if (process.env.AIVIS_READY && process.env.AIVIS_READY !== "success") throw new Error(`morioki is required: AivisSpeech Engine not ready (${process.env.AIVIS_READY})`);
  if (!Number.isFinite(deadline)) throw new Error("Invalid MORIOKI_DEADLINE_MS");
  if (deadline <= Date.now()) throw new Error("morioki narration exceeded its shared four-minute budget");
  const narrations = loadNarrations();

  console.log(`Voice: morioki (AivisSpeech, speedScale ${speedScale}; rate ${speakingRate})`);
  console.log(`Output: ${audioDir}\n`);

  const durations = {};
  const subtitles = {};

  for (let i = 0; i < narrations.length; i++) {
    const { filename, text } = narrations[i];
    const outputPath = join(audioDir, `${filename}.mp3`);

    process.stdout.write(`[${i + 1}/${narrations.length}] ${filename}... `);
    const result = await synthesize(text, outputPath);
    const duration = getAudioDuration(outputPath);
    durations[filename] = duration;
    subtitles[filename] = {
      text,
      words: result.wordBoundaries,
    };
    console.log(`${(result.bytes / 1024).toFixed(0)} KB (${duration}s, ${result.wordBoundaries.length} words)`);
  }

  // Write durations for Remotion composition
  const durationsPath = join(outputDir, "audio-durations.json");
  writeFileSync(durationsPath, JSON.stringify(durations, null, 2));
  console.log(`\nDurations → ${durationsPath}`);

  // Write subtitle timing data
  const subtitlesPath = join(outputDir, "subtitles.json");
  writeFileSync(subtitlesPath, JSON.stringify(subtitles, null, 2));
  console.log(`Subtitles → ${subtitlesPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
