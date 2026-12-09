import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FORMATS,
  LIMITS,
  METHODS,
  PILLARS,
  TIMELINE,
  TRIAL_ID,
  buildCardCaptions,
  buildCardsData,
  charLen,
  collectPublishedTexts,
  computeCardTimeline,
  contentRecord,
  CURRICULUM,
  LEVELS,
  VISUAL_TYPES,
  episodeById,
  episodeNumber,
  episodeQueue,
  expectedFormatFor,
  fallbackLessonContent,
  followingEpisode,
  teaserOf,
  nextEpisode,
  repeatProblems,
  growthCtaCaptionLines,
  kanjiNumber,
  recipeNumberReason,
  narrationLength,
  speakTime,
  toSpokenJa,
  unsafeSteepReason,
  unsafeTextReason,
  validateDailyContent,
  withTemplateNarration,
  youtubeTitle,
} from "./content-format.mjs";
import { SALES_TERMS, scanBannedTerms } from "./brand-guard.mjs";

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJSON = (rel) => JSON.parse(readFileSync(join(rootDir, rel), "utf-8"));
const curriculum = readJSON("data/curriculum.json");
// Every episode's evergreen lesson, tagged the way the fallback tags it.
const pack = { lessons: curriculum.episodes.map((e) => ({ episode: e.id, ...e.lesson })) };
const sample = readJSON("data/samples/brew-lesson.sample.json");
const lineup = readJSON("data/coffee-lineup.json");
const clone = (o) => structuredClone(o);
const ch = (cp) => String.fromCodePoint(cp);
const errorsOf = (content) => validateDailyContent(content).errors;

// ---------------------------------------------------------------------------
// The format
// ---------------------------------------------------------------------------

test("there is exactly one format and every day uses it", () => {
  assert.deepEqual(FORMATS, ["brew-lesson"]);
  for (const iso of ["2026-09-20", "2026-09-21", "2026-09-26", "2026-09-27"]) {
    assert.equal(expectedFormatFor(iso), "brew-lesson"); // Sunday included
  }
  assert.equal(TRIAL_ID, "coffee-trial-2-brew-basics");
});

test("the sample and every evergreen lesson validate and fit the narration budget", () => {
  assert.deepEqual(errorsOf(sample), []);
  assert.ok(pack.lessons.length >= 30, `the series needs at least 30 episodes (${pack.lessons.length})`);
  for (const lesson of pack.lessons) {
    const content = { date: "2026-09-23", format: "brew-lesson", trial: TRIAL_ID, lesson };
    assert.deepEqual(errorsOf(content), [], `${lesson.pillar} / ${lesson.hook}`);
    assert.ok(narrationLength(buildCardsData(content, {})) <= LIMITS.narrationTotal);
  }
});

test("the pack covers every pillar, so a long outage still teaches something new", () => {
  const covered = new Set(pack.lessons.map((l) => l.pillar));
  assert.deepEqual([...covered].sort(), Object.keys(PILLARS).sort());
  for (const lesson of pack.lessons) assert.ok(METHODS[lesson.method], lesson.method);
});

// ---------------------------------------------------------------------------
// No product, anywhere — the owner's 2026-09-22 decision, mechanically
// ---------------------------------------------------------------------------

test("nothing we sell reaches a slide, a title or a caption", () => {
  for (const lesson of [...pack.lessons, sample.lesson]) {
    const data = buildCardsData({ date: "2026-09-23", format: "brew-lesson", lesson }, { dateDisplay: "2026.09.23" });
    const captions = buildCardCaptions(data, "2026/09/23");
    const hits = scanBannedTerms(collectPublishedTexts(data, captions));
    assert.deepEqual(hits, [], hits.map((h) => `${h.label}: ${h.term}`).join(", "));
  }
});

test("a bean name, an origin or a sales line fails validation wherever it is written", () => {
  const bean = lineup.beans[0];
  const cases = [
    ["hook", (l) => (l.hook = bean.origin)],
    ["topic", (l) => (l.topic = bean.displayName || bean.name)],
    ["why", (l) => (l.why = "当店の自家焙煎豆で淹れました")],
    ["effect taste", (l) => (l.effect[0].taste = "エチオピア")],
    ["tip fix", (l) => (l.tips[0].fix = "ご購入はDMから")],
    ["narration", (l) => ((l.narration ||= {}), (l.narration.cta = "オープングラウンドで販売中です"))],
  ];
  for (const [where, mutate] of cases) {
    const content = clone(sample);
    mutate(content.lesson);
    const errors = errorsOf(content);
    assert.ok(
      // the hook is pinned to the curriculum, so a changed hook is already an error of its own
      errors.some((e) => e.includes("must not say") || (where === "hook" && e.includes("hook must stay"))),
      `${where} must be rejected, got: ${errors.join(" | ") || "no error"}`
    );
  }
});

test("a lineup bean id is rejected outright — the lesson format has no bean", () => {
  const content = clone(sample);
  content.lesson.beanId = lineup.beans[0].id;
  assert.ok(errorsOf(content).some((e) => e.includes("beanId is not allowed")));
});

test("the guard keeps working when a bean is added, renamed or retired", () => {
  const terms = scanBannedTerms([["x", `${lineup.shop.brand} の ${lineup.beans.at(-1).name}`]]);
  assert.ok(terms.length > 0);
  // ordinary tasting and roast vocabulary stays allowed
  assert.deepEqual(scanBannedTerms([["x", "浅煎りでも深煎りでも、キャラメルのような甘さが出ます"]]), []);
});

test("the caption asks for a save and a follow, and never for a sale", () => {
  const data = buildCardsData(sample, { dateDisplay: "2026.09.23" });
  const captions = buildCardCaptions(data, "2026/09/23");
  const cta = growthCtaCaptionLines();
  assert.ok(captions.instagram.endsWith(cta.join("\n")));
  assert.ok(captions.youtube.description.endsWith(cta.join("\n")));
  for (const term of SALES_TERMS) {
    assert.ok(!captions.instagram.includes(term), `caption must not say ${term}`);
  }
  assert.ok(charLen(captions.youtube.title) <= 100 && captions.youtube.title.endsWith(" #Shorts"));
  assert.equal(captions.youtube.titleTemplate, "brew-lesson");
});

// ---------------------------------------------------------------------------
// The series 「味をコントロールする技術」 (owner request 2026-09-25)
// ---------------------------------------------------------------------------

const LEVEL_ORDER = Object.keys(LEVELS);
const aired = (...entries) => ({ videos: entries.map(([date, episode]) => ({ date, content: { episode } })) });

