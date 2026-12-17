# Fork features (`seniorverse` branch)

Dean's fork of [pingdotgg/t3code](https://github.com/pingdotgg/t3code). This file lists what the fork adds on top of upstream `main`, why, and what to protect when rebasing. Keep it current: add a line when a fork feature lands, and drop the entry when upstream ships an equivalent.

- Branch: `seniorverse` on `origin` (deanseniorverse/t3code). Upstream: `upstream` (pingdotgg/t3code).
- `seniorverse` is always a linear stack on upstream `main`, never a merge. The fork's commits: `git log --reverse --oneline upstream/main..seniorverse`; its whole change: `git diff upstream/main...seniorverse`.
- Fork-only modules start with a `// Fork-only:` comment, so `git grep "Fork-only"` finds them.

## Updating from upstream

Each update replays the fork onto the newest upstream `main` and force-pushes `seniorverse`. Commit history is not kept; only the features are.

1. `git fetch upstream`, then `git worktree add -b upstream-sync-<date> ../t3code-upstream-sync seniorverse` and `vp i` there.
2. Read what upstream shipped since the fork's base: `git log --oneline $(git merge-base seniorverse upstream/main)..upstream/main`, grepped for each feature's area. Where upstream now covers a fork feature, drop the fork's version and update its entry below.
3. `git rebase upstream/main`, or merge it in the worktree if the commit-by-commit conflicts are too many, and resolve each conflict onto upstream's new shape, keeping the feature's behavior. Each feature's "Rebase risk" line names the usual trouble.
4. Fork UI strings go through upstream's i18n as tagged templates (`<T>`, ``gt`…` ``, ``m(msg`…`)``, see `docs/internals/14_i18n.md`); run `vp run i18n:generate` in `apps/web` and `apps/mobile`, then `vp fmt` on their `translations` folders and `vp run i18n:check`.
5. Commit the merge in the worktree (with `--no-verify`; step 6 replaces it) so the checks compare against upstream's tip, then `vp run check:changed upstream/main`: format, lint and type check, knip, i18n, and the tests beside every changed file, the fork's included. Run any fork test it misses with `vp test run <files>`.
6. Make the result linear: a merged worktree becomes one commit on upstream's tip, `git commit-tree <branch>^{tree} -p <upstream tip>`. Check `git log --merges upstream/main..<branch>` is empty.
7. Each feature's "Check after an update" line by hand, then point `seniorverse` at the result, `git push --force-with-lease origin seniorverse`, and update the app (#1). Other Macs only install the DMG, so they need no git step.

## Features

### 1. T3 Code (SV) desktop app

- **Goal:** install the fork next to the official T3 Code (Beta) instead of replacing it.
- **What:** its own product name, bundle id `io.seniorverse.t3code` (an App ID on the signing team) and Electron profile folder, so window state, keychain item and single-instance lock are separate. Both apps share the same T3 home, so only one runs at a time.
- **Move from the old name:** `retire_legacy_app` in `scripts/update-sv-app.sh` quits the app under its old name, moves it to `~/Library/Caches/t3code-sv/legacy.app`, and renames its profile folder to `t3code-sv` so settings carry over. It is temporary: delete it, with `LEGACY_NAME` and `LEGACY_DATA`, once Dean's Macs have each installed T3 Code (SV) through the script.
- **Update:** `scripts/update-sv-app.sh` builds this checkout signed and notarized (see Team releases), quits the app, installs and reopens it, with a macOS notification before the quit and after the install, both saying to open the app by hand if it does not come back; then prints that the build is ready to release with `--publish`, which it never runs itself. `--unsigned` builds unsigned, for a quick local test of uncommitted work; macOS then asks for the keychain again and the app shows an older version. `--no-build` skips the build, `--rollback` swaps back, `--restart` quits and reopens it, `--status` shows what is installed. It keeps working after the app quits, so an agent inside T3 Code can run it. If T3 Code is broken, run `claude` in Terminal from this folder and use `/update-sv-app`. To update every machine at once, run Dean's personal script `t3-sv-update-all`, which lives outside this repo and sends only a build that passes `--verify` (signed and notarized).
- **Team releases:** the team installs signed builds from the fork's GitHub releases (`deanseniorverse/t3code`, public), and the app updates itself from them. `--signed` builds one on Dean's Mac without installing it, as the default run does before it installs: signed with the "Developer ID Application: Seniorverse, LLC" certificate (kept in the team's fastlane match repo as `developer_id`) and notarized with Dean's Apple ID (`T3_SV_APPLE_ID`, from the environment or the gitignored `.env.local`) and fastlane's app-specific password (`FASTLANE_APPLE_APPLICATION_SPECIFIC_PASSWORD`, already in Dean's environment), or with an App Store Connect API key in `~/.appstoreconnect` on a Mac that has one. It needs a clean, committed tree. `--publish` uploads the newest signed build, after the branch is pushed, with install steps for people and agents from `scripts/sv-release-notes.md`. Release versions are upstream's `major.minor` with patch × 100 + n (upstream 0.1.13 gives 0.1.1301, 0.1.1302, …), so they stay plain semver for the stable update channel and sort above every earlier release. Signed builds skip upstream's passkey signing, which needs a provisioning profile and upstream's Clerk domains (`build-desktop-artifact.ts`, `configuredMacPasskeySigning`).
- **Where:** `apps/desktop/package.json`, `apps/desktop/src/app/DesktopEnvironment.ts`, `DesktopUserData.ts`, `packages/contracts/src/ipc.ts`, `scripts/build-desktop-artifact.ts` (+ tests), `scripts/update-sv-app.sh`, `.agents/skills/update-sv-app/`.
- **Rebase risk:** upstream changes to app identity or the artifact script. Re-apply the id and name.
- **Check after a rebase:** the DMG installs as "T3 Code (SV)" beside "T3 Code (Beta)".

