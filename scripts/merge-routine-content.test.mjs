import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { allowedFiles, branchProblem, changeProblems, CONTENT, dateOf, jstClock } from "./merge-routine-content.mjs";

const at = (iso) => new Date(iso);

test("the JST clock", () => {
  assert.deepEqual(jstClock(at("2026-12-09T14:05:00Z")), { date: "2026-12-09", hhmm: 2305 });
  assert.deepEqual(jstClock(at("2026-12-09T23:09:00Z")), { date: "2026-12-10", hhmm: 809 });
});

test("only tonight's branch for the next air date, and not from 08:10 JST on that day", () => {
  const night = at("2026-12-09T14:40:00Z"); // 23:40 JST — the routine wrote the 12-10 script
  assert.equal(branchProblem("routine-content-2026-12-10", night), null);
  assert.match(branchProblem("routine-content-2026-12-09", night), /next air date is 2026-12-10/);
  assert.match(branchProblem("routine-content-2026-12-11", night), /next air date is 2026-12-10/);
  assert.equal(branchProblem("routine-content-2026-12-10", at("2026-12-09T23:09:00Z")), null); // 08:09
  assert.match(branchProblem("routine-content-2026-12-10", at("2026-12-09T23:10:00Z")), /past 08:10 JST/); // 08:10
  assert.match(branchProblem("muse-practice/coffee-2026-12-10", night), /not routine-content/);
  assert.match(branchProblem("routine-content-2026-12-10-x", night), /not routine-content/);
  assert.equal(dateOf("routine-content-2026-12-10"), "2026-12-10");
});

test("the branch may change only the routine's files, and must carry the review log", () => {
  const d = "2026-12-10";
  const ok = changeProblems(
    [["M", CONTENT], ["A", `data/reviews/${d}.json`], ["A", `docs/pdca/${d}.md`], ["M", "data/tts-readings.json"]],
    d
  );
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(ok.files, allowedFiles(d));

  const fallbackDay = changeProblems([["A", `data/reviews/${d}.json`], ["A", `docs/pdca/${d}.md`]], d);
  assert.deepEqual(fallbackDay.problems, []);

  const extra = changeProblems([["A", `data/reviews/${d}.json`], ["M", ".github/workflows/daily-video.yml"]], d);
  assert.match(extra.problems.join(), /daily-video\.yml is not a file the routine may change/);
  const other = changeProblems([["A", "data/reviews/2026-12-09.json"]], d);
  assert.match(other.problems.join(), /2026-12-09\.json is not a file/);
  const deleted = changeProblems([["A", `data/reviews/${d}.json`], ["D", CONTENT]], d);
  assert.match(deleted.problems.join(), /deleted on the branch/);
  const noLog = changeProblems([["M", CONTENT]], d);
  assert.match(noLog.problems.join(), /no review log/);
});

test("the workflow checks out main, never runs the branch's code, and runs this script", () => {
  const wf = readFileSync(new URL("../.github/workflows/merge-routine-content.yml", import.meta.url), "utf8");
  assert.match(wf, /branches: \["routine-content-\*"\]/);
  assert.match(wf, /ref: main/);
  assert.match(wf, /node scripts\/merge-routine-content\.mjs --branch=/);
  assert.match(wf, /vars\.ROUTINE_AUTO_MERGE != 'off'/);
  assert.doesNotMatch(wf, /npm (ci|install|run)/, "nothing from the branch (or npm) runs before the checks");
});