test("the curriculum: 30+ unique episodes, beginner → intermediate → advanced, term episodes included", () => {
  const eps = curriculum.episodes;
  assert.equal(CURRICULUM.episodes.length, eps.length);
  assert.ok(eps.length >= 30, `${eps.length} episodes`);
  assert.equal(new Set(eps.map((e) => e.id)).size, eps.length, "episode ids are unique");
  assert.equal(new Set(eps.map((e) => e.lesson.hook)).size, eps.length, "each episode changes a different thing (the 次回 teaser names it)");
  for (let i = 1; i < eps.length; i++) {
    assert.ok(LEVEL_ORDER.indexOf(eps[i].level) >= LEVEL_ORDER.indexOf(eps[i - 1].level), `${eps[i].id} goes back a level`);
  }
  for (const level of LEVEL_ORDER) assert.ok(eps.some((e) => e.level === level), `no ${level} episode`);
  const terms = eps.filter((e) => e.term).map((e) => e.term);
  for (const t of ["抽出", "蒸らし", "未抽出", "過抽出", "TDS", "抽出収率"]) assert.ok(terms.includes(t), `term episode ${t}`);
  for (const e of eps.filter((x) => x.term)) assert.equal(e.lesson.pillar, "terms", `${e.id} is a term episode`);
  // every diagram kind is used, and more than once
  for (const type of Object.keys(VISUAL_TYPES)) {
    assert.ok(eps.filter((e) => e.lesson.visual.type === type).length >= 3, `diagram ${type} is used at least 3 times`);
  }
});

test("theory episodes (owner 2026-10-28): every 2-3 days, ending at the taste, with their own narration", () => {
  const eps = curriculum.episodes;
  const at = eps.map((e, i) => (e.lesson.pillar === "theory" ? i : -1)).filter((i) => i >= 0);
  assert.ok(at.length >= 6, `${at.length} theory episodes`);
  // 2-3 a week: one or two other episodes between two theory ones
  for (let k = 1; k < at.length; k++) {
    const gap = at[k] - at[k - 1];
    assert.ok(gap >= 2 && gap <= 3, `${eps[at[k]].id} comes ${gap} episodes after ${eps[at[k - 1]].id}`);
  }
  for (const i of at) {
    const { id, term, lesson } = eps[i];
    assert.equal(term, undefined, `${id}: a theory episode is not a term episode`);
    // the answer is how the cup tastes, not the word restated (10/26 「TDSが上がり濃く感じる」 flopped)
    assert.match(lesson.topic, /甘|苦|酸|渋|コク|香り|澄|すっきり|まろやか/, `${id}: topic names a taste`);
    // a fallback morning reads these instead of the template (10/26 aired 「今日の用語は、TDS。…」)
    for (const k of ["title", "why", "visual"]) assert.ok(lesson.narration?.[k], `${id}: narration.${k}`);
  }
});

test("docs/curriculum.md lists every episode, in broadcast order", () => {
  const doc = readFileSync(join(rootDir, "docs", "curriculum.md"), "utf-8");
  let at = -1;
  for (const e of curriculum.episodes) {
    const i = doc.indexOf(`\`${e.id}\``);
    assert.ok(i > at, `${e.id} is missing from docs/curriculum.md or out of order`);
    at = i;
  }
});

test("the next episode follows the last one aired; today's own post never counts", () => {
  const [first, second, third, fourth] = curriculum.episodes;
  assert.equal(nextEpisode({ videos: [] }, "2026-09-26").id, first.id);
  assert.equal(nextEpisode(null, "2026-09-26").id, first.id); // unreadable history
  assert.equal(nextEpisode(aired(["2026-09-26", first.id]), "2026-09-27").id, second.id);
  // a re-run on the same day still picks the episode it already posted
  assert.equal(nextEpisode(aired(["2026-09-26", first.id]), "2026-09-26").id, first.id);
  // only the latest airing matters (history order does not), and a day with no record repeats nothing new
  assert.equal(nextEpisode(aired(["2026-09-27", third.id], ["2026-09-26", first.id]), "2026-09-28").id, fourth.id);
  assert.equal(nextEpisode(aired(["2026-09-26", first.id]), "2026-09-28").id, second.id); // 09-27 failed to post
  // unknown ids (a renamed episode) are ignored rather than trusted
  assert.equal(nextEpisode(aired(["2026-09-26", first.id], ["2026-09-27", "gone"]), "2026-09-28").id, second.id);
  // pre-series posts (no episode) do not count
  assert.equal(nextEpisode({ videos: [{ date: "2026-09-25", content: { topic: "x" } }] }, "2026-09-26").id, first.id);
  // season two starts again from episode 1 once the last episode has aired
  assert.equal(nextEpisode(aired(["2026-10-31", curriculum.episodes.at(-1).id]), "2026-11-01").id, first.id);
  assert.equal(episodeQueue(null, "2026-11-01").length, curriculum.episodes.length);
});

test("200 days of posts air the whole series in order, season after season, under the 90-day history window", () => {
  let history = { videos: [] };
  const start = new Date("2026-09-26T00:00:00Z");
  const iso = (i) => new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10);
  const n = curriculum.episodes.length;
  for (let i = 0; i < 200; i++) {
    const ep = nextEpisode(history, iso(i));
    assert.equal(ep.id, curriculum.episodes[i % n].id, `day ${i} (${iso(i)})`);
    history.videos.push({ date: iso(i), content: { episode: ep.id } });
    history.videos = history.videos.filter((v) => v.date >= iso(i - 90)); // record-upload keeps 90 days
  }
});

test("a second lap of an episode cannot air the one-liner it aired with before (owner 2026-12-09)", () => {
  const history = {
    videos: [
      { date: "2026-10-22", content: { episode: "i12-soft-water", topic: "軟水は酸味、硬水は苦み" } },
      { date: "2026-10-23", content: { episode: "i13-iced-ratio", topic: "冷やしても薄まりにくい" } },
    ],
  };
  const lesson = (episode, topic) => ({ lesson: { episode, topic } });
  // 12-08 re-aired 10-22 word for word
  assert.match(repeatProblems(lesson("i12-soft-water", "軟水は酸味、硬水は苦み"), history, "2026-12-08").join(), /already aired with on 2026-10-22/);
  assert.equal(repeatProblems(lesson("i12-soft-water", "軟水は酸味 硬水は苦み。"), history, "2026-12-08").length, 1, "spaces and marks do not make it new");
  assert.deepEqual(repeatProblems(lesson("i12-soft-water", "硬水だと苦みが目立つ"), history, "2026-12-08"), []);
  assert.deepEqual(repeatProblems(lesson("i13-iced-ratio", "軟水は酸味、硬水は苦み"), history, "2026-12-08"), [], "only the same episode counts");
  assert.deepEqual(repeatProblems(lesson("i12-soft-water", "軟水は酸味、硬水は苦み"), history, "2026-10-22"), [], "today's own post is not a repeat");
});

