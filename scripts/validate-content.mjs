/**
 * Validate the day's content JSON before the morning routine commits it.
 *
 * Usage:
 *   node scripts/validate-content.mjs                                   # data/enriched-coffee-news.json, date must be the next air date
 *   node scripts/validate-content.mjs --date=2026-10-22                 # … or this date
 * (the next air date is today before noon JST and tomorrow from noon — the routine writes at 23:00 the night before)
 *   node scripts/validate-content.mjs data/samples/brew-lesson.sample.json --no-date-check
 *
 * Besides the shape and the brewing numbers this runs the brand guard: a bean
 * name, an origin or a sales line anywhere in the slides, the title or the
 * caption is an error (owner decision 2026-09-22, audience-growth phase).
 *
 * With the date check on, the lesson must also be today's episode of the series
 * (scripts/next-episode.mjs, from data/performance-history.json), and its
 * one-liner (lesson.topic) must not be the one that episode already aired with.
 *
 * Exit 0 = renderable as-is. Exit 1 = fix the listed errors (the pipeline
 * would otherwise fall back to the evergreen lesson of today's episode).
 */

import { existsSync, readFileSync } from "fs";
import { join, dirname, resolve } from "path";
import { fileURLToPath } from "url";
import {
  PILLARS,
  episodeNumber,
  nextEpisode,
  validateDailyContent,
  repeatProblems,
  buildCardsData,
  narrationLength,
  airDate,
  LIMITS,
} from "./content-format.mjs";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const pathArg = args.find((a) => !a.startsWith("--"));
const contentPath = resolve(pathArg || join(rootDir, "data", "enriched-coffee-news.json"));
const skipDate = args.includes("--no-date-check");
const today = args.find((a) => a.startsWith("--date="))?.slice("--date=".length) || airDate();

let content;
try {
  content = JSON.parse(readFileSync(contentPath, "utf-8"));
} catch (err) {
  console.error(`NG: cannot read ${contentPath}: ${err.message}`);
  process.exit(1);
}

let result;
try {
  const historyPath = join(rootDir, "data", "performance-history.json");
  const history = existsSync(historyPath) ? JSON.parse(readFileSync(historyPath, "utf-8")) : { videos: [] };
  result = validateDailyContent(content, skipDate ? {} : { today, expectedEpisode: nextEpisode(history, today)?.id });
  // a second lap of an episode must not air the one-liner it aired with before (owner 2026-12-09)
  if (!skipDate) result.errors.push(...repeatProblems(content, history, today));
} catch (err) {
  console.error(`NG: validation crashed on ${contentPath}: ${JSON.stringify(String(err?.message ?? err))}`);
  process.exit(1);
}
const { errors, warnings } = result;
for (const w of warnings) console.log(`warning: ${w}`);
if (errors.length > 0) {
  console.error(`NG: ${errors.length} error(s) in ${contentPath}`);
  for (const e of errors) console.error(`  - ${e}`);
  process.exit(1);
}

const data = buildCardsData(content, { dateDisplay: "" });
const ep = episodeNumber(content.lesson.episode);
console.log(
  `OK: ${content.format} ${content.date} ${ep.level} 第${ep.no}回 ${PILLARS[content.lesson.pillar]}「${content.lesson.hook}」 ${content.lesson.script ? `台本 ${content.lesson.script.scenes.length} 場面` : `図解 ${content.lesson.visual.type}`} — ${data.slides.length} slides + ending, narration ${narrationLength(data)}/${LIMITS.narrationTotal} chars`
);
