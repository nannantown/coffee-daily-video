# coffee-daily-video

A fully automated daily video pipeline that produces a short narrated coffee-education video every day for a specialty coffee roastery, published to Instagram and YouTube.

**Live account:** [@open_ground_coffee_roasters on Instagram](https://www.instagram.com/open_ground_coffee_roasters/)

## What it does

The roastery runs a structured coffee curriculum (beginner to advanced episodes). Every day, without manual operation, the pipeline:

1. **Picks** the next episode from the curriculum stock.
2. **Writes** the narration script and on-screen cards from the episode data, with automated review checks (wording, brand, and experience guards in `scripts/`).
3. **Synthesizes** voice narration with a local TTS engine (AivisSpeech).
4. **Renders** the video with [Remotion](https://www.remotion.dev/) (React-based programmatic video), including generated BGM and captions.
5. **Publishes** to Instagram Reels and YouTube, with cover-frame selection, retry handling, and posting-state tracking so a failed upload never double-posts.

## How it runs

- **GitHub Actions** workflows (`.github/workflows/`) drive the daily schedule, posting, token refresh, and stats collection. All credentials are GitHub Actions secrets — nothing sensitive is stored in this repository.
- **Scripts** (`scripts/`) implement each pipeline stage as small Node.js modules, each with its own test file (`*.test.mjs`, run with `npm test`).
- **Video compositions** (`src/`) are Remotion/React components; episode content lives as data, so a new episode is a data change, not a code change.
- **Data** (`data/`) holds the episode stock, posting ledger, and performance history used for PDCA reviews of hooks and formats.

## Tech

TypeScript, React 19, Remotion 4, Node.js, GitHub Actions, AivisSpeech (TTS), Instagram Graph API, YouTube Data API.

## Status

In daily production. As of December 17, 2026, the account has published 260 posts and has about 2,750 followers, grown almost entirely through non-follower recommendations.

Built and operated by [Koki Naniwa](https://github.com/nannantown).
