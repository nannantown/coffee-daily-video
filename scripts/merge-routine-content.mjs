#!/usr/bin/env node
/**
 * Put the night routine's branch (routine-content-<air date>) on main, from GitHub
 * Actions (.github/workflows/merge-routine-content.yml).
 *
 * Why (owner 2026-12-09「おすすめで」): since the night of 2026-12-07 the cloud routine
 * can push a branch but can no longer open or merge a pull request (GitHub API writes
 * are refused there): 12-08 the PR stayed open (#280), 12-09 only the branch arrived,
 * and both mornings aired the stock lesson. So whoever writes the script (Claude's
 * routine now, Muse later) only pushes the branch, and this puts it on main after the
 * same checks the routine runs.
 *
 * Safe by construction: it runs from a checkout of main (main's scripts and data),
 * never runs the branch's code, and only copies the few files a routine may write
 * (allowedFiles) from the pushed SHA with `git show`.
 *
 * Usage (the workflow): node scripts/merge-routine-content.mjs --branch=routine-content-2026-12-10 --sha=<sha> [--dry-run]
 * Exit 0 = merged, or nothing to do (already on main). Exit 1 = not merged (the reason
 * is printed; 08:30 then posts the stock lesson of the day, as before).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { airDate } from "./content-format.mjs";

export const CONTENT = "data/enriched-coffee-news.json";
export const READINGS = "data/tts-readings.json";
/** After this (JST, on the air date) nothing is merged: 08:30 is about to post. Same as check-review's DEADLINE. */
export const DEADLINE_HHMM = 810;
const BRANCH_RE = /^routine-content-(\d{4}-\d{2}-\d{2})$/;

/** The only files a routine branch may change (docs/routine-prompt.md 手順 5). */
export const allowedFiles = (date) => [CONTENT, `data/reviews/${date}.json`, `docs/pdca/${date}.md`, READINGS];

export function jstClock(now = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Tokyo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value])
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, hhmm: Number(parts.hour) * 100 + Number(parts.minute) };
}

/** The branch must be today's routine: routine-content-<next air date>, and not too late to air. */
export function branchProblem(branch, now = new Date()) {
  const m = BRANCH_RE.exec(String(branch));
  if (!m) return `branch "${branch}" is not routine-content-YYYY-MM-DD`;
  const date = m[1];
  const next = airDate(now);
  if (date !== next) return `branch is for ${date}, but the next air date is ${next} (an old or future branch is never merged)`;
  const clock = jstClock(now);
  if (clock.date === date && clock.hhmm >= DEADLINE_HHMM) return `it is past 08:10 JST on ${date}: 08:30 posts the stock lesson instead`;
  return null;
}

export const dateOf = (branch) => BRANCH_RE.exec(String(branch))?.[1] ?? null;

/**
 * `changes` from `git diff --name-status --no-renames -z <base> <sha>`, as [status, path] pairs.
 * Returns { files, problems }: the files to copy, and why it cannot be merged.
 */
export function changeProblems(changes, date) {
  const allowed = new Set(allowedFiles(date));
  const problems = [];
  const files = [];
  for (const [status, path] of changes) {
    if (!allowed.has(path)) problems.push(`${path} is not a file the routine may change (${[...allowed].join(", ")})`);
    else if (status !== "A" && status !== "M") problems.push(`${path} is ${status === "D" ? "deleted" : `"${status}"`} on the branch`);
    else files.push(path);
  }
  if (!files.includes(`data/reviews/${date}.json`) && !problems.length) problems.push(`no review log data/reviews/${date}.json on the branch (docs/script-pipeline.md)`);
  return { files, problems };
}

// ---------------------------------------------------------------------------

const rootDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const git = (args, opts = {}) => execFileSync("git", args, { cwd: rootDir, encoding: "utf8", ...opts });
const gitOk = (args) => spawnSync("git", args, { cwd: rootDir }).status === 0;
const node = (args) => spawnSync(process.execPath, args, { cwd: rootDir, encoding: "utf8" });
const note = (kind, title, msg) => console.log(`::${kind} title=${title}::${msg}`);

function parseChanges(base, sha) {
  const parts = git(["diff", "--name-status", "--no-renames", "-z", base, sha]).split("\0").filter(Boolean);
  const pairs = [];
  for (let i = 0; i < parts.length; i += 2) pairs.push([parts[i], parts[i + 1]]);
  return pairs;
}

const mainDate = () => {
  try {
    return JSON.parse(git(["show", `HEAD:${CONTENT}`])).date ?? null;
  } catch {
    return null;
  }
};

