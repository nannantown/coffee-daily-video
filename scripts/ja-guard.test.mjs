import { test } from "node:test";
import assert from "node:assert/strict";
import { CURRICULUM, buildCardCaptions, buildCardsData, collectPublishedTexts, fallbackLessonContent } from "./content-format.mjs";
import { excerpt, loadPhrasebook, phrasebookErrors, phrasebookProblem, scanPhrasebook } from "./ja-guard.mjs";

const book = { entries: [{ ng: "舌に厚", why: "「舌に厚い」とは言わない", use: ["口当たりがとろっと重い"] }] };

test("the phrasebook in the repo is well formed (a broken book would let everything through)", () => {
  const real = loadPhrasebook();
  assert.ok(real.entries.length >= 1);
  assert.deepEqual(phrasebookErrors(real), []);
  assert.ok(real.entries.some((x) => x.ng === "舌に厚"), "the 2026-12-07 phrase stays in the book");
});

test("a phrase hits in any conjugation and across spaces; natural wording does not", () => {
  const hits = (t) => scanPhrasebook([["t", t]], book).length;
  assert.equal(hits("コクが出て、舌に厚い"), 1);
  assert.equal(hits("コクが増して舌に厚く残ります。"), 1);
  assert.equal(hits("舌に　厚い"), 1);
  assert.equal(hits("口当たりがとろっと重くなる"), 0);
  assert.equal(hits("甘みと厚みが出る"), 0);
  assert.equal(hits("味の厚みが増す"), 0);
});

test("the error names the field, the phrase, why, a replacement and only the words around it", () => {
  const long = `${"前置き".repeat(30)}コクが出て、舌に厚い${"後ろ".repeat(30)}`;
  const [hit] = scanPhrasebook([["instagram", long]], book);
  const line = phrasebookProblem(hit);
  assert.match(line, /^instagram の「舌に厚」は不自然な日本語 — 「舌に厚い」とは言わない。言い換えの例: 口当たりがとろっと重い/);
  assert.ok(line.length < 200, line);
  assert.match(excerpt(long, "舌に厚"), /^….*コクが出て、舌に厚い.*…$/);
});

test("a malformed entry is rejected", () => {
  assert.match(phrasebookErrors({ entries: [{ ng: "", why: "x", use: ["y"] }] }).join(), /ng is empty/);
  assert.match(phrasebookErrors({ entries: [{ ng: "舌に 厚", why: "x", use: ["y"] }] }).join(), /spaces/);
  assert.match(phrasebookErrors({ entries: [{ ng: "舌に厚", why: "x", use: [] }] }).join(), /replacement/);
  assert.match(phrasebookErrors({ entries: [{ ng: "舌に厚", why: "x", use: ["舌に厚め"] }] }).join(), /ng phrase itself/);
  assert.match(phrasebookErrors({ entries: [...book.entries, ...book.entries] }).join(), /listed twice/);
});

test("no evergreen lesson says a phrase from the book (the fallback must be natural Japanese too)", () => {
  const real = loadPhrasebook();
  for (const ep of CURRICULUM.episodes) {
    const data = buildCardsData(fallbackLessonContent(ep, "2026-12-07"), { dateDisplay: "" });
    const published = collectPublishedTexts(data, buildCardCaptions(data, "2026/12/07"));
    assert.deepEqual(scanPhrasebook(published, real).map(phrasebookProblem), [], ep.id);
  }
});
