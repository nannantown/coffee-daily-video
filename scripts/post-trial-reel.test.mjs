import { test } from "node:test";
import assert from "node:assert/strict";
import { parseArgs, buildTrialContainerParams } from "./post-trial-reel.mjs";

test("parseArgs defaults to MANUAL strategy", () => {
  const args = parseArgs(["--file=output/trial.mp4", "--caption=hello"]);
  assert.equal(args.file, "output/trial.mp4");
  assert.equal(args.caption, "hello");
  assert.equal(args.strategy, "MANUAL");
  assert.equal(args.dryRun, false);
});

test("parseArgs accepts SS_PERFORMANCE and --dry-run", () => {
  const args = parseArgs([
    "--file=a.mp4",
    "--caption-file=c.txt",
    "--strategy=SS_PERFORMANCE",
    "--dry-run",
  ]);
  assert.equal(args.strategy, "SS_PERFORMANCE");
  assert.equal(args.dryRun, true);
});

test("parseArgs rejects unknown strategy", () => {
  assert.throws(
    () => parseArgs(["--file=a.mp4", "--caption=x", "--strategy=AUTO"]),
    /--strategy must be one of/
  );
});

test("parseArgs requires file and caption", () => {
  assert.throws(() => parseArgs(["--caption=x"]), /--file/);
  assert.throws(() => parseArgs(["--file=a.mp4"]), /--caption/);
});

test("buildTrialContainerParams carries trial_params as JSON", () => {
  const params = buildTrialContainerParams({
    caption: "cap",
    strategy: "MANUAL",
    pageToken: "tok",
  });
  assert.equal(params.media_type, "REELS");
  assert.equal(params.upload_type, "resumable");
  assert.deepEqual(JSON.parse(params.trial_params), {
    graduation_strategy: "MANUAL",
  });
});