/** One attempt on the current main. Returns "merged" | "already" | throws Error(reason). */
function attempt({ branch, sha, date, dryRun }) {
  // Someone (Claude, Muse, a person) already put this day on main: never write it twice.
  if (gitOk(["cat-file", "-e", `HEAD:data/reviews/${date}.json`]) || mainDate() === date) return "already";

  const base = git(["merge-base", "HEAD", sha]).trim();
  const { files, problems } = changeProblems(parseChanges(base, sha), date);
  if (problems.length) throw new Error(problems.join(" / "));
  // A file main changed after the branch was cut would be overwritten: stop and let a person merge.
  const movedOnMain = files.filter((f) => git(["diff", "--name-only", base, "HEAD", "--", f]).trim());
  if (movedOnMain.length) throw new Error(`main changed ${movedOnMain.join(", ")} after the branch was cut — merge by hand`);

  for (const f of files) {
    mkdirSync(dirname(join(rootDir, f)), { recursive: true });
    writeFileSync(join(rootDir, f), execFileSync("git", ["show", `${sha}:${f}`], { cwd: rootDir }));
  }

  // The routine's own checks (docs/routine-prompt.md 手順 5), with main's scripts.
  const review = node(["scripts/check-review.mjs", `--date=${date}`]);
  process.stdout.write(review.stdout);
  if (review.status !== 0) throw new Error(`check-review: ${review.stderr.trim()}`);
  const passed = /^OK: pass /m.test(review.stdout);
  if (passed) {
    if (!files.includes(CONTENT)) throw new Error(`the review passed but ${CONTENT} is not on the branch`);
    const v = node(["scripts/validate-content.mjs", `--date=${date}`]);
    process.stdout.write(v.stdout);
    if (v.status !== 0) throw new Error(`validate-content: ${v.stderr.trim()}`);
  } else if (files.includes(CONTENT)) {
    throw new Error(`the review fell back to the stock lesson but ${CONTENT} is on the branch (the routine leaves it out on such days)`);
  }
  if (files.includes(READINGS)) {
    const t = node(["--test", "scripts/tts-reading.test.mjs"]);
    if (t.status !== 0) throw new Error(`${READINGS} fails scripts/tts-reading.test.mjs`);
  }

  const message = git(["log", "-1", "--format=%B", sha]).trim() || `Content: ${date} [skip ci]`;
  const author = git(["log", "-1", "--format=%an <%ae>", sha]).trim();
  git(["add", "--", ...files]);
  git(
    [
      "-c", "user.name=github-actions[bot]",
      "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
      "commit", "-q", `--author=${author}`, "-m", message,
    ]
  );
  console.log(`${dryRun ? "DRY RUN — would push" : "pushing"} ${branch} (${files.length} files, ${passed ? "pass" : "fallback"}) onto main`);
  if (dryRun) return "merged";
  const push = spawnSync("git", ["push", "origin", "HEAD:main"], { cwd: rootDir, encoding: "utf8" });
  if (push.status !== 0) {
    const err = new Error(`git push to main failed: ${push.stderr.trim()}`);
    err.retry = true;
    throw err;
  }
  return "merged";
}

function main() {
  const args = process.argv.slice(2);
  const get = (k) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
  const branch = get("branch");
  const sha = get("sha");
  const dryRun = args.includes("--dry-run");
  if (!branch || !sha) {
    console.error("usage: node scripts/merge-routine-content.mjs --branch=routine-content-YYYY-MM-DD --sha=<sha> [--dry-run]");
    process.exit(2);
  }
  // MERGE_ROUTINE_NOW: a fixed clock for trying it by hand on an old branch (never set in the workflow).
  const now = process.env.MERGE_ROUTINE_NOW ? new Date(process.env.MERGE_ROUTINE_NOW) : new Date();
  const why = branchProblem(branch, now);
  if (why) {
    note("error", "Not merged", why);
    process.exit(1);
  }
  const date = dateOf(branch);

  for (let i = 1; i <= 3; i++) {
    try {
      const result = attempt({ branch, sha, date, dryRun });
      if (result === "already") {
        note("notice", "Nothing to do", `${date} is already on main — not written twice`);
      } else if (!dryRun) {
        console.log(`OK: main updated with ${branch} (${sha.slice(0, 7)})`);
        if (!gitOk(["push", "origin", "--delete", branch])) note("warning", "Branch kept", `could not delete ${branch}`);
      }
      return;
    } catch (e) {
      if (e.retry && i < 3) {
        // main moved while we checked (an Actions record, say): start again on the new main.
        console.log(`main moved — trying again (${i}/3)`);
        git(["fetch", "--quiet", "origin", "main"]);
        git(["reset", "--quiet", "--hard", "origin/main"]);
        continue;
      }
      note("error", "Not merged", `${branch}: ${e.message}`);
      process.exit(1);
    }
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
