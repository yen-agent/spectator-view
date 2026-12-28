# Result: Spectator View: turn patch v2 into a clean feature branch on the fork and push it (no PR)

- task: `20261229-spectator-v2-upstream`
- status: **done** (claude exit code 0)
- branch: `agent/20261229-spectator-v2-upstream`
- branch_push: `ok`
- worktree: `/Users/yen/repo/spectator-view-queue-worktrees/20261229-spectator-v2-upstream`
- session_id: `f6212a3a-d3d4-40a5-aff9-e3e547d5b8aa`
- total_cost_usd: `0.5942103999999999`
- num_turns: `13`

## Files changed

```
b7c347b Wait for the srcdoc document in warmSandbox so screenshot capture does not race a null body
5da664b Bound the finish queue so a failed worker load cannot hang the save forever

 sdk/dom.ts          | 32 ++++++++++++++++++++++++++++++++
 src/finish-queue.ts | 36 ++++++++++++++++++++++++++++++++----
 2 files changed, 64 insertions(+), 4 deletions(-)

```

## Agent result

I stopped before pushing. The branch and both commits exist locally, but the browser suite came in at 46 passed / 5 failed / 9 skipped, below the 48 you set as the floor. Nothing was pushed, there's no PR, and main is unchanged.

**`git log -1 main`**
```
commit 18812e2fcf59aa15435ff9755fca64941f76186c
Author: coob113 <11614919+coob113@users.noreply.github.com>
Date:   Mon Dec 21 17:51:50 2026 +0100

    Keep the README navigation on one line on phones
```

**Branch:** `fix/finish-hang-and-video-capture`, created from 18812e2 and **not pushed**.

**Commits**
- `5da664b`: Bound the finish queue so a failed worker load cannot hang the save forever (`src/finish-queue.ts` only)
- `b7c347b`: Wait for the srcdoc document in warmSandbox so screenshot capture does not race a null body (`sdk/dom.ts` only)

**`git diff --stat 18812e2..HEAD`**
```
 sdk/dom.ts          | 32 ++++++++++++++++++++++++++++++++
 src/finish-queue.ts | 36 ++++++++++++++++++++++++++++++++----
 2 files changed, 64 insertions(+), 4 deletions(-)
```
The diff is identical to `patches-2026-12-25.patch`, `index` blob hashes included. Both files are byte-identical to `dom.ts` and `finish-queue.ts` in the patch repo. `src/recording.ts` and `src/replay-capture.ts` are untouched.

**`npm run check`** (after `npm ci`, since node_modules was missing): exit 0, 52 pass / 0 fail.

**`npm run test:browser`**: 46 passed / 5 failed / 9 skipped (exit 1).
- **Baseline failures, as expected:** finish.spec.ts:132, perspective.spec.ts:10, recovery.spec.ts:14.
- **New failures:**
  - `finish.spec.ts:48`: waited 35 s for a second "High quality" button and only one appeared.
  - `finish.spec.ts:164`: the take state stayed "PREVIEW" instead of "RECORDING" after clicking Record.
- `video.spec.ts:245` passed.

**Are the patches to blame?** Probably not. I ran `tests/finish.spec.ts` alone on both commits:

| finish.spec.ts | Branch (patched) | 18812e2 (unpatched) |
|---|---|---|
| :48 | fail | fail (at line 26: Library button never enabled after Stop) |
| :132 | fail | **pass** |
| :164 | fail | fail (same "PREVIEW" error) |

So :48 and :164 also fail on plain upstream on this machine, which points to the environment rather than the patch. Your baseline list does include :132, but it passed on the unpatched base in this one run. Since the finish-queue commit changes timeouts, that test may be sensitive to the patch. It's worth checking before you rely on that baseline.

**Decision for you:** if you accept :48 and :164 as environment failures, the push is just `git push origin fix/finish-hang-and-video-capture`. Logs are in `/tmp/pw.log` (full run), `/tmp/pw-finish-branch.log` and `/tmp/pw-finish-base.log`.

The branch name is the one you gave me. Your RFC 0014 rules would want `bugfix/<TICKET>-…` with a ticket ID, so give me a ticket if you want it renamed before the push.

## Runner policy

secret scan: clean (unpushed commits + staged changes)
branch push: ok

## Continue this session

New task file with frontmatter `resume: "f6212a3a-d3d4-40a5-aff9-e3e547d5b8aa"` continues the same Claude session instead of starting fresh.
