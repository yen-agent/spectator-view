---
id: 20261229-spectator-v2-flaky-recheck
title: Spectator View: flakiness recheck — repeat browser regression on patched v2 vs base
base: main
allowed_tools: Read, Write, Edit, Bash, Glob, Grep, WebFetch
permission_mode: acceptEdits
max_turns: 40
max_budget_usd: 10
timeout_secs: 3600
---

## Background

This repo is the fork yen-agent/spectator-view of coob113/spectator-view. Upstream main is pinned for this job at commit 18812e2fcf59aa15435ff9755fca64941f76186c (v0.6.3). Your base is the LOCAL main branch of this queue clone.

The previous queue task (20261229-spectator-v2-upstream) built patch v2 as two commits on branch fix/finish-hang-and-video-capture, check was green (unit 52/0), but the browser regression came back 46 passed / 5 failed / 9 skipped, below the 48-pass gate, so nothing was pushed. Failures were finish.spec.ts:48, finish.spec.ts:164, finish.spec.ts:132, perspective.spec.ts:10, recovery.spec.ts:14. For reference, the same patch scored 48/3/9 on a different Mac clone in December 2026 (failures only finish:132, perspective:10, recovery:14). The finish spec looks timing/environment-sensitive; this task exists to establish that with repeated runs in THIS environment.

Patch v2 lives in the GitHub repo yen-agent/spectator-view-patch as patches-2026-12-25.patch (2 files, +64/−4): src/finish-queue.ts and sdk/dom.ts.

## Steps (in priority order — if time runs short, earlier steps matter most)

1. Verify the base: `git log -1 main` must show 18812e2fcf59aa15435ff9755fca64941f76186c. If not, stop and report.
2. Rebuild the patched state: clone yen-agent/spectator-view-patch to /tmp (this machine authenticates as antigenius0910, a collaborator), create branch fix/finish-hang-and-video-capture from main, apply the patch as two one-file commits ("Bound the finish queue so a failed worker load cannot hang the save forever" for src/finish-queue.ts, then "Wait for the srcdoc document in warmSandbox so screenshot capture does not race a null body" for sdk/dom.ts), and verify `git diff 18812e2..HEAD` exactly equals the patch file (2 files, +64/−4). If it does not match, stop and report.
3. If node_modules is missing, run `npm ci`. Run `npm run check` once on the patched branch; record the result.
4. RUN A (patched, full suite): `npm run test:browser` on the patched branch. Record passed/failed/skipped and the exact failing test list.
5. RUN B (base, full suite): in a SEPARATE worktree checked out at 18812e2 (do not disturb the patched branch), run `npm ci` if needed and `npm run test:browser`. Record the same data.
6. RUNS C (finish spec repeats): run only the finish spec (`npm run test:browser -- tests/finish.spec.ts` — if that argument form does not work, use the repo's equivalent way to run a single spec file and say what you used) THREE times on the patched branch and THREE times on the base worktree. For each run record the per-test outcome of finish.spec.ts:48, :132 and :164 specifically (pass or fail), plus the spec's total pass/fail count.
7. Do NOT push anything, do NOT open a PR, do NOT merge. 

## Report

- `git log -1 main` output and the diff-verification result.
- check result.
- A table of every run (A, B, and each C run): code state (patched/base), passed/failed/skipped, failing tests.
- A per-test summary for finish:48, :132, :164 across all runs on both code states.
- Your verdict, using exactly this logic: a test that fails on base in this environment is environmental; a test that flips pass/fail between runs of the SAME code state is flaky; a test that fails on every patched run and passes on every base run is patch-sensitive and must be flagged as such.