test("a missed routine airs the next episode's own lesson (the fallback follows the curriculum)", () => {
  const ep = nextEpisode(aired(["2026-09-26", curriculum.episodes[0].id]), "2026-09-27");
  const content = fallbackLessonContent(ep, "2026-09-27");
  assert.equal(content.lesson.episode, curriculum.episodes[1].id);
  assert.equal(content.fallback, true);
  assert.equal(content.trial, TRIAL_ID);
  assert.deepEqual(validateDailyContent(content, { today: "2026-09-27", expectedEpisode: ep.id }).errors, []);
  // the pack itself is never mutated by a pick
  content.lesson.hook = "x";
  assert.notEqual(episodeById(ep.id).lesson.hook, "x");
  assert.throws(() => fallbackLessonContent(undefined, "2026-09-27"), /no episode/);
});

test("series: the cover numbers the episode, the CTA and caption announce the next one", () => {
  const data = buildCardsData(sample, { dateDisplay: "2026.09.23" });
  const { no, level } = episodeNumber(sample.lesson.episode);
  assert.equal(data.slides[0].series, `${level} 第${no}回`);
  const next = followingEpisode(sample.lesson.episode);
  assert.equal(data.ending.next, teaserOf(next));
  assert.ok(data.ending.narration.includes("次回"));
  const captions = buildCardCaptions(data, "2026/09/23");
  assert.ok(captions.instagram.includes(`次回：${data.ending.next}`));
  assert.ok(captions.instagram.startsWith(`シリーズ「${CURRICULUM.series}」`));
  // a term episode is headed by its word
  const tds = curriculum.episodes.find((e) => e.term === "TDS");
  const tdsData = buildCardsData(fallbackLessonContent(tds, "2026-09-23"), {});
  assert.equal(tdsData.slides[0].heading, "用語「TDS」");
  assert.equal(tdsData.slides[0].word, "TDS");
  assert.ok(tdsData.slides[0].narration.startsWith("今日の用語は、TDS。"));
  // the last episode wraps its teaser to episode 1
  assert.equal(followingEpisode(curriculum.episodes.at(-1).id).id, curriculum.episodes[0].id);
});

test("every episode has its own cover: word + ask are unique across the series", () => {
  const covers = curriculum.episodes.map((e) => `${e.lesson.word}${e.lesson.ask}`);
  assert.equal(new Set(covers).size, covers.length);
  const words = curriculum.episodes.map((e) => e.lesson.word);
  // the grid shows the words; no word repeats on two episodes in a row
  words.forEach((w, i) => i > 0 && assert.notEqual(w, words[i - 1], `episodes ${i} and ${i + 1} share the cover word ${w}`));
});

test("validation keeps the script on its episode", () => {
  const bad = (mutate, opts) => {
    const content = clone(sample);
    mutate(content);
    return validateDailyContent(content, opts).errors;
  };
  assert.ok(bad((c) => delete c.lesson.episode).some((e) => e.includes("lesson.episode")));
  assert.ok(bad((c) => (c.lesson.episode = "z99-nope")).some((e) => e.includes("must be an episode id")));
  assert.ok(bad((c) => (c.lesson.hook = "お湯をぬるくする")).some((e) => e.includes("hook must stay")));
  assert.ok(bad((c) => (c.lesson.word = "温度")).some((e) => e.includes("word must stay")));
  assert.ok(bad((c) => (c.lesson.ask = "を変えると？")).some((e) => e.includes("ask must stay")));
  assert.ok(bad((c) => (c.lesson.pillar = "grind")).some((e) => e.includes("pillar must stay")));
  assert.ok(bad(() => {}, { expectedEpisode: "b01-extraction" }).some((e) => e.includes("is not today's episode")));
  assert.deepEqual(bad(() => {}, { expectedEpisode: sample.lesson.episode }), []);
  // a gear episode keeps its brewer; an ordinary one may change it
  const clever = fallbackLessonContent(episodeById("i10-clever"), "2026-09-23");
  clever.lesson.method = "v60";
  assert.ok(errorsOf(clever).some((e) => e.includes("the brewer is the lesson")));
  assert.deepEqual(bad((c) => (c.lesson.method = "kalita-wave")), []);
});

test("diagram block: each type is checked against the space it gets", () => {
  const bad = (visual) => {
    const content = clone(sample);
    content.lesson.visual = visual;
    return errorsOf(content);
  };
  const has = (errors, text) => assert.ok(errors.some((e) => e.includes(text)), `${text}: ${errors.join(" | ") || "no error"}`);
  has(bad(undefined), "lesson.visual is required");
  has(bad({ type: "pie", caption: "x" }), "visual.type must be one of");
  has(bad({ ...sample.lesson.visual, caption: "あ".repeat(LIMITS.visualCaption + 1) }), "visual.caption is");
  const compare = { type: "compare", caption: "比べる", left: { label: "粗い", result: "軽い", strength: 2 }, right: { label: "細かい", result: "濃い", strength: 4 }, pick: "right" };
  assert.deepEqual(bad(compare), []);
  has(bad({ ...compare, left: { ...compare.left, strength: 7 } }), "left.strength");
  has(bad({ ...compare, pick: "middle" }), "pick");
  has(bad({ ...compare, right: { ...compare.right, result: "あ".repeat(LIMITS.visualResult + 1) } }), "right.result is");
  const graph = { type: "graph", caption: "動き", xLabel: "時間", yLabel: "濃さ", points: [{ label: "短い", value: 1 }, { label: "長い", value: 3 }], mark: 1 };
  assert.deepEqual(bad(graph), []);
  has(bad({ ...graph, points: [graph.points[0]] }), "points must have 2-5");
  has(bad({ ...graph, mark: 5 }), "mark");
  has(bad({ ...graph, zones: ["a"] }), "zones must have 2-3");
  has(bad({ ...graph, points: [{ label: "1:30", value: 1 }, { label: "3:00", value: 3 }] }), "recipe number");
  const flow = { type: "flow", caption: "流れ", brewers: [{ shape: "cone", label: "円すい", note: "速く落ちる", speed: "fast" }] };
  assert.deepEqual(bad(flow), []);
  has(bad({ ...flow, brewers: [] }), "brewers must have 1-2");
  has(bad({ ...flow, brewers: [{ ...flow.brewers[0], shape: "siphon" }] }), "shape must be one of");
  has(bad({ ...flow, brewers: [{ ...flow.brewers[0], speed: "warp" }] }), "speed");
  const scale = clone(sample.lesson.visual);
  has(bad({ ...scale, to: 120 }), "to must be an integer 0-100");
  has(bad({ ...scale, from: -1 }), "from must be an integer 0-100");
  has(bad({ ...scale, zones: ["ひとつ"] }), "zones must have 2-3");
  has(bad({ ...scale, zones: ["低め", "あ".repeat(LIMITS.zoneLabel + 1)] }), "zones[1] is");
  // the old numeric gauge is gone: a unit / min / max is an error, not a silent readout
  has(bad({ ...scale, unit: "℃", min: 80, max: 100 }), "not used any more");
});

