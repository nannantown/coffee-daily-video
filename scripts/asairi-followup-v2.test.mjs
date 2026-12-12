import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { artProblems } from "../src/looks/art-words.mjs";
import { COLUMN, GAUGE, HEADING, layoutProblems, scaleHeadingSize, textHeight } from "../src/looks/safe-layout.mjs";
import { VESSELS } from "../src/looks/vessels-data.mjs";
import { forSpeech } from "./tts-reading.mjs";

const episode = JSON.parse(readFileSync(new URL("../data/asairi-followup-v2.json", import.meta.url), "utf8"));

test("follow-up fits the lab safe areas, with matching tip art and room above the gauge", () => {
  assert.deepEqual(artProblems({ slides: episode.projects }), []);
  assert.deepEqual(layoutProblems({ slides: episode.projects, ending: episode.ending }, VESSELS), []);
  const effect = episode.projects.find((s) => s.kind === "lesson-effect");
  assert.equal(effect.sides[effect.todaySide].label, "少し下げる");
  const title = episode.projects[0].word + episode.projects[0].ask;
  const size = scaleHeadingSize(title);
  const bottom = HEADING.top + textHeight(title, size, COLUMN, 0.01) + 14;
  // The top gauge label is centred on cy - (r + 70), in 56px text.
  assert.ok(bottom < GAUGE.cy - GAUGE.r - 70 - 56, `heading ends at ${bottom}`);
});

test("follow-up narration explicitly forces the intended hot-water readings", () => {
  const spoken = forSpeech(episode.projects[0].narration).spoken;
  assert.match(spoken, /あつめ/);
  assert.match(spoken, /あつすぎ/);
});