### 2. Sidebar filters by environment

- **Goal:** with several machines connected, see one machine's threads at a time, as the iPhone app already allows.
- **What:** an "All environments" pill (shown with more than one environment) beside the "All projects" pill, plus a reset button. It narrows threads, search, folders and the project picker (upstream's `SidebarProjectScopeMenu` gets only that environment's projects), and persists like the project filter. Switching environments drops chosen projects that environment lacks. The pills wrap in a narrow sidebar.
- **Where:** `apps/web/src/components/sidebar/SidebarThreadFilters.tsx`, `SidebarThreadHeader.tsx`, `components/Sidebar.tsx` (`environmentScopeGroups`, `intersectSidebarScopeKeys`), `apps/web/src/uiStateStore.ts`.
- **Check after a rebase:** with two environments, pick one and the list, search and project picker narrow to it.

### 5. Threads can attach extra folders

- **Goal:** one thread drives a spec across sibling repos, such as a docs repo and the code repos it plans for.
- **What:** threads carry an optional `folders` list, set by `thread.metadata.update` and the `t3_thread_update` MCP tool's `set_folders` action. Attached folders count as known workspaces, like project roots.
- **Where:** `apps/server/src/mcp/ThreadMetadataMcpService.ts`, `apps/server/src/mcp/toolkits/orchestrator/tools.ts`, `apps/server/src/orchestration-v2/{Orchestrator,ProjectionStore}.ts`, `apps/server/src/workspace/KnownWorkspaces.ts`, `packages/contracts/src/{orchestrationV2,threadMetadataMcp}.ts` (the shell field, `OrchestrationV2ThreadShellPatch`), `packages/contracts/src/orchestrationV2ShellWire.ts` (`folders: "keep"`), `packages/client-runtime/src/state/models.ts`, `threadShell.ts` (`folders` on `ThreadWorkspace`), `apps/server/src/provider/agentContextBudget.json`.
- **Rebase risk:** high (contracts, projections, MCP tool descriptions). A new upstream list of every shell field (the patch schema, the wire policy, `ThreadWorkspace`) needs `folders` added. Re-run the agent context budget check after touching tool text; the fork's tool text adds 378 bytes to `mcpToolListJsonBytes`.
- **Upstream overlap:** upstream's multi-repo projects (#35925, `docs/user/multi-repo-projects.md`) track folders per project or build per-thread task folders of new worktrees; neither attaches an existing checkout that differs per thread, such as a spec's feature worktree.

### 6. Files and Diff switch between a thread's repositories