test("diagram text is untrusted and product-free like every other text", () => {
  const withCaption = (caption) => {
    const content = clone(sample);
    content.lesson.visual.caption = caption;
    return errorsOf(content);
  };
  assert.ok(withCaption("エチオピアの味").some((e) => e.includes("must not say")));
  assert.ok(withCaption("詳しくはexample.com").some((e) => e.includes("URL or domain")));
  const content = clone(sample);
  content.lesson.visual.zones[0] = "#軽い";
  assert.ok(errorsOf(content).some((e) => e.includes("visual.zones[0]")));
});

// ---------------------------------------------------------------------------
// Shape, recipe numbers and safety
// ---------------------------------------------------------------------------

test("validation rejects content the cards cannot show", () => {
  const bad = (mutate) => {
    const content = clone(sample);
    mutate(content);
    return errorsOf(content);
  };
  assert.ok(bad((c) => (c.format = "news-top5")).some((e) => e.includes("format must be one of")));
  assert.ok(bad((c) => (c.date = "2026/09/23")).some((e) => e.includes("date must be YYYY-MM-DD")));
  assert.ok(bad((c) => (c.lesson.pillar = "vibes")).some((e) => e.includes("pillar must be one of")));
  assert.ok(bad((c) => (c.lesson.method = "microwave")).some((e) => e.includes("method")));
  assert.ok(bad((c) => (c.lesson.scene = "warm")).some((e) => e.includes("scene")));
  assert.ok(bad((c) => (c.lesson.topic = "")).some((e) => e.includes("lesson.topic is required")));
  assert.ok(bad((c) => (c.lesson.topic = "あ".repeat(LIMITS.topic + 1))).some((e) => e.includes("lesson.topic is")));
  assert.ok(bad((c) => (c.lesson.why = "あ".repeat(LIMITS.why + 1))).some((e) => e.includes("lesson.why is")));
  assert.ok(bad((c) => (c.lesson.effect = [c.lesson.effect[0]])).some((e) => e.includes("effect must have exactly 2")));
  assert.ok(bad((c) => (c.lesson.effect[1].label = c.lesson.effect[0].label)).some((e) => e.includes("two labels must differ")));
  assert.ok(bad((c) => (c.lesson.effect[0].taste = "あ".repeat(LIMITS.effectTaste + 1))).some((e) => e.includes("effect[0].taste is")));
  assert.ok(bad((c) => (c.lesson.tips = [c.lesson.tips[0]])).some((e) => e.includes("tips must have 2-3")));
  assert.ok(bad((c) => (c.date = "2026-09-24")).length === 0); // date check is opt-in
  assert.ok(validateDailyContent(sample, { today: "2026-09-24" }).errors.some((e) => e.includes("is not today")));
});

test("recipe numbers never reach a viewer (owner decision 2026-09-26)", () => {
  const rejected = [
    "粉15g", "お湯240グラム", "200ml", "30cc", "92℃", "９２℃", "88度で", "30秒蒸らす", "3分で落とす", "2:30",
    "1:15", "1対16", "TDS1.3%", "粉の2倍", "3投に増やす", "1段粗く", "三分", "百度近く", "一対十五", "ダイヤル3", "湯温は92くらい", "3度下げる", "十五グラム", "九十二度", "二分半", "15 g",
    // review 2026-09-26 (commander, round 1)
    "湯温を十度下げる", "十五分", "二十分", "二倍", "十五倍", "5センチ", "3cm", "0.5mm", "2段階粗く", "2目盛り", "目盛り二つ", "冷蔵庫で8時間", "八時間", "8h", "一：十五", "九十二くらい", "湯を二百",
    // review round 2
    "大さじ2", "小さじ一", "スプーン2杯", "計量スプーン山盛り1杯", "氷を3個", "0.5", "½",
    // review round 3
    "スプーン一杯",
  ];
  for (const text of rejected) assert.ok(recipeNumberReason(text), `${text} must be rejected`);
  const allowed = ["初級 第4回", "上級 第28回", "1つだけ変える", "1回に1つ", "もう一度", "もう1度", "1度だけ", "1投目", "3分の1", "数十秒", "十分に蒸らす", "半分くらい", "V60", "2つの味", "段階的に",
    "湯温を上げる", "粗くする", "十分です", "一度に", "目盛りを少しずつ動かす", "一つ手前に戻す", "一口", "二つの味",
    // review round 2: words that only look like numbers
    "一段と甘く", "二度と", "百均", "八百屋", "十一月", "一対一", "一段落", "一秒でも早く", "二段構え", "一杯ずつ", "マグ1杯分の話",
    // review round 3
    "1杯目", "2杯目", "3個目"];
  for (const text of allowed) assert.equal(recipeNumberReason(text), null, text);

  // wherever the routine writes it
  const has = (mutate, where) => {
    const content = clone(sample);
    mutate(content.lesson);
    const errors = errorsOf(content);
    assert.ok(errors.some((e) => e.includes("recipe number")), `${where}: ${errors.join(" | ") || "no error"}`);
  };
  has((l) => (l.topic = "92℃で苦味が増える"), "topic");
  has((l) => (l.why = "3分を超えると渋くなる"), "why");
  has((l) => (l.effect[1].taste = "粉を1g増やす"), "effect");
  has((l) => (l.tips[0].fix = "湯温を92度に戻す"), "tip");
  has((l) => (l.visual.caption = "比率は1対15"), "diagram");
  has((l) => (l.narration.why = "お湯は240グラムです"), "narration");
  // and the old recipe blocks are refused outright
  for (const k of ["numbers", "steps", "taste"]) {
    const content = clone(sample);
    content.lesson[k] = {};
    assert.ok(errorsOf(content).some((e) => e.includes(`lesson.${k} is not allowed`)), k);
  }
  // nothing built from the curriculum or the sample carries one either (slides, narration, title, captions)
  for (const lesson of [...pack.lessons, sample.lesson]) {
    const data = buildCardsData({ date: "2026-09-23", format: "brew-lesson", lesson }, { dateDisplay: "" });
    for (const [label, text] of collectPublishedTexts(data, buildCardCaptions(data, "2026/09/23"))) {
      assert.equal(recipeNumberReason(text), null, `${lesson.episode} ${label}: ${text}`);
    }
  }
});

test("cold brew food safety survives the format change", () => {
  const content = clone(sample);
  content.lesson.method = "cold-brew";
  content.lesson.scene = "iced";
  assert.ok(errorsOf(content).some((e) => e.includes('must say "冷蔵庫" for cold-brew')));
  content.lesson.tips[1].fix = "冷蔵庫でゆっくり待つ";
  assert.deepEqual(errorsOf(content), []);

  const roomTemp = clone(content);
  roomTemp.lesson.tips[0].fix = "常温で一晩置く";
  assert.ok(errorsOf(roomTemp).some((e) => e.includes("unsafe steep")));
});

