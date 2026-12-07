/**
 * 日本語の直し帳の検査 (owner 2026-12-07).
 *
 * 「金属フィルターだと？ コクが出て、舌に厚い」というタイトルが 5 人のレビューを
 * 通って出た。読み手は二重言い・独自表現だと気づいていたが「軽い」にして直さなかった。
 * 不自然な日本語は読み手 F（日本語の校閲、docs/script-pipeline.md）が重い指摘として
 * 直させ、オーナーが見つけた言い回しは data/ja-phrasebook.json に足して、二度と
 * 出ないようにここで機械的に止める。
 *
 *   node scripts/ja-guard.mjs "コクが出て、舌に厚い"   # その文が直し帳に当たるか
 *
 * 当てるのは画面の文字・読み上げ・タイトル・キャプション（content-format.mjs の
 * collectPublishedTexts）。空白を除いた本文に `ng` を部分一致で当てる。活用で形が
 * 変わる語は短い形で書く（「舌に厚」で 舌に厚い / 舌に厚く の両方に当たる）。
 */

import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
export const PHRASEBOOK_PATH = join(rootDir, "data", "ja-phrasebook.json");

/** Whitespace (half- and full-width) never changes how a phrase reads. */
const squash = (s) => String(s ?? "").replace(/[\s　]+/gu, "");

/** Every problem with the phrasebook's shape (a broken book must not silently pass everything). */
export function phrasebookErrors(book) {
  if (!book || typeof book !== "object" || !Array.isArray(book.entries)) return ["entries must be an array"];
  const e = [];
  const seen = new Set();
  book.entries.forEach((x, i) => {
    const at = `entries[${i}]`;
    const ng = squash(x?.ng);
    if (!ng) e.push(`${at}.ng is empty`);
    else if (ng !== x.ng) e.push(`${at}.ng must not contain spaces`);
    else if (seen.has(ng)) e.push(`${at}.ng "${ng}" is listed twice`);
    seen.add(ng);
    if (typeof x?.why !== "string" || !x.why.trim()) e.push(`${at}.why is empty`);
    if (!Array.isArray(x?.use) || x.use.length === 0 || x.use.some((u) => typeof u !== "string" || !u.trim()))
      e.push(`${at}.use needs at least one natural replacement`);
    else if (x.use.some((u) => squash(u).includes(ng))) e.push(`${at}.use must not contain the ng phrase itself`);
  });
  return e;
}

export function loadPhrasebook(path = PHRASEBOOK_PATH) {
  const book = JSON.parse(readFileSync(path, "utf-8"));
  const errors = phrasebookErrors(book);
  if (errors.length) throw new Error(`${path}: ${errors.join("; ")}`);
  return book;
}

let cached;
/**
 * The repo's phrasebook for validateDailyContent. A broken book must not stop the
 * morning post (the evergreen fallback is validated with it too), so it becomes a
 * warning and no phrase is checked — like a broken data/tts-readings.json.
 * scripts/ja-guard.test.mjs keeps the real book well formed.
 */
export function repoPhrasebook() {
  if (!cached) {
    try {
      cached = { book: loadPhrasebook() };
    } catch (err) {
      cached = { book: { entries: [] }, warning: `data/ja-phrasebook.json is broken, the phrasebook check is skipped: ${err.message}` };
    }
  }
  return cached;
}

/**
 * Hits of the phrasebook in published texts.
 * `entries` are [label, text] pairs (collectPublishedTexts); returns { label, ng, why, use, text }.
 */
export function scanPhrasebook(entries, book = repoPhrasebook().book) {
  const hits = [];
  for (const [label, value] of entries) {
    const text = squash(value);
    if (!text) continue;
    for (const { ng, why, use } of book.entries) {
      if (text.includes(ng)) hits.push({ label, ng, why, use, text: String(value) });
    }
  }
  return hits;
}

/** The words around the hit (a caption is long; the error needs only the sentence). */
export function excerpt(text, ng, room = 20) {
  const t = String(text).replace(/\s+/gu, " ");
  if ([...t].length <= room * 3) return t;
  const at = squash(t).indexOf(ng);
  // map the index in the squashed text back to the spaced one
  let i = 0;
  for (let seen = 0; i < t.length && seen < at; i++) if (!/\s/u.test(t[i])) seen++;
  const from = Math.max(0, i - room);
  const to = Math.min(t.length, i + ng.length + room);
  return `${from > 0 ? "…" : ""}${t.slice(from, to)}${to < t.length ? "…" : ""}`;
}

/** One error line per hit, in the form validateDailyContent reports. */
export const phrasebookProblem = (hit) =>
  `${hit.label} の「${hit.ng}」は不自然な日本語 — ${hit.why}。言い換えの例: ${hit.use.join(" / ")}（data/ja-phrasebook.json）: ${JSON.stringify(excerpt(hit.text, hit.ng))}`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const texts = process.argv.slice(2);
  if (texts.length === 0) {
    const book = loadPhrasebook();
    console.log(`OK: data/ja-phrasebook.json — ${book.entries.length} phrase(s): ${book.entries.map((x) => x.ng).join(" / ")}`);
    process.exit(0);
  }
  const hits = scanPhrasebook(texts.map((t, i) => [`text[${i}]`, t]));
  for (const h of hits) console.error(`NG: ${phrasebookProblem(h)}`);
  if (hits.length) process.exit(1);
  console.log("OK: 直し帳に当たる言い回しはない");
}
