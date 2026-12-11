/**
 * Post a Trial Reel to Instagram via Facebook Graph API (resumable upload).
 *
 * A trial reel is shown to non-followers first. With graduation_strategy
 * MANUAL it stays a trial until the owner shares it with followers in the
 * Instagram app; with SS_PERFORMANCE Instagram graduates it automatically
 * if it performs well. (Graph API trial_params, added 2025-12-03.)
 *
 * Required environment variables (same as upload-instagram.mjs):
 *   INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_USER_ID, FACEBOOK_PAGE_ID
 *
 * Usage:
 *   node scripts/post-trial-reel.mjs --file=output/trial.mp4 --caption-file=output/trial-caption.txt
 *   node scripts/post-trial-reel.mjs --file=output/trial.mp4 --caption="..." --strategy=SS_PERFORMANCE
 *   node scripts/post-trial-reel.mjs --file=output/trial.mp4 --caption="..." --dry-run
 */

import { readFileSync, statSync } from "fs";
import { pathToFileURL } from "url";

const GRAPH_API_BASE = "https://graph.facebook.com/v22.0";
const POLL_INTERVAL_MS = 5000;
const POLL_MAX_ATTEMPTS = 60;
export const GRADUATION_STRATEGIES = ["MANUAL", "SS_PERFORMANCE"];

export function parseArgs(argv) {
  const args = { strategy: "MANUAL", dryRun: false };
  for (const a of argv) {
    if (a === "--dry-run") args.dryRun = true;
    else if (a.startsWith("--file=")) args.file = a.slice("--file=".length);
    else if (a.startsWith("--caption-file=")) args.captionFile = a.slice("--caption-file=".length);
    else if (a.startsWith("--caption=")) args.caption = a.slice("--caption=".length);
    else if (a.startsWith("--strategy=")) args.strategy = a.slice("--strategy=".length);
    else throw new Error(`Unknown argument: ${a}`);
  }
  if (!args.file) throw new Error("--file=<path> is required");
  if (!args.caption && !args.captionFile) {
    throw new Error("--caption=<text> or --caption-file=<path> is required");
  }
  if (!GRADUATION_STRATEGIES.includes(args.strategy)) {
    throw new Error(
      `--strategy must be one of ${GRADUATION_STRATEGIES.join(", ")} (got ${args.strategy})`
    );
  }
  return args;
}

export function buildTrialContainerParams({ caption, strategy, pageToken }) {
  return {
    media_type: "REELS",
    upload_type: "resumable",
    caption,
    trial_params: JSON.stringify({ graduation_strategy: strategy }),
    access_token: pageToken,
  };
}

async function graphGet(path, params) {
  const url = new URL(`${GRAPH_API_BASE}${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const res = await fetch(url);
  const data = await res.json();
  if (data.error) {
    throw new Error(`Graph API error: ${data.error.message} (code: ${data.error.code})`);
  }
  return data;
}

async function graphPost(path, params) {
  const res = await fetch(`${GRAPH_API_BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (data.error) {
    throw new Error(`Graph API error: ${data.error.message} (code: ${data.error.code})`);
  }
  return data;
}

async function derivePageAccessToken(pageId, userToken) {
  const data = await graphGet(`/${pageId}`, {
    fields: "access_token",
    access_token: userToken,
  });
  if (!data.access_token) {
    throw new Error(`Could not derive Page Access Token for page ${pageId}.`);
  }
  return data.access_token;
}

async function createTrialContainer(igUserId, pageToken, caption, strategy) {
  const form = new URLSearchParams(
    buildTrialContainerParams({ caption, strategy, pageToken })
  );
  const res = await fetch(`${GRAPH_API_BASE}/${igUserId}/media`, {
    method: "POST",
    body: form,
  });
  const data = await res.json();
  if (data.error) {
    throw new Error(`Graph API error: ${data.error.message} (code: ${data.error.code})`);
  }
  if (!data.id || !data.uri) {
    throw new Error(`Resumable container response missing id/uri: ${JSON.stringify(data)}`);
  }
  return data;
}

async function uploadVideoBinary(uploadUri, filePath, accessToken) {
  const fileSize = statSync(filePath).size;
  const fileBytes = readFileSync(filePath);
  const res = await fetch(uploadUri, {
    method: "POST",
    headers: {
      Authorization: `OAuth ${accessToken}`,
      offset: "0",
      file_size: String(fileSize),
    },
    body: fileBytes,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Upload returned non-JSON (${res.status}): ${text}`);
  }
  if (!res.ok || data.error) {
    throw new Error(`Binary upload failed (${res.status}): ${JSON.stringify(data)}`);
  }
  return data;
}

async function waitForMediaReady(containerId, accessToken) {
  console.log("  Waiting for media processing...");
  for (let i = 0; i < POLL_MAX_ATTEMPTS; i++) {
    const status = await graphGet(`/${containerId}`, {
      fields: "status_code,status",
      access_token: accessToken,
    });
    console.log(`  [${i + 1}/${POLL_MAX_ATTEMPTS}] Status: ${status.status_code}`);
    if (status.status_code === "FINISHED") return;
    if (status.status_code === "ERROR" || status.status_code === "EXPIRED") {
      throw new Error(
        `Media processing failed: ${status.status_code} - ${status.status || "unknown"}`
      );
    }
    await new Promise((r) => setTimeout(r, POLL_INTERVAL_MS));
  }
  throw new Error("Media processing timed out after 5 minutes");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const caption = args.caption ?? readFileSync(args.captionFile, "utf-8").trim();
  const sizeMB = (statSync(args.file).size / 1024 / 1024).toFixed(1);

  console.log(`Trial reel: file=${args.file} (${sizeMB} MB) strategy=${args.strategy}`);
  console.log(`  Caption: ${caption.substring(0, 80)}...`);

  if (args.dryRun) {
    console.log("Dry run: no API calls made.");
    return { dryRun: true };
  }

  const { INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_USER_ID, FACEBOOK_PAGE_ID } = process.env;
  if (!INSTAGRAM_ACCESS_TOKEN || !INSTAGRAM_USER_ID || !FACEBOOK_PAGE_ID) {
    throw new Error(
      "Set INSTAGRAM_ACCESS_TOKEN, INSTAGRAM_USER_ID, FACEBOOK_PAGE_ID"
    );
  }

  console.log("  Deriving Page Access Token...");
  const pageToken = await derivePageAccessToken(FACEBOOK_PAGE_ID, INSTAGRAM_ACCESS_TOKEN);

  console.log("  Creating trial container...");
  const { id: containerId, uri: uploadUri } = await createTrialContainer(
    INSTAGRAM_USER_ID,
    pageToken,
    caption,
    args.strategy
  );
  console.log(`  Container ID: ${containerId}`);

  console.log("  Uploading video...");
  await uploadVideoBinary(uploadUri, args.file, pageToken);

  await waitForMediaReady(containerId, pageToken);

  console.log("  Publishing trial reel...");
  const published = await graphPost(`/${INSTAGRAM_USER_ID}/media_publish`, {
    creation_id: containerId,
    access_token: pageToken,
  });
  console.log(`  Published trial reel! Media ID: ${published.id}`);
  return { mediaId: published.id };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("Trial reel post failed:", err.message);
    process.exit(1);
  });
}