test("cards: cover, why, diagram, both ways, tips + CTA; audio sections mirror the slides", () => {
  const data = buildCardsData(sample, { dateDisplay: "2026.09.23" });
  assert.deepEqual(
    data.slides.map((s) => s.kind),
    ["lesson-title", "lesson-why", "lesson-visual", "lesson-effect", "lesson-tips"]
  );
  assert.equal(data.ending.kind, "lesson-cta");
  assert.equal(data.projects.length, data.slides.length);
  assert.equal(data.topicTitle, `${PILLARS[sample.lesson.pillar]}｜${sample.lesson.word}${sample.lesson.ask}`);
  const cover = data.slides[0];
  assert.equal(cover.word, sample.lesson.word);
  assert.equal(cover.ask, sample.lesson.ask);
  assert.equal(cover.topic, sample.lesson.topic);
  assert.equal(cover.episode, sample.lesson.episode);
  assert.ok(!("tiles" in cover));
  assert.deepEqual(data.slides[3].sides, sample.lesson.effect);
  assert.equal(data.ending.topic, sample.lesson.topic);

  const template = buildCardsData(withTemplateNarration(sample), {});
  assert.notEqual(template.slides[0].narration, data.slides[0].narration);
  assert.equal(template.slides[3].narration, "下げると、苦味が引き、すっきり。上げると、苦味とコクが増える。");
  assert.ok(narrationLength(template) <= LIMITS.narrationTotal);

  const captions = buildCardCaptions(data, "2026/09/23");
  // the pillar 湯温 is the cover's word too: no 【湯温】 in front (coverHeadingPrefix)
  assert.equal(captions.youtube.title, `湯温を下げると？ ${sample.lesson.topic} #Shorts`);
  assert.ok(captions.instagram.includes("・下げる → 苦味が引き、すっきり"));
});

test("performance-history content record carries the pillar, not a bean", () => {
  const record = contentRecord(buildCardsData(sample, {}));
  assert.deepEqual(record, {
    format: "brew-lesson",
    trial: TRIAL_ID,
    fallback: false,
    episode: sample.lesson.episode,
    pillar: sample.lesson.pillar,
    topic: sample.lesson.topic,
    method: sample.lesson.method,
    scene: sample.lesson.scene,
    tipProblems: sample.lesson.tips.map((t) => t.problem),
  });
  assert.ok(!("beanId" in record));
});

test("odd table keys never crash validation (a crash would stop the post)", () => {
  for (const key of ["__proto__", "constructor", "toString"]) {
    const content = clone(sample);
    content.lesson.method = key;
    assert.ok(errorsOf(content).some((e) => e.includes("method")));
    const p = clone(sample);
    p.lesson.pillar = key;
    assert.ok(errorsOf(p).some((e) => e.includes("pillar")));
  }
});

test("untrusted text: URLs, @, #, line breaks and invisible characters are rejected after NFKC", () => {
  const rejected = [
    ["https://evil.example/x", "URL"],
    ["見てwww.example.com", "URL"],
    ["詳しくは example.com へ", "URL"],
    ["ｅｘａｍｐｌｅ．ｃｏｍ", "URL"],
    ["ｈｔｔｐｓ：／／ｘ", "URL"],
    ["@someone に連絡", '"@"'],
    ["＠someone", '"@"'],
    ["#コーヒー", '"#"'],
    ["＃コーヒー", '"#"'],
    ["一行目\n二行目", "invisible"],
    ["タブ\tあり", "invisible"],
    ["ゼロ" + ch(0x200b) + "幅", "invisible"],
    ["向き" + ch(0x202e) + "反転", "invisible"],
    ["分離" + ch(0x2066) + "記号", "invisible"],
    ["タグ" + ch(0xe0041) + "文字", "invisible"],
    ["異体字" + ch(0xfe0f), "invisible"],
    ["行区切り" + ch(0x2028) + "あり", "invisible"],
  ];
  for (const [text, expected] of rejected) {
    const reason = unsafeTextReason(text);
    assert.ok(reason && reason.includes(expected), `${JSON.stringify(text)} → ${reason}`);
  }
  for (const ok of ["湯温を2℃上げて95℃に", "比率は1対15", "No.1の産地", "3.5%上昇", "Perfect Daily Grind", "-12%", "V60で淹れる。次は"]) {
    assert.equal(unsafeTextReason(ok), null, ok);
  }
});
test("steep safety wording: every recipe text, after NFKC (review round 2 examples)", () => {
  const rejected = [
    "常温に一晩おく",
    "室温一晩でもOK",
    "常温OKの水出し",
    "キッチンに置いたまま一晩",
    "2日浸ける",
    "48h",
    "一日半",
    "\u{FF13}\u{FF10}時間",
    "常温で一晩置いて水出し",
    "3 days in the fridge",
    "冷蔵庫でなく常温で",
    "24.5時間浸ける",
  ];
  for (const text of rejected) assert.ok(unsafeSteepReason(text), `${text} must be rejected`);
  for (const ok of ["冷蔵庫でひと晩寝かせる", "常温に置かず冷蔵庫へ", "濾して冷蔵保存", "抽出を12時間に延ばす", "湯温を2℃上げて95℃に", "毎日の一杯に", "一日の始まりに"]) {
    assert.equal(unsafeSteepReason(ok), null, ok);
  }
});
test("steep safety wording, review round 3: negated fridge, 24 hours or more, kanji numbers, steeping words", () => {
  const rejected = [
    // required 1: a negation after the fridge word in the same sentence
    "冷蔵庫には入れず一晩",
    "冷蔵庫には入れません",
    "冷蔵庫に入れなくてOK",
    "冷蔵庫NG",
    "冷蔵庫の外で12時間",
    "冷蔵庫から出して8時間置く",
    // required 2: 24 hours or more, kanji hours and days
    "24時間以上浸ける",
    "24時間超",
    "24時間を超えて寝かせる",
    "24時間オーバーでもOK",
    "\u{FF12}\u{FF14}時間以上",
    "三十時間",
    "二十五時間浸ける",
    "一昼夜おく",
    "二日",
    "半日浸ける",
    "一日冷蔵庫で寝かせる",
    // recommended 4: steeping words without the fridge in the same sentence, any recipe
    "水出しは一晩でOK",
    "翌朝まで置く",
    "テーブルで8時間",
  ];
  for (const text of rejected) assert.ok(unsafeSteepReason(text), `${text} must be rejected`);

  const allowed = [
    "冷蔵庫でひと晩寝かせる",
    "冷蔵庫で10時間抽出します",
    "冷蔵庫に必ず入れる",
    "まず冷蔵庫で冷やす",
    "冷蔵庫で作る水出しデカフェ",
    "冷蔵庫で甘みを引き出す",
    "二十四時間",
    "十二時間冷蔵庫で",
    "一日の始まりに",
    // recommended 6: storage / pouring at room temperature
    "粉は常温で保存",
    "常温の水を注ぐ",
  ];
  for (const text of allowed) assert.equal(unsafeSteepReason(text), null, text);

  assert.deepEqual([kanjiNumber("三十"), kanjiNumber("二十四"), kanjiNumber("十二"), kanjiNumber("百二十"), kanjiNumber("二四"), kanjiNumber("三杯")], [30, 24, 12, 120, 24, null]);
});
test("TTS normalization of times, temperatures and grams", () => {
  assert.equal(speakTime("2:30"), "2分30秒");
  assert.equal(speakTime("0:45"), "45秒");
  assert.equal(speakTime("4:00"), "4分");
  assert.equal(speakTime("10h"), "10時間");
  assert.equal(toSpokenJa("豆15gに93℃、2:30で。10hで完成"), "豆15グラムに93度、2分30秒で。10時間で完成");
  assert.equal(toSpokenJa("V60 と G-1"), "V60 と G-1");
});

