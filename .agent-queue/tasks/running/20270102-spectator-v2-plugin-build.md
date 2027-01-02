---
id: 20270102-spectator-v2-plugin-build
title: Build the v2-patched spectator-view plugin package for real-device testing
base: main
allowed_tools: Read, Write, Edit, Bash, Glob, Grep
permission_mode: acceptEdits
max_turns: 40
max_budget_usd: 10
timeout_secs: 3600
---

# Task: build the v2 plugin package

## Goal

Produce the installable Spectator View plugin package built from the v2-patched
source, so Yen can run the real-device smoke test (Even G2 `?record=1`, PIN
pairing, record, download) with the package ready on his Mac. The audit rule
applies: build from source, never the official website tarball.

## Source tree (must match v2 exactly)

1. Start from base main (audited commit 18812e2).
2. Cherry-pick the two v2 patch commits from branch
   `agent/20261229-spectator-v2-flaky-recheck` (tip 82cab0a):
   - 5da664b (src/finish-queue.ts)
   - b7c347b (sdk/dom.ts)
3. Verify the resulting source tree is identical to 82cab0a
   (`git diff 82cab0a` over the repo, excluding .agent-queue, must be empty).
   If a cherry-pick conflicts or the diff is not empty, STOP and report —
   do not improvise a fix.

## Steps

1. Write your result file FIRST with a skeleton and update it as you go.
2. Check free disk space on the data volume and record it in the result.
   If under 5 GiB free, STOP and report it as a blocker (this Mac has filled
   up during spectator-view work before).
3. `npm ci`
4. `npm run check` — must be fully green (unit tests >= 52 pass / 0 fail).
   If check fails on the patched tree, STOP and report the failure output.
   (The full Playwright browser suite is NOT required: the flaky-recheck task
   already cleared this exact tree at 50 passed / 1 failed / 9 skipped.)
5. Run the project's own release build — the same pipeline whose output
   `npm run check` verifies (find the script in package.json) — to produce
   the plugin package artifact.
6. Copy the artifact to `~/spectator-view-beta/` (create the directory) and
   record in your result: exact filename, byte size, sha256, and the full
   path. Also record the build command you used.

## Hard limits

- Do NOT upload the package to Even Hub, install it on any device, or open
  a PR. Yen runs the device test himself in a later step.
- Do not change any source files beyond the two cherry-picks.
- If the release build script is ambiguous (several candidates), pick the one
  whose output `npm run check` verifies and say which you picked and why.
