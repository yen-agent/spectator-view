---
id: 20261229-spectator-v2-upstream
title: Spectator View: turn patch v2 into a clean feature branch on the fork and push it (no PR)
base: main
allowed_tools: Read, Write, Edit, Bash, Glob, Grep, WebFetch
permission_mode: acceptEdits
max_turns: 40
max_budget_usd: 10
timeout_secs: 3600
---

## Background

This repo is the fork yen-agent/spectator-view of coob113/spectator-view. Upstream main is pinned for this job at commit 18812e2fcf59aa15435ff9755fca64941f76186c (v0.6.3). Your base is the LOCAL main branch of this queue clone. In your report, include the output of `git log -1 main`.

Goal: turn the existing patch v2 into a clean feature branch based on 18812e2 and push that branch to origin (the fork). Do NOT open a pull request, do NOT merge anything.

Patch v2 lives in the GitHub repo yen-agent/spectator-view-patch as the file patches-2026-12-25.patch (2 files, +64/−4), with the full patched files finish-queue.ts and dom.ts alongside it for inspection. It changes exactly two files:

- src/finish-queue.ts — a worker-load probe that fails after 5 s, plus a 60 s silence watchdog, so a finish worker that fails to load no longer wedges the save flow on "Saving take…" forever.
- sdk/dom.ts — warmSandbox now waits for the srcdoc document itself (URL about:srcdoc) plus its body, instead of being fooled by about:blank's ready-made body; this fixes the modern-screenshot capture TypeError.

## Steps

1. Verify the base first: run `git log -1 main`. If main is NOT at 18812e2fcf59aa15435ff9755fca64941f76186c, stop and report the actual HEAD instead of proceeding.
2. In your worktree, create branch fix/finish-hang-and-video-capture from main (18812e2) and switch to it.
3. Get the patch file: clone the patch repo to /tmp with `git clone ssh://git@ssh.github.com:443/yen-agent/spectator-view-patch.git /tmp/spectator-view-patch` (this machine authenticates as antigenius0910, a collaborator on that repo). If the clone fails, stop and report the exact error. Read patches-2026-12-25.patch from that clone.
4. Apply the patch as TWO separate commits, one file each, in this order:
   - Commit 1 (src/finish-queue.ts only): "Bound the finish queue so a failed worker load cannot hang the save forever"
   - Commit 2 (sdk/dom.ts only): "Wait for the srcdoc document in warmSandbox so screenshot capture does not race a null body"
   After both commits, `git diff 18812e2..HEAD` must exactly equal the patch file's diff (2 files, +64/−4). If it does not match, stop and report.
5. If node_modules is missing in the worktree, run `npm ci` first. Then run `npm run check` — it must exit 0 with unit tests at least 52 pass / 0 fail.
6. Run `npm run test:browser` — expected result: 48 passed / 3 failed / 9 skipped. The 3 failures must be exactly the pre-existing baseline ones: finish.spec.ts:132, perspective.spec.ts:10, recovery.spec.ts:14. The video test at tests/video.spec.ts:245 must pass. Report the actual numbers whatever they are; if passed is below 48 or any new failure appears, stop BEFORE pushing and report.
7. Push the feature branch to origin (the fork): `git push origin fix/finish-hang-and-video-capture`.
8. Report back: the output of `git log -1 main`, the branch name, the two commit hashes, the `git diff --stat 18812e2..HEAD` output, and the check + Playwright results.

## Not in scope

- No pull request, no merge, no changes to main.
- Do NOT include any other changes — in particular nothing from patch v3: src/recording.ts and src/replay-capture.ts must remain untouched.
- Do not commit any secrets, tokens, or .env files.