test("timeline keeps reading time and reports seconds", () => {
  const tl = computeCardTimeline({ "project-1": 2, "project-2": 10, "project-3": 1, "project-4": 1, ending: 1 }, 4);
  assert.equal(tl.slides[0], Math.ceil(TIMELINE.minFirstSlideSec * 30));
  assert.equal(tl.slides[1], 10 * 30 + TIMELINE.padFrames);
  assert.equal(tl.slides[2], Math.ceil(TIMELINE.minSlideSec * 30));
  assert.equal(tl.ending, Math.ceil(TIMELINE.minEndingSec * 30));
  assert.equal(tl.total, tl.slides.reduce((a, b) => a + b, 0) + tl.ending);
  assert.equal(tl.seconds, tl.total / 30);
});


test("youtubeTitle shortens only the middle so the title fits 100 characters", () => {
  // 2026-09-15: a 106-character title made YouTube reject the upload.
  const topic = "あ".repeat(90);
  assert.ok(charLen(topic) > 72);
  const title = youtubeTitle("【湯温】", topic, "｜粉15g・88℃・2:30 #Shorts");
  assert.equal(charLen(title), 100);
  assert.ok(title.startsWith("【湯温】"));
  assert.ok(title.endsWith("…｜粉15g・88℃・2:30 #Shorts"));
  assert.ok(!/[<>]/.test(title));
  for (const lesson of pack.lessons) {
    const c = buildCardCaptions(buildCardsData({ date: "2026-09-23", format: "brew-lesson", lesson }, {}), "2026/09/23");
    assert.ok(charLen(c.youtube.title) <= 100 && c.youtube.title.endsWith(" #Shorts"), c.youtube.title);
  }
});

test("every episode shows its core change with one of the four motions, and all four are used", () => {
  const types = new Set();
  for (const e of curriculum.episodes) {
    assert.ok(e.lesson.core, `${e.id} has no core change`);
    assert.ok(["liquid", "meter", "compare", "dissolve"].includes(e.lesson.motion?.type), `${e.id} motion type`);
    types.add(e.lesson.motion.type);
  }
  assert.deepEqual([...types].sort(), ["compare", "dissolve", "liquid", "meter"]);
  const bad = (mutate) => {
    const content = clone(sample);
    mutate(content.lesson);
    return errorsOf(content);
  };
  assert.ok(bad((l) => delete l.motion).some((e) => e.includes("lesson.motion is required")));
  assert.ok(bad((l) => (l.motion.type = "spin")).some((e) => e.includes("motion.type")));
  assert.ok(bad((l) => (l.motion.shade.to = 140)).some((e) => e.includes("shade")));
  assert.ok(bad((l) => (l.motion.meters = [])).some((e) => e.includes("meters must have 1-3")));
  assert.ok(bad((l) => (l.motion.meters[0].label = "苦味90")).some((e) => e.includes("recipe number") || e.includes("meters[0].label is")));
  assert.ok(bad((l) => delete l.core).some((e) => e.includes("lesson.core is required")));
  const why = buildCardsData(sample, {}).slides.find((s) => s.kind === "lesson-why");
  assert.deepEqual(why.motion, sample.lesson.motion);
  assert.equal(why.core, sample.lesson.core);
});

test("the slide date is not a recipe number (the last gate must not block a post over 2026.09.27)", async () => {
  const { recipeNumberHits } = await import("./content-format.mjs");
  const data = buildCardsData(sample, { dateDisplay: "2026.09.27" });
  const texts = collectPublishedTexts(data, buildCardCaptions(data, "2026/09/27"));
  assert.ok(texts.some(([label, t]) => /date$/.test(label) && t === "2026.09.27"));
  assert.deepEqual(recipeNumberHits(texts), []);
  // but a number anywhere else still counts
  assert.equal(recipeNumberHits([["slides[1].why", "0.5"]]).length, 1);
});

// ---------------------------------------------------------------------------
// The premise (owner request 2026-10-19): what a beginner must know first
// ---------------------------------------------------------------------------

test("an episode with a premise tells it right after the cover, in the video and the caption", () => {
  const ep = episodeById("i11-metal-filter");
  assert.equal(ep.lesson.premise.term, "浸漬式と透過式");
  const content = fallbackLessonContent(ep, "2026-10-20");
  assert.deepEqual(errorsOf(content), []);
  const data = buildCardsData(content, {});
  assert.deepEqual(data.slides.map((s) => s.kind), ["lesson-title", "lesson-premise", "lesson-why", "lesson-visual", "lesson-effect", "lesson-tips"]);
  const premise = data.slides[1];
  assert.equal(premise.heading, "まず前提");
  // spoken: 浸漬 is read しんし (toSpokenJa)
  assert.ok(premise.narration.includes("しんし式") && premise.narration.includes("透過式"), premise.narration);
  const caption = buildCardCaptions(data, "2026/10/20").instagram;
  assert.ok(caption.includes("■ まず前提\n浸漬式と透過式："), caption);
  // a lesson without a premise keeps the five scenes
  assert.equal(buildCardsData(sample, {}).slides.some((s) => s.kind === "lesson-premise"), false);
});

test("the routine cannot drop, empty or swap the series map's premise", () => {
  const base = fallbackLessonContent(episodeById("i11-metal-filter"), "2026-10-20");
  const bad = (edit) => {
    const c = clone(base);
    edit(c.lesson);
    return errorsOf(c);
  };
  assert.ok(bad((l) => delete l.premise).some((e) => e.includes("lesson.premise is required")));
  assert.ok(bad((l) => (l.premise.term = "フレンチプレス")).some((e) => e.includes("premise.term must stay")));
  // the heading kept but the explanation gone (adversarial review 2026-10-19)
  assert.ok(bad((l) => (l.premise.say = "ここはあとで説明します")).some((e) => e.includes("premise.say must stay")));
  assert.ok(bad((l) => (l.premise.visual = { type: "scale", caption: "目盛り", label: "湯温", zones: ["低め", "高め"], to: 50 })).some((e) => e.includes("premise.visual must stay")));
  assert.ok(bad((l) => (l.narration.premise = "まず前提です。")).some((e) => e.includes("narration.premise must stay")));
  assert.ok(bad((l) => delete l.narration).some((e) => e.includes("narration.premise must stay")));
});

