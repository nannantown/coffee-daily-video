import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
function fixture(t, failing = false) {
  const dir = mkdtempSync(join(tmpdir(), "coffee-morioki-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const sub of ["scripts", "data", "output"]) mkdirSync(join(dir, sub));
  for (const file of ["generate-audio.mjs", "tts-reading.mjs"]) copyFileSync(join(here, file), join(dir, "scripts", file));
  writeFileSync(join(dir, "data/tts-readings.json"), JSON.stringify({ 抽出: "ちゅうしゅつ" }));
  writeFileSync(join(dir, "output/input.json"), JSON.stringify({ openingNarration: "", projects: [{ narration: "抽出を確認。" }, { narration: "味を確認。" }], endingNarration: "おしまい。" }));
  // A successful Edge substitute makes the old voice-based implementation fail
  // these expectations without ever contacting an outside service.
  writeFileSync(join(dir, "scripts/edge-tts.mjs"), 'export async function synthesizeOnce() { return { audio: Buffer.alloc(6000), words: [] }; }');
  writeFileSync(join(dir, "scripts/aivis-tts.mjs"), `export async function synthesizeOnce(text, options) {
    if (options.speakerName !== "morioki" || options.styleName !== "ノーマル") throw new Error("wrong voice");
    if (options.speedScale !== Number(process.env.EXPECTED_SPEED_SCALE || 1.15)) throw new Error("wrong rate mapping");
    ${failing ? 'throw new Error("engine unavailable");' : 'return { audio: Buffer.alloc(6000), words: [{ offset: 0, duration: 1, text }] };'}
  }`);
  for (const name of ["audio-durations.json", "subtitles.json"]) writeFileSync(join(dir, "output", name), "stale success");
  return { dir, run: (env = {}, args = []) => spawnSync(process.execPath, [join(dir, "scripts/generate-audio.mjs"), `--data=${join(dir, "output/input.json")}`, ...args], {
    env: { ...process.env, TTS_VOICE: "morioki", AIVIS_READY: "success", MORIOKI_DEADLINE_MS: String(Date.now() + 240_000), ...env }, encoding: "utf-8", timeout: 10_000,
  }) };
}

test("coffee narration uses morioki, preserves the missing opening and restores subtitle spelling", (t) => {
  const { dir, run } = fixture(t);
  const result = run();
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /Voice: morioki \(AivisSpeech, speedScale 1.15; rate \+15%\)/);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "output/audio-durations.json"))), { "project-1": 1, "project-2": 1, ending: 1 });
  const subtitles = JSON.parse(readFileSync(join(dir, "output/subtitles.json")));
  assert.equal(subtitles["project-1"].text, "抽出を確認。");
  assert.equal(subtitles["project-1"].words[0].text, "抽出を確認。");
  assert.equal(existsSync(join(dir, "public/audio/opening.mp3")), false);
});

test("the existing faster duration retries keep morioki and map to speedScale", (t) => {
  for (const [rate, speed] of [["+25%", 1.25], ["+35%", 1.35]]) {
    const { run } = fixture(t);
    const result = run({ EXPECTED_SPEED_SCALE: String(speed) }, [`--rate=${rate}`]);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.match(result.stdout, new RegExp(`speedScale ${speed}`));
  }
});

test("engine failure is retried then stops without a successful old-voice result", (t) => {
  const { dir, run } = fixture(t, true);
  const result = run();
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /TTS attempt 2\/2 failed/);
  assert.doesNotMatch(result.stdout, /Voice: ja-JP-|前の声/);
  assert.equal(existsSync(join(dir, "output/audio-durations.json")), false);
  assert.equal(existsSync(join(dir, "output/subtitles.json")), false);
});

test("old voice overrides, failed readiness and an expired shared budget fail before synthesis", (t) => {
  for (const [env, args] of [[{ AIVIS_READY: "failure" }, []], [{ TTS_VOICE: "edge" }, []], [{}, ["--voice=keita"]], [{ MORIOKI_DEADLINE_MS: "1" }, []]]) {
    const { dir, run } = fixture(t);
    const result = run(env, args);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.equal(existsSync(join(dir, "public/audio/project-1.mp3")), false);
    assert.equal(existsSync(join(dir, "output/audio-durations.json")), false);
    assert.equal(existsSync(join(dir, "output/subtitles.json")), false);
  }
});

test("all pipeline duration retries share one deadline and retain the 59.5-second stop", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "coffee-morioki-budget-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, "scripts")); mkdirSync(join(dir, "output"));
  copyFileSync(join(here, "pipeline.mjs"), join(dir, "scripts/pipeline.mjs"));
  writeFileSync(join(dir, "scripts/content-format.mjs"), 'export const TIMELINE={maxSeconds:58}; export const computeCardTimeline=()=>({seconds:100}); export const jstDateParts=()=>({compact:"20261204"});');
  writeFileSync(join(dir, "scripts/looks-plates.mjs"), 'export const lookAssetProblem=()=>null; export const plateProblem=()=>null;');
  writeFileSync(join(dir, "scripts/generate-data.mjs"), 'import{writeFileSync}from"node:fs";writeFileSync("output/trending-data.json",JSON.stringify({format:"brew-lesson",slides:[{}]}));');
  writeFileSync(join(dir, "scripts/generate-bgm.mjs"), "");
  writeFileSync(join(dir, "scripts/generate-audio.mjs"), `import{existsSync,readFileSync,writeFileSync}from"node:fs";
    const path="output/audio-calls.json";const rows=existsSync(path)?JSON.parse(readFileSync(path)):[];
    rows.push({deadline:process.env.MORIOKI_DEADLINE_MS,args:process.argv.slice(2)});
    writeFileSync(path,JSON.stringify(rows));writeFileSync("output/audio-durations.json","{}");`);
  const started = Date.now();
  const result = spawnSync(process.execPath, [join(dir, "scripts/pipeline.mjs")], { cwd: dir, encoding: "utf-8", timeout: 10_000,
    env: { ...process.env, PATH: `${dirname(process.execPath)}:${process.env.PATH}`, DRY_RUN: "true", SNS_POST_ENABLED: "false" } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Card video is 100.0s \(> 59.5s\)/);
  const calls = JSON.parse(readFileSync(join(dir, "output/audio-calls.json")));
  assert.equal(calls.length, 4);
  assert.equal(new Set(calls.map((call) => call.deadline)).size, 1);
  assert.ok(Number(calls[0].deadline) >= started + 240_000);
  assert.ok(Number(calls[0].deadline) <= Date.now() + 240_000);
  assert.deepEqual(calls.map((call) => call.args.find((arg) => arg.startsWith("--rate="))), [undefined, "--rate=+25%", "--rate=+35%", "--rate=+25%"]);
  assert.doesNotMatch(result.stdout, /=== Step 5: Render|=== Step 6: Post/);
});
