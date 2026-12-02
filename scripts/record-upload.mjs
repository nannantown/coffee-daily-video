/**
 * Record upload metadata to performance history.
 * Reads upload-result.json + trending-data.json + captions.json
 * and appends a new entry to data/performance-history.json.
 *
 * Non-blocking: failures here don't affect the pipeline.
 */

import { readFileSync, writeFileSync, existsSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { contentRecord } from "./content-format.mjs";
import { summarizeThumbnail } from "./ig-cover.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = join(__dirname, "..");
const outputDir = join(rootDir, "output");
const historyPath = join(rootDir, "data", "performance-history.json");

function readJSON(path) {
  if (!existsSync(path)) return null;
  return JSON.parse(readFileSync(path, "utf-8"));
}

function main() {
  // Read upload result
  const uploadResult = readJSON(join(outputDir, "upload-result.json"));

  // Read trending data for project info
  const trendingData = readJSON(join(outputDir, "trending-data.json"));

  // Read captions for hashtags/title info
  const captions = readJSON(join(outputDir, "captions.json"));

  // Read audio durations for video length
  const audioDurations = readJSON(join(outputDir, "audio-durations.json"));

  // Instagram Media ID written by upload-instagram.mjs (absent if IG skipped/failed;
  // fetch-stats.mjs then restores it by date-matching)
  // A corrupt file must not cost the day's whole entry (incl. YouTube videoId).
  let igResult = null;
  try {
    igResult = readJSON(join(outputDir, "instagram-result.json"));
  } catch (err) {
    console.error(`record-upload: unreadable instagram-result.json (${err.message}), instagram: null`);
  }

  if (!uploadResult?.videoId && !igResult?.mediaId) {
    console.log("record-upload: neither YouTube nor Instagram produced a result, skipping.");
    return;
  }

  // Calculate total duration
  let durationSeconds = 0;
  if (audioDurations) {
    durationSeconds = Object.values(audioDurations).reduce(
      (sum, d) => sum + d,
      0
    );
  }

  // Build video entry
  // --date=YYYY-MM-DD = the day pipeline.mjs rendered: a run that crosses midnight must not
  // record tomorrow (posted-guard.mjs would then skip tomorrow's post).
  const today = new Date();
  const dateArg = (process.argv.find((a) => a.startsWith("--date=")) || "").slice("--date=".length);
  const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(dateArg)
    ? dateArg
    : `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const history = readJSON(historyPath) || { schemaVersion: 1, videos: [], optimizationLog: [] };
  const existing = history.videos.find((v) => v.date === dateStr);
  const entry = {
    ...existing,
    videoId: uploadResult?.videoId || existing?.videoId || null,
    videoUrl: uploadResult?.videoUrl || existing?.videoUrl || null,
    date: dateStr,
    title: captions?.youtube?.title || existing?.title || "",
    titleTemplate: captions?.youtube?.titleTemplate || existing?.titleTemplate || "standard",
    hashtags: captions?.youtube?.tags || existing?.hashtags || [],
    languages: trendingData?.projects
      ? [...new Set(trendingData.projects.map((p) => p.language).filter(Boolean))]
      : existing?.languages || [],
    projects: trendingData?.projects
      ? trendingData.projects.map((p) => p.fullName)
      : existing?.projects || [],
    durationSeconds: Math.round(durationSeconds) || existing?.durationSeconds || 0,
    // 「今日の抽出メモ」summary (format, trial, fallback, pillar, topic, method,
    // scene, tipProblems) — scripts/pdca-summary.mjs groups IG saves by these.
    // null = a post from before the card formats existed.
    content: contentRecord(trendingData) || existing?.content || null,
    stats: existing?.stats || {
      views: 0,
      likes: 0,
      comments: 0,
      updatedAt: null,
    },
    // Whether YouTube took the Instagram cover as its thumbnail (ig-cover.mjs):
    // "set" / "error:forbidden" (channel not allowed yet) / "skipped:…". Absent = not tried.
    ...(uploadResult?.thumbnail ? { ytThumbnail: summarizeThumbnail(uploadResult.thumbnail) } : {}),
    // Metrics are filled by fetch-stats.mjs (IG insights lag up to 48h)
    instagram: igResult?.mediaId
      ? {
          mediaId: igResult.mediaId,
          permalink: null,
          views: null,
          reach: null,
          likes: null,
          comments: null,
          shares: null,
          saved: null,
          updatedAt: null,
          ...(existing?.instagram?.mediaId === igResult.mediaId ? existing.instagram : {}),
        }
      : existing?.instagram || null,
  };

  // A partial success fills the same day's entry without erasing the other platform.
  history.videos = history.videos.filter((v) => v.date !== dateStr);

  // Append
  history.videos.push(entry);

  // Keep last 90 days
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - 90);
  const cutoffStr = cutoff.toISOString().slice(0, 10);
  history.videos = history.videos.filter((v) => v.date >= cutoffStr);

  // Write
  writeFileSync(historyPath, JSON.stringify(history, null, 2));
  console.log(`record-upload: recorded ${entry.videoId} (${dateStr})`);
  console.log(`  Title: ${entry.title}`);
  console.log(`  Languages: ${entry.languages.join(", ")}`);
  console.log(`  Instagram: ${entry.instagram ? entry.instagram.mediaId : "no media id (restored later by fetch-stats)"}`);
  console.log(`  History: ${history.videos.length} videos tracked`);
}

main();