// 2026-10-20 (第24回 i11-metal-filter) is the episode the owner asked the premise for:
// neither its evergreen draft nor a routine draft (premise copied as is, its own
// wording elsewhere) may fail validation — the classic cards' premise check included.
// Owner 2026-10-20: 「【水】水を軟水に？」 reads as 「水水」. The 【pillar】 goes only when
// it does not repeat the cover's word — checked on every episode of the series map.
test("the YouTube title and the caption's first line never repeat the cover's word after 【…】", () => {
  const dropped = [];
  for (const ep of CURRICULUM.episodes) {
    const data = buildCardsData(fallbackLessonContent(ep, "2026-10-21"), {});
    const t = data.slides[0];
    const { youtube, instagram } = buildCardCaptions(data, "2026/10/21");
    const repeats = t.heading === t.word || t.heading.startsWith(t.word) || t.word.startsWith(t.heading);
    const head = repeats ? "" : `【${t.heading}】`;
    assert.ok(youtube.title.startsWith(`${head}${t.word}${t.ask} `), `${ep.id}: ${youtube.title}`);
    assert.ok(!youtube.title.startsWith(`【${t.word}】`), `${ep.id}: ${youtube.title}`);
    assert.ok([...youtube.title].length <= 100, ep.id);
    assert.ok(instagram.split("\n").includes(`${head}${t.word}${t.ask}`), ep.id);
    if (repeats) dropped.push(ep.id);
  }
  assert.deepEqual(dropped, ["b04-grind", "b06-temp"]);
  const title = (id) => buildCardCaptions(buildCardsData(fallbackLessonContent(episodeById(id), "2026-10-21"), {}), "2026/10/21").youtube.title;
  // a script episode's cover only asks; the title still carries the answer (lesson.topic)
  assert.equal(title("i12-soft-water"), "【水】硬水と軟水で味はどう変わる？ 軟水は酸味、硬水は苦み #Shorts");
  assert.equal(title("i11-metal-filter"), "【器具の違い】金属フィルターだと？ 口当たりがとろっと重くなる #Shorts");
  assert.equal(title("a01-tds"), "【用語「TDS」】TDSってなに？ TDSが上がり濃く感じる #Shorts");
});

test("第24回 i11-metal-filter airs with its premise: the evergreen draft and a routine draft both pass", () => {
  const ep = episodeById("i11-metal-filter");
  const evergreen = fallbackLessonContent(ep, "2026-10-20");
  assert.deepEqual(errorsOf(evergreen), []);
  const routine = clone(evergreen);
  delete routine.fallback;
  Object.assign(routine.lesson, {
    topic: "とろみのある重い口当たり",
    why: "紙が吸う油分が、カップまで届く",
    tips: [
      { problem: "粉っぽい時", fix: "最後のひと口は残す" },
      { problem: "重すぎる時", fix: "挽き目を少し粗くする" },
      { problem: "濁りが嫌な時", fix: "紙のフィルターに戻す" },
    ],
  });
  routine.lesson.narration = {
    ...routine.lesson.narration,
    title: "金属フィルターにすると、とろみのある重い口当たりになります。",
    why: "紙が吸っていた油分が、そのままカップまで届くからです。",
  };
  assert.equal(routine.lesson.narration.premise, ep.lesson.narration.premise);
  assert.deepEqual(errorsOf(routine), []);
  for (const c of [evergreen, routine]) {
    const slides = buildCardsData(c, {}).slides;
    assert.equal(slides[1].kind, "lesson-premise");
    assert.equal(slides[1].term, "浸漬式と透過式");
  }
});

test("日本語の直し帳 (owner 2026-12-07): a phrase in data/ja-phrasebook.json fails the day's content wherever it shows", () => {
  const ep = episodeById("i11-metal-filter");
  const base = fallbackLessonContent(ep, "2026-12-07");
  assert.deepEqual(errorsOf(base), []);
  // the 2026-12-07 title, and the same phrase only in the narration
  const topic = clone(base);
  topic.lesson.topic = "コクが出て、舌に厚い";
  const errs = errorsOf(topic);
  assert.ok(errs.some((e) => e.startsWith("youtube.title の「舌に厚」は不自然な日本語")), errs.join("\n"));
  assert.ok(errs.every((e) => e.includes("舌に厚")), errs.join("\n"));
  const spoken = clone(base);
  spoken.lesson.narration = { ...spoken.lesson.narration, title: "金属フィルターだと、どうなる？ 舌に 厚くなります。" };
  assert.match(errorsOf(spoken).join("\n"), /slides\[0\]\.narration の「舌に厚」/);
});

// 2026-10-22 (第25回 i12-soft-water): the owner-approved script v2 (sns-hub
// docs/operations/20261020-coffee-1021-soft-water-script-v2.json), scene by scene —
// the cover asks only, then 前提 → 酸味を打ち消す成分 → 比べてみる → いつもの水 → the ending.
const SOFT_WATER_V2 = [
  { label: "まず前提", heading: "硬水と軟水", voice: "まず前提。水に溶けたカルシウムなどのミネラルの量が硬度。少ないと軟水、多いと硬水です。" },
  { label: "", intro: "コーヒーには、果物のような酸味もある", heading: "硬度の大きい水ほど", voice: "コーヒーには、果物のような酸味もあります。硬度の大きい水ほど、重曹のように酸を打ち消す成分も多く入っています。" },
  { label: "", heading: "比べてみる", voice: "だから硬水だと、酸味が消える分、苦みが目立つ。軟水だと、すっきりした酸味が残ります。" },
  { label: "", heading: "いつもの水はどっち？", voice: "日本の水道水は、多くの地域で軟水。海外の硬水のボトルで淹れ比べると、違いが分かります。" },
];

