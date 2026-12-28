# Result: Spectator View: flakiness recheck — repeat browser regression on patched v2 vs base

- task: `20261229-spectator-v2-flaky-recheck`
- status: **done** (claude exit code 0)
- branch: `agent/20261229-spectator-v2-flaky-recheck`
- branch_push: `ok`
- worktree: `/Users/yen/repo/spectator-view-queue-worktrees/20261229-spectator-v2-flaky-recheck`
- session_id: `727fc248-dfb9-4442-96da-d4e3af23cd0d`
- total_cost_usd: `0.8989016000000001`
- num_turns: `27`

## Files changed

```
82cab0a Wait for the srcdoc document in warmSandbox so screenshot capture does not race a null body
49b158b Bound the finish queue so a failed worker load cannot hang the save forever

 sdk/dom.ts          | 32 ++++++++++++++++++++++++++++++++
 src/finish-queue.ts | 36 ++++++++++++++++++++++++++++++++----
 2 files changed, 64 insertions(+), 4 deletions(-)

```

## Agent result

## Spectator View patch v2: the finish failures are flaky and environmental, not caused by the patch

None of finish:48, :132 or :164 is patch-sensitive. All three failed at least once on unpatched base in this environment, and finish:48 flipped between pass and fail on both code states. This time the full patched suite scored **50 passed / 1 failed / 9 skipped**, above the 48-pass gate. Base scored 47/4/9. Nothing was pushed, opened as a PR, or merged.

### Base and diff check
- `git log -1 main` shows `commit 18812e2fcf59aa15435ff9755fca64941f76186c`, "Keep the README navigation on one line on phones". This is the expected base.
- `patches-2026-12-25.patch` was cloned to `/tmp/sv-patch-recheck` and applied as the two one-file commits with the messages you gave: 49b158b for `src/finish-queue.ts`, then 82cab0a for `sdk/dom.ts`.
- `git diff 18812e2..HEAD` is byte-for-byte identical to the patch file: 2 files, +64/−4.
- **Deviation:** the branch `fix/finish-hang-and-video-capture` already existed and is checked out in the previous task's worktree (`20261229-spectator-v2-upstream`, b7c347b). I didn't touch that worktree. The two commits are on this worktree's branch, `agent/20261229-spectator-v2-flaky-recheck`. Its tree hash (71644af) is identical to b7c347b's, so the code under test is exactly the requested branch.
- Base ran in a separate detached worktree at 18812e2: `../20261229-flaky-recheck-base`.

### check (patched)
`npm run check` exited 0: unit tests 52 passed / 0 failed, and the release check passed.

### Every run
Both web servers use fixed ports with `reuseExistingServer`, so a leftover server could have run the other worktree's code. I ran everything one at a time and checked before each run that ports 5190 and 8790 were free. Each log records the commit, tree hash and a clean working tree. The single-spec form `npm run test:browser -- tests/finish.spec.ts` worked as written. I alternated the C runs between patched and base (rather than three, then three) so any drift on the machine would hit both equally.

| Run | Code | Passed / Failed / Skipped | Failing tests |
|---|---|---|---|
| A (full) | patched | **50 / 1 / 9** | perspective:10 |
| B (full) | base | 47 / 4 / 9 | finish:48, finish:164, perspective:10, video:245 |
| C1 | patched | 2 / 1 | finish:48 |
| C1 | base | 3 / 0 | none |
| C2 | patched | 3 / 0 | none |
| C2 | base | 3 / 0 | none |
| C3 | patched | 2 / 1 | finish:48 |
| C3 | base | 1 / 2 | finish:48, finish:132 |

### finish:48, :132 and :164 across all runs

| Test | Patched (A, C1, C2, C3) | Base (B, C1, C2, C3) |
|---|---|---|
| finish:48 | pass, **fail**, pass, **fail** (2 of 4) | **fail**, pass, pass, **fail** (2 of 4) |
| finish:132 | pass, pass, pass, pass (4 of 4) | pass, pass, pass, **fail** (3 of 4) |
| finish:164 | pass, pass, pass, pass (4 of 4) | **fail**, pass, pass, pass (3 of 4) |

The failures look the same on both code states:
- finish:48 failed in two ways: "High quality" count was 1 where 2 was expected (base B and patched C1), and `#library` was still disabled (base C3 and patched C3).
- The second of those, `#library` still disabled, is also what failed finish:132 in base C3 and perspective:10 in RUN B.

### Verdict
- **finish:48** is environmental (it fails on base) and flaky (it flips within both patched and base runs). It is not patch-sensitive.
- **finish:132** is environmental (it failed on base in C3) and flaky on base. It passed on every patched run, so it is not patch-sensitive.
- **finish:164** is environmental (it failed on base in RUN B) and flaky on base. It passed on every patched run, so it is not patch-sensitive.
- **No test is patch-sensitive.** No test failed on every patched run while passing on every base run.

Outside the finish spec:
- **perspective:10** failed in both full runs, so it is environmental.
- **video:245** failed on base only, with `Cannot read properties of null (reading 'appendChild')` inside modern-screenshot. That is the null-body race the `sdk/dom.ts` change targets, and it passed on the patched run.
- **recovery:14** passed in both full runs.

The earlier 46-pass result looks like finish-spec flakiness: its extra failures were finish:48 and :164, which both also fail on base here. Because finish:48 fails about half the time on either code state, one full run can land anywhere from about 46 to 50.

### Files
- Run logs and JSON reports are in `/tmp/sv-recheck-runs/`. The runner and summarizer scripts are in `/tmp/sv-recheck-tools/`.
- The base worktree `../20261229-flaky-recheck-base` is still there. Remove it with `git worktree remove` when you're done.

## Runner policy

secret scan: clean (unpushed commits + staged changes)
branch push: ok

## Continue this session

New task file with frontmatter `resume: "727fc248-dfb9-4442-96da-d4e3af23cd0d"` continues the same Claude session instead of starting fresh.
