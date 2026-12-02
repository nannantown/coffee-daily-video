import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { postPlan, postedOn } from "./posted-guard.mjs";

const here = dirname(fileURLToPath(import.meta.url));
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "coffee-record-upload-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["scripts", "output", "data"]) mkdirSync(join(root, dir));
  copyFileSync(join(here, "record-upload.mjs"), join(root, "scripts/record-upload.mjs"));
  for (const dep of ["content-format.mjs", "ig-cover.mjs"]) symlinkSync(join(here, dep), join(root, "scripts", dep));
  const put = (name, value) => writeFileSync(join(root, name), JSON.stringify(value));
  const read = () => JSON.parse(readFileSync(join(root, "data/performance-history.json"), "utf-8"));
  const date = new Date().toISOString().slice(0, 10);
  const run = () => execFileSync(process.execPath, [join(root, "scripts/record-upload.mjs"), `--date=${date}`], { cwd: root, encoding: "utf-8" });
  return { root, put, read, date, run };
}

test("real recorder: Instagram-only success prevents another IG upload and later YouTube preserves it", (t) => {
  const { root, put, read, date, run } = fixture(t);
  put("output/instagram-result.json", { mediaId: "ig-once" });
  put("output/captions.json", { youtube: { title: "The original episode", tags: ["coffee"] } });
  run();
  const first = read();
  assert.deepEqual(postPlan(postedOn(first, date)), { youtube: true, instagram: false,
    why: "already on Instagram (ig-once) — posting YouTube only" });
  first.videos[0].instagram.saved = 7;
  first.videos[0].stats.views = 21;
  put("data/performance-history.json", first);
  rmSync(join(root, "output/instagram-result.json"));
  put("output/upload-result.json", { videoId: "yt-once", videoUrl: "https://example.test/yt" });
  run();
  const last = read();
  assert.equal(last.videos.length, 1);
  assert.equal(last.videos[0].videoId, "yt-once");
  assert.equal(last.videos[0].instagram.mediaId, "ig-once");
  assert.equal(last.videos[0].instagram.saved, 7);
  assert.equal(last.videos[0].stats.views, 21);
  assert.deepEqual([postPlan(postedOn(last, date)).youtube, postPlan(postedOn(last, date)).instagram], [false, false]);
});

test("real recorder: an Instagram-only update preserves YouTube and existing measured IG stats", (t) => {
  const { put, read, date, run } = fixture(t);
  put("data/performance-history.json", { videos: [{ date, videoId: "yt-old", videoUrl: "url", title: "Old title", hashtags: ["old"], durationSeconds: 44,
    stats: { views: 60 }, instagram: { mediaId: "ig-same", views: 35, saved: 4 } }], optimizationLog: [{ keep: true }] });
  put("output/instagram-result.json", { mediaId: "ig-same" });
  run();
  const history = read();
  assert.equal(history.videos[0].videoId, "yt-old");
  assert.equal(history.videos[0].title, "Old title");
  assert.deepEqual(history.videos[0].hashtags, ["old"]);
  assert.equal(history.videos[0].durationSeconds, 44);
  assert.equal(history.videos[0].instagram.saved, 4);
  assert.equal(history.videos[0].stats.views, 60);
  assert.equal(history.optimizationLog[0].keep, true);
});