test("第25回 i12-soft-water (2026-10-22) airs as its approved script: the cover asks, then the script's scenes in order", () => {
  const ep = episodeById("i12-soft-water");
  assert.equal(nextEpisode(aired(["2026-10-20", "i11-metal-filter"]), "2026-10-22").id, ep.id);
  const evergreen = fallbackLessonContent(ep, "2026-10-22");
  assert.deepEqual(errorsOf(evergreen), []);
  // the routine copies the draft (its own topic / why / tips only reach the caption) and still passes
  const routine = clone(evergreen);
  delete routine.fallback;
  Object.assign(routine.lesson, { topic: "軟水は酸味が残る", why: "硬水の成分が、酸味を打ち消す" });
  routine.lesson.narration = { title: "ちがう読み上げ", why: "使われない" };
  assert.deepEqual(errorsOf(routine), []);
  for (const c of [evergreen, routine]) {
    const data = buildCardsData(c, {});
    assert.deepEqual(data.slides.map((s) => s.kind), ["lesson-title", "lesson-scene", "lesson-scene", "lesson-scene", "lesson-scene"]);
    const [cover, ...scenes] = data.slides;
    assert.equal(cover.topic, "", "the cover does not give the answer yet");
    assert.equal(`${cover.word}${cover.ask}`, "硬水と軟水で味はどう変わる？");
    assert.equal(cover.narration, "硬水と軟水で、コーヒーの味はどう変わる？");
    assert.equal(cover.art, "glasses");
    scenes.forEach((s, i) => {
      assert.equal(s.label, SOFT_WATER_V2[i].label);
      assert.equal(s.intro, SOFT_WATER_V2[i].intro ?? "");
      assert.equal(s.heading, SOFT_WATER_V2[i].heading);
      assert.equal(s.narration, SOFT_WATER_V2[i].voice);
    });
    assert.deepEqual(scenes[2].body, [
      { lead: "硬水で淹れる", result: "酸味が消える分、苦みが目立つ" },
      { lead: "軟水で淹れる", result: "すっきりした酸味が残る" },
    ]);
    assert.equal(data.ending.heading, "次に淹れる時に、試してみよう");
    assert.equal(data.ending.next, "氷で薄まらないアイスコーヒー");
    assert.equal(data.ending.narration, "次に淹れる時に、試してみてください。次回は、氷で薄まらないアイスコーヒー。保存とフォローで、また明日。");
    assert.ok(narrationLength(data) <= LIMITS.narrationTotal);
    // the caption follows the scenes, not the fixed why / tips
    const { instagram } = buildCardCaptions(data, "2026/10/22");
    assert.ok(instagram.includes("■ いつもの水はどっち？\n・日本の水道水 → 多くの地域で軟水"), instagram);
    assert.ok(!instagram.includes("■ うまくいかない時"));
  }
  // the routine cannot rewrite, drop or add a script
  const edited = clone(routine);
  edited.lesson.script.scenes[1].heading = "硬水は酸を消す";
  assert.ok(errorsOf(edited).some((e) => e.includes("script must stay")));
  const dropped = clone(routine);
  delete dropped.lesson.script;
  assert.ok(errorsOf(dropped).some((e) => e.includes("script is required")));
  const other = fallbackLessonContent(episodeById("i13-iced-ratio"), "2026-10-23");
  other.lesson.script = clone(ep.lesson.script);
  assert.ok(errorsOf(other).some((e) => e.includes("script is only for")));
});

test("a script is checked like every other text: its drawings, lengths and words", () => {
  const ep = episodeById("i12-soft-water");
  // a changed script fails "must stay" and, on top, its own shape checks (what a series-map edit would hit)
  const withScript = (mutate) => {
    const c = fallbackLessonContent(ep, "2026-10-22");
    mutate(c.lesson.script);
    return errorsOf(c);
  };
  assert.deepEqual(withScript(() => {}), []);
  assert.ok(withScript((s) => (s.scenes[0].art = "nope")).some((e) => e.includes("art must be one of")));
  assert.ok(withScript((s) => (s.scenes[0].heading = "あ".repeat(LIMITS.sceneHeading + 1))).some((e) => e.includes("heading is")));
  assert.ok(withScript((s) => (s.scenes[0].body = [])).some((e) => e.includes("body must have")));
  assert.ok(withScript((s) => (s.scenes[3].body[2] = "お湯は九十度で注ぐ")).some((e) => e.includes("recipe number")));
  assert.ok(withScript((s) => (s.scenes = s.scenes.slice(0, 1))).some((e) => e.includes("2-5 scenes")));
  assert.ok(withScript((s) => (s.scenes[1].intro = "あ".repeat(LIMITS.sceneLine + 1))).some((e) => e.includes("intro is")));
  assert.ok(withScript((s) => (s.scenes[1].label = "まず前提")).some((e) => e.includes("a label and an intro")));
});

// A premise the routine adds on its own (an episode whose map has none).
const ownPremise = (premise) => {
  const c = fallbackLessonContent(episodeById("i13-iced-ratio"), "2026-10-22");
  c.lesson.premise = { term: "浸漬式と透過式", say: "粉をお湯に浸すか、上から注いで通すか", visual: clone(episodeById("i11-metal-filter").lesson.premise.visual), ...premise };
  return c;
};

test("a premise the routine writes must fit and pass the same guards", () => {
  assert.deepEqual(errorsOf(ownPremise({})), []);
  const bad = (p) => errorsOf(ownPremise(p));
  assert.ok(bad({ say: "あ".repeat(LIMITS.premiseSay + 1) }).some((e) => e.includes("premise.say")));
  assert.ok(bad({ visual: { type: "flow", caption: "", brewers: [] } }).length > 0);
  assert.ok(bad({ say: "お湯は九十度で注ぐ" }).some((e) => e.includes("recipe number")));
  assert.ok(bad({ say: "当店の豆で浸して待つ" }).some((e) => e.includes("must not say")));
  assert.ok(bad({ ref: "i14-swirl" }).some((e) => e.includes("must be an earlier episode")));
});

test("a premise explained at length elsewhere sends the viewer there: 前回 when it is the episode before", () => {
  const withRef = (ref) => {
    const c = ownPremise({ ref });
    assert.deepEqual(errorsOf(c), []);
    return buildCardsData(c, {}).slides[1];
  };
  const prev = withRef("i12-soft-water");
  assert.ok(prev.narration.endsWith("わからない時は、前回の動画を見てください。"), prev.narration);
  assert.equal(prev.ref, "わからない時は前回の動画「硬水と軟水で味はどう変わる？」へ");
  const older = withRef("b11-percolation-immersion");
  assert.ok(older.narration.includes("第11回の動画を見てください"), older.narration);
});

test("the 次回 line reads at a glance: an episode's teaser replaces its cover question, and fits where the cover did", () => {
  const before = buildCardsData(fallbackLessonContent(episodeById("i12-soft-water"), "2026-10-21"), {});
  assert.equal(before.ending.next, "氷で薄まらないアイスコーヒー");
  assert.ok(before.ending.narration.includes("次回は、氷で薄まらないアイスコーヒー。"), before.ending.narration);
  for (const e of curriculum.episodes) {
    if (e.teaser == null) continue;
    assert.ok(typeof e.teaser === "string" && e.teaser.length > 0 && [...e.teaser].length <= LIMITS.word + LIMITS.ask, e.id);
  }
  // the ending's heading and its lines do not say the same thing twice (owner 2026-10-20)
  assert.ok(!before.ending.heading.includes("保存"), before.ending.heading);
  for (const l of before.ending.lines) assert.ok(!l.includes("試"), l);
});
