// Mirrors the slide objects built by scripts/content-format.mjs
// (buildLessonSlides) and the frame timeline from computeCardTimeline — the
// pipeline passes them as Remotion input props.
//
// There is no product here on purpose: the channel is in its audience-growth
// phase and never names a coffee of its own (owner decision 2026-09-22).
// There are no recipe numbers either (owner decision 2026-09-26): one change,
// why it works, and how the taste moves either way.

export interface LessonTitleSlide {
  kind: "lesson-title";
  heading: string; // the pillar, e.g. 湯温 — or 用語「TDS」 on a term episode
  episode: string; // curriculum id (picks the cover picture / colour)
  pillar: string;
  series: string; // e.g. 初級 第4回 (the episode's place in data/curriculum.json)
  date: string;
  word: string; // the big word on the cover: 湯温
  ask: string; // what follows it: を下げると？
  topic: string; // what it does to the taste, one line ("" on a script episode: the cover only asks)
  art?: string; // a script episode's cover drawing (SCENE_ART) instead of the plate
  methodLabel: string;
  sceneLabel: string;
  narration: string;
}

export interface LessonWhySlide {
  kind: "lesson-why";
  heading: string;
  hook: string; // the one change: お湯の温度を下げる
  why: string; // why the cup changes
  core: string; // the one change the episode is about
  motion: LessonMotion;
  sides: { label: string; taste: string }[];
  narration: string;
}

// How the why scene shows the change; every value is a 0-100 position, never printed.
export interface LessonMotion {
  type: "liquid" | "meter" | "compare" | "dissolve";
  shade: { from: number; to: number }; // how dark the coffee is
  meters: { label: string; from: number; to: number }[];
}

export interface LessonEffectSlide {
  kind: "lesson-effect";
  heading: string;
  sides: { label: string; taste: string }[]; // today's move first unless todaySide is set
  todaySide?: 0 | 1;
  narration: string;
}

export interface LessonTipsSlide {
  kind: "lesson-tips";
  heading: string;
  /** art: the plate drawn beside the row, picked from its words (src/looks/art-words.mjs) */
  tips: { problem: string; fix: string; art?: string }[];
  narration: string;
}

// The diagram slide (src/cards/Diagrams.tsx). Shapes mirror validateVisual in
// scripts/content-format.mjs, which caps every string to the space it gets.
export interface CompareSide {
  label: string;
  result: string;
  strength: number; // 1-5, how dark the cup is
}

export interface FlowBrewer {
  shape: "cone" | "flat" | "immersion";
  label: string;
  note: string;
  speed?: "fast" | "slow";
  pour?: "center" | "wide";
  height?: "high" | "low";
  bed?: "even" | "uneven";
}

export type LessonVisual =
  | { type: "compare"; caption: string; left: CompareSide; right: CompareSide; pick?: "left" | "right" }
  | {
      type: "graph";
      caption: string;
      xLabel: string;
      yLabel: string;
      points: { label: string; value: number }[];
      mark?: number;
      zones?: string[];
    }
  | { type: "flow"; caption: string; brewers: FlowBrewer[] }
  | {
      type: "scale";
      caption: string;
      label: string;
      from?: number; // 0-100 along the gauge (no numbers are shown)
      to: number; // 0-100
      zones: string[]; // 2-3 names, left to right, equal width
    };

export interface LessonVisualSlide {
  kind: "lesson-visual";
  heading: string;
  visual: LessonVisual;
  narration: string;
}

// What a beginner must know first (lesson.premise), right after the cover:
// the diagram scene with the premise's own heading (term) and line (say).
export interface LessonPremiseSlide {
  kind: "lesson-premise";
  heading: string;
  term: string;
  say: string;
  visual: LessonVisual;
  ref: string; // "わからない時は前回の動画「…」へ" or ""
  narration: string;
}

// One scene of an approved script (lesson.script, owner 2026-10-20): a grey label,
// the big heading, lines / "lead → result" rows and the scene's drawing (src/looks/SceneArt.tsx).
export type SceneItem = string | { lead: string; result: string };
export interface LessonSceneSlide {
  kind: "lesson-scene";
  label: string; // the grey line above the heading ("" = none)
  intro: string; // or a sentence above the heading, set like the body ("" = none)
  heading: string;
  body: SceneItem[];
  art: string; // a key of SCENE_ART (src/looks/safe-layout.mjs)
  narration: string;
}

export type CardSlide =
  | LessonTitleSlide
  | LessonPremiseSlide
  | LessonVisualSlide
  | LessonWhySlide
  | LessonEffectSlide
  | LessonTipsSlide
  | LessonSceneSlide;

export interface CtaEnding {
  kind: "lesson-cta";
  heading: string;
  topic: string;
  lead: string;
  lines: string[];
  next?: string; // tomorrow's one change (or 用語「…」) — the series teaser
  narration: string;
}

export interface CardTimeline {
  slides: number[];
  ending: number;
  total: number;
}

export interface CoffeeCardsProps {
  format: "brew-lesson";
  slides: CardSlide[];
  ending: CtaEnding;
  timeline: CardTimeline;
  withAudio?: boolean;
  look?: "lab" | "photo" | "still" | "classic"; // a candidate look (src/looks/) or the classic cards (a plate is missing); unset = PRODUCTION_LOOK
}