- **Goal:** review every repo a spec thread touched from one thread.
- **What:** with attached folders, a row of repository pills sits under the Files and Diff headers; the selected one is filled. Files opens that repo as a folder. Diff shows its branch and working-tree changes (turn checkpoints cover only the thread's own checkout). Clicking a file in another repo's diff opens it by absolute path.
- **Where:** `apps/web/src/components/ThreadRepoPills.tsx`, `DiffPanel.tsx`, `DiffPanelShell.tsx`, `chat/RightPanelSurfaceContent.tsx`, `apps/web/src/diffFileActions.ts` (+ test).
- **Check after a rebase:** a thread with a second repo attached → Changes → that repo's tab → click a file; it opens.

### 7. Thread list sorted by status

- **Goal:** the newest thread is on top, and each status tab lists what needs Dean.
- **What:** the main (active) section runs newest first across every status. Statuses follow upstream's row status, so a failure already opened files under Read, as the row shows it. A Read thread goes by its latest activity (created, unsettled, last user message, last run requested, started or finished); every other thread by when its last run finished, else started, else when it was created. Each thread files under one status: Input (input, approval, a guest request, an open spec question, a finished plan waiting for approval, or a sign-in request), Failed (failed or limited), Done (an unread finish), Read, Working, or Waiting (idle runtime, or a run blocked on a thread wait). Working, snoozed and settled sections keep upstream behavior. Pinned threads have no section on web and desktop (#10). Dragging to reorder the main list is gone, since the sort decides the order.
- **Status tabs (web, desktop and mobile):** a row under the environment and project pills (mobile: at the top of the thread list, hidden while searching): All, Open, then every state in list order (Input, Failed, Done, Read, Working, Waiting, Snoozed, Settled), each but All with its count after the other filters. Open lists every thread that is not settled: the main list and the Working and Snoozed shelves, with their headers; its count is All's total minus Settled's. A state with no threads has no tab. A tab lists only that state, pinned threads included, and hides the rest; a shelf tab lists its shelf open and flat, without the shelf's header, whatever the shelf's toggle says. Settled counts older settled threads not loaded yet, as its shelf header does. A working thread still in the pinned or main list (Working section off, or a mobile pin) counts as Working. A waiting thread counts as Waiting wherever it sits, the Working shelf included; the Waiting tab lists it flat. All is chosen on every app start, and the list returns to All when the chosen state empties. Search always covers every thread.
- **Status chip (web and desktop):** the chat header shows the thread's status after its title, as one of the tab names. Clicking it chooses that tab in the sidebar and opens the sidebar if it is hidden; the pin, environment and project filters stay as they are. Drafts, archived threads and subagent threads have no chip. The chip reads the thread alone, so a thread in its Working exit grace already shows its next status. The chosen tab lives in `uiStateStore.ts` (`sidebarStatusTab`, not saved) so the chip can set it; the chip is `chat/ThreadStatusChip.tsx` in `chat/ChatHeader.tsx`, over `sidebarStatusTabOf` in `sidebarStatusSort.ts` (+ test).
- **Where:** shared `sortThreadsByStatusTime` in `packages/client-runtime/src/state/threadSort.ts` (+ test), and `threadHasPlanReady` plus the sign-in check in `isThreadWorking` in `threadInbox.ts`; `hasPendingSignIn` on the shell in `models.ts`. Both clients partition through upstream's shared `partitionThreadList` (`packages/client-runtime/src/state/threadList.ts`), which takes the fork's `sortActive` (this order) and `pinsInline` (#10) options. Web supplies its groups in `apps/web/src/components/sidebarStatusSort.ts` (`applySidebarStatusTab` for the tabs, over the shared `applyThreadStatusTab` in `threadSort.ts`), used in `Sidebar.tsx` (`partitionSidebarThreads` + `Sidebar.test.ts`); the tab row is `SidebarStatusTabs` in `sidebar/SidebarThreadFilters.tsx`. Mobile supplies them in `sortThreadsByListStatus` and takes the tab as `statusTab` in `buildThreadListItems` (`apps/mobile/src/features/threads/threadList.ts` + test, `useThreadList.ts` + test); its chips are `ThreadListStatusTabs.tsx`, in the list header of `HomeScreen.tsx` and `ThreadNavigationSidebar.tsx`.
- **Mobile:** active rows can no longer move up or down (`useThreadList.ts` offers Move up/down for pinned rows only; `ThreadArrangementSheet.tsx` refuses moves inside the active section). Upstream tests of a hand-ordered Active section don't apply and are dropped from `threadList.test.ts`; a group still stays together, led by its first member in this order.
- **Rebase risk:** medium. Upstream's list sort options (`sortActiveBySend`, order keys, the Working shelf, `partitionThreadList`) may change; keep this sort for the active section on both clients.
- **Check after an update:** finish a turn in an older thread; it sits on top of the list. Click the Done tab; only unread Done threads show and the shelves hide. Open each one and move away; the Done tab goes and the list is back on All. Click Settled; only settled threads show, with no Settled header. On mobile, the same chips sit above the thread list. Open a thread; its status shows after the title, and clicking it selects that tab.

### 8. Spec questions in any thread

- **Goal:** answer a spec's open questions without leaving T3, see the spec and its ticket from the thread, and have threads waiting on an answer rise to the top. Works with any spec system that uses this format.
- **What:**
  - One format: `questions.yml` in the `pb-questions` format. A folder spec keeps it as a file; a single-file spec keeps the same YAML in a fenced block under `## Open Questions`.
  - A thread's slug is its title, then its branch's last part, in any lowercase kebab form. T3 looks in its worktree, attached folders and projects, in that order.
  - Each repo can commit a `t3-specs.json` listing spec paths, ticket link and answers-complete message. With none, T3 uses `specs/<slug>/spec.md` and `questions.yml`, with no ticket link.
  - `t3-specs.json` is shared with everyone working in that repo's factory setup, so it holds team-wide configuration only. Never put personal information in it, such as a person's name or a token.
  - Details panel: a "Spec" section with the title, ticket link and open-question count. Composer card (web) and thread-screen card (mobile): every question field, plus Answer, Comment, Assign to…, Skip for now, previous/next, and tabs when an agent question is open too.
  - Answers only write the file. When the last open question is answered, the thread gets one message from the config's template.
  - Every write re-reads the file first and changes one field, so the rest of the file stays as written. An open file in the Files panel re-reads after each save.
  - Needs input: a thread with any open question, whoever it is assigned to, shows Input and sorts into the top group. Running turns, failures and other requests keep their status; settled threads are not read. Files re-read when a turn ends and when the app regains focus, including where a thread's spec could still appear, so outside edits and new specs can lag until then.
- **Where:**
  - Format and config: `packages/shared/src/specQuestions.ts` (+ test, `./specQuestions` export).
  - Discovery, actions, status: `packages/client-runtime/src/state/specQuestions.ts` (+ test, `./state/spec-questions` export).
  - Web: `apps/web/src/specQuestionsState.ts`, `apps/web/src/components/chat/{ComposerSpecQuestionsPanel,ThreadSpecPanel}.tsx`, `ChatComposer.tsx`, `ThreadDetailsPanel.tsx`, `threadDetailsItems.ts`, `Sidebar.tsx`, `sidebar/SidebarThreadRow.tsx`, `sidebarStatusSort.ts`, `chat/RightPanelSurfaceContent.tsx`.
  - Mobile: `apps/mobile/src/state/specQuestions.ts`, `apps/mobile/src/features/threads/{SpecQuestionsCard.tsx,ThreadDetailScreen.tsx,threadList.ts,useThreadList.ts,thread-list-items.tsx}`.
- **Known limits:** T3 writes comments with a blank `by`, shown as "You", because it has no identity of its own; whatever syncs the file fills it in (pb-cos does, from the Company OS token's `/me`). Repos with nothing to sign them keep them unsigned.
- **Check after an update:** a thread named after a folder spec and one named after a single-file spec each show the card and the Input status; answering changes only that `answer` line. Name a thread after a spec that does not exist yet, create the file, and refocus the app; the Spec section appears without a reload.

### 9. Threads stay unread until you leave them

- **Goal:** opening a Done thread for a quick look doesn't lose its Done status or make it jump in the list.
- **What:** T3 sends a thread's visit when you move away from it, not while it is open, so its status and list position hold until then. Mark unread on the open thread stays. Closing or reloading the app with a thread open leaves it unread. Activity only counts while the thread is visible, and a visit that fails on leaving is sent once more on the next session unless the thread's last visit changed meanwhile.
- **Where:** `startThreadVisitTracker` in `packages/client-runtime/src/state/threadVisits.ts` (+ test), shared by the atom tracker web and mobile use and the `ThreadVisits` service.
- **Rebase risk:** medium. This replaces upstream's dispatch-while-viewing logic (its streaming throttle and open-confirmation retries), so re-apply against any changes there.
- **Check after an update:** open a Done thread; it stays Done. Open another thread; the first moves to the read group.

### 10. Pin filter

- **Goal:** narrow a long thread list to what is in focus, with one mark that follows Dean to every device and to mobile.
- **What:** the pin is the mark, stored by each thread's server, so it syncs. The row's hover pin is upstream's. The thread menu's Pin/Unpin and a pin toggle in the chat header do the same; the header toggle can pin a thread the filter hides. Pinned threads have no section of their own on web and desktop: they sort in with the rest (#7) and move to Working like any thread. The pin button beside the project filter only filters the list to pinned threads. Dragging a row onto the Pinned drop target during a drag still pins it. Mobile has no pin filter, so it keeps upstream's pinned section on top in dragged order. The filter's on/off is saved per browser or app install. Pin rules are upstream's: pinned threads never auto-settle, and settling clears the pin. So the filter keeps settled threads: the Settled shelf and tab list them while it is on.
- **Old favorites:** the earlier browser-only stars (`favoriteThreadKeys` in local storage) become pins once, when each thread's server config loads, and the keys are then deleted. Threads on a machine without the `threadPinning` capability keep nothing. Keys for a machine that never connects stay stored until it does. The old filter's on/off carries over.
- **Where:** `apps/web/src/favoritePinMigration.ts` (+ test, run from `Sidebar.tsx`), `uiStateStore.ts` (+ test: `sidebarPinnedOnly`, `legacyFavoriteThreadKeys`), `components/Sidebar.tsx` (`partitionSidebarThreads` + `Sidebar.test.ts`, `NO_REORDERABLE_KEYS`), `pinsInline` in `packages/client-runtime/src/state/threadList.ts`, `threadInbox.ts` (pins get the Working exit grace, + test), `sidebar/SidebarThreadHeader.tsx`, `sidebar/SidebarThreadRow.tsx` (`pinButton`), `chat/ThreadPinToggle.tsx`, `chat/threadPinToggle.logic.ts` (+ test), `chat/ChatHeader.tsx`.
- **Rebase risk:** low to medium. Upstream changes to the sidebar partition, pinned sort or Working shelf tracker need the filter's sort and working-pin placement re-applied. The migration can be deleted once no install still has favorites.
- **Check after an update:** pin a thread from its chat header, turn on the filter, reload; only pinned threads show, ordered by status, and the filter is still on. Send a message in a pinned thread; it moves to Working, and back into the list by time when the turn ends. Turn the filter off; pins sit among the other threads, not on top.

### 11. Pull requests only check out in their own repository

- **Goal:** opening another repository's PR from a thread can't put its code, remote and worktree in the wrong repo.
- **What:** `preparePullRequestThread` fails before any write unless the PR's base repository matches a raw `remote.<name>.url` of the workspace. An SSH alias host with no dot, such as `github-work`, compares by path. The PR detail reports `checkoutAvailable`, and web disables Check out and the PR row's Resolve and Fix with the reason. The machine picker then lists only machines holding the PR's repository. Web and mobile show a `GitManagerError`'s detail without its prefix. Linking and reading a foreign PR stay available.
- **Where:** `apps/server/src/git/pullRequestCheckoutGuard.ts`, `apps/server/src/git/GitManager.ts`, `apps/server/src/pullRequest/PullRequestService.ts`, `packages/contracts/src/{git,pullRequest}.ts`, `apps/web/src/components/pullRequest/{PullRequestDetailPanel,PullRequestDetailActions}.tsx, usePullRequestActions.ts`, `pullRequestDetail.logic.ts`, `pullRequestProjectAssignment.logic.ts`, `apps/web/src/components/chat/ThreadDetailsPrRow.tsx`, `apps/web/src/components/PullRequestThreadDialog.tsx`, `apps/mobile/src/state/threadOutboxDelivery.ts`.
- **Rebase risk:** medium. Upstream may change `preparePullRequestThread` or the panel's handoff; the guard must stay ahead of the `input.mode` split. Upstream's local-remote test fixtures will fail the guard until they use a visible URL. Upstream checks out a TanStack Source PR in a GitHub checkout of the same `owner/name` (its "companion"); the guard still compares hosts, so that works only once the checkout has a remote on the Source repository, and its Source test adds one. `apps/server/testkit/PullRequestServiceHarness.ts` gives the service a real `GitVcsDriver` that fails at once on fixture paths not on disk.
- **Check after a rebase:** run the `refuses another repository's PR` cases in `apps/server/src/git/GitManager.test.ts`.

### 12. Machine nicknames on this device

- **Goal:** call a machine "Air" in T3 Code on one device, the way the iPhone's Label field does, without renaming the Mac or changing what other devices show.
- **What:**
  - The nickname is stored with the saved environment in this device's connection catalog (`environmentNicknames`), never on a server. Platform environments (this machine, desktop-local backends) take one too, though they have no saved routes.
  - It wins over every other name: pairing, T3 Connect records, platform and descriptor labels. The registry re-applies it whenever a registration replaces the entry, so reconnects, relay refreshes and re-pairing keep it. Only another rename on the device changes it; blank goes back to the saved route's label.
  - Web/desktop: Rename… in the ⋯ menu of the selected machine (Settings → Sharing & access) and of each saved environment (Settings → Environments), T3 Connect ones included. It opens upstream's `RenameEnvironmentDialog`, rewired to set the nickname instead of upstream's server-wide name. It is never locked and works offline.
  - Mobile: the environment's Label field sets the same nickname; changing only the label no longer re-pairs. Upstream removed that field; the fork keeps it in `ConnectionEnvironmentRow.tsx`.
  - Removing an environment forgets its nickname. Servers ignore a leftover `environmentLabel` setting from the earlier server-side design.
- **Upstream overlap:** upstream names an environment once for every device (#49799: the server's `environmentName` setting, `t3 environment name`). That name arrives as the route label, so a nickname still wins over it on this device, and with no nickname the device shows it. The web dialog no longer offers the server-wide rename; `t3 environment name "<name>"` on the machine still sets it.
- **Where:** `packages/client-runtime/src/connection/catalog.ts` (`nickname`, `connectionEntryLabel`, `entryWithNickname`), `connection/registry.ts` (`setNickname`, `withSavedNickname`), `platform/storageDocument.ts` (+ test), `platform/persistence.ts`, `state/connections.ts`, `state/presentation.ts`, and readers that show an entry's name in client-runtime, web and mobile (`connectionEntryLabel`). Storage: `apps/web/src/connection/storage.ts`, `apps/mobile/src/connection/storage.ts`, `apps/desktop/src/app/DesktopConnectionCatalogStore.ts`. UI: `apps/web/src/components/settings/{RenameEnvironmentDialog,ConnectionsSettings,SavedEnvironmentRows}.tsx`, `apps/mobile/src/features/connection/{useConnectionController.ts,ConnectionEnvironmentRow.tsx}`.
- **Rebase risk:** medium. New upstream code that reads `entry.target.label` for display shows the route label instead of the nickname; switch it to `connectionEntryLabel`. Upstream changes to how the registry installs entries must keep `withSavedNickname`. Upstream moved the registry tests to stories (`packages/client-runtime/stories`), so the nickname cases from the old `registry.test.ts` are not yet ported.
- **Check after an update:** rename a remote machine from Settings → Environments, reconnect it and reload; the sidebar and settings keep the new name, and another device still shows its own. Clear it; the saved name returns.

## Surfaces

| Feature                              | Web/desktop | Mobile                          |
| ------------------------------------ | ----------- | ------------------------------- |
| 1. SV desktop app                    | yes         | n/a                             |
| 2. Sidebar environment filter        | yes         | upstream already has it         |
| 4–5. Branch names, attached folders  | server      | server                          |
| 6. Repo pills in Files/Diff          | yes         | no                              |
| 7. Status sort                       | yes         | yes                             |
| 8. Spec questions                    | yes         | yes, summary in the card header |
| 9. Unread until you leave            | yes         | yes                             |
| 10. Pin filter                       | yes         | pins sync; no filter            |
| 11. PR checkout guard                | yes         | server, refusal text            |
| 12. Machine nicknames on this device | yes         | yes, through the Label field    |
