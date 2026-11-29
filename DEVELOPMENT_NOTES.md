# Development Notes: Linux Playback and Cross-Course Data

These notes summarize the changes in this Linux-focused fork relative to
upstream Ckourse v1.2.0, along with verification status and follow-up work.

## Repository state

- Upstream base: `92cbe59` (`v1.2.0`, `main`).
- Working branch: `wip/appimage-media-framework`.
- Progress/sync baseline: `05079c8` (`Improve Linux packaging and sync shared video progress`), before the fork branding changes.
- The branch also retains the playback checkpoint `4c1a7bd`, the intermediate
  AppImage diagnosis checkpoint `67ac24c`, and the AppImage packaging fix
  `a7acadc`.
- The offline AppImage-runtime cache experiment was reverted and is not part of
  the current source tree.
- The app display name and npm project name are branded `Ckourse Linux`; the
  upstream icon artwork is retained, with a Linux badge added to the sidebar
  wordmark. The bundle identifier remains upstream-compatible.

## Release history

- `ckourse-linux-v2.0.0` (tag `1ee8c4a`): first release. AppImage-only
  deliverable; assets renamed with underscores so `sha256sum -c SHA256SUMS`
  survives GitHub's asset-name sanitization.
- `ckourse-linux-v2.0.1`: Notes timestamp badges jump to their lesson at that
  second; Ctrl+N note shortcut; digit (0–9) seek keys; Shift+,/. speed keys
  fixed; optional dim-on-seek setting (off by default); Ocean and Modern
  Minimal theme families; Classic dark muted-text contrast lift; Syne →
  Archivo headings. The dashboard-sidebar known issue remains open.

## Changes from upstream

### Linux `stream://` playback

The application uses a custom GStreamer URI handler for streamed remote videos.
The Linux runtime setup now allows WebKit/GStreamer to use the `stream` URI
scheme and configures the custom plugin search path. The pinned Tauri GStreamer
plugin is patched from the `asset` scheme to `stream` and built by
`scripts/build-native-stream-plugin.sh`.

FFmpeg and FFprobe sidecars are staged for the current Rust target. They are
used by playback and media/subtitle handling. The known-working playback
checkpoint is:

- Commit: `4c1a7bd` — `Fix Linux GStreamer stream playback`
- Tag: `stream-playback-working-2026-10-13`

### Linux AppImage packaging

`scripts/build-appimage.sh` provides the post-processing used for the AppImage:

- Builds the Tauri Linux bundles and records the build log.
- Adds Ckourse's custom GStreamer plugin directory to the generated GStreamer
  AppRun hook.
- Removes the Wayland, XKB, and XCB libraries identified as conflicting with
  the host display stack.
- Repackages the modified AppDir using the cached linuxdeploy AppImage plugin.
- Allows the expected missing-updater-signing-key case only when Tauri reports
  that the bundles were generated.

The build command is `npm run appimage:build`. The native-plugin preparation
step fetches its pinned Git checkout, and AppImage tooling may download its
runtime; a fresh build therefore needs network access unless those dependencies
are already cached. The AppImage packaging fix is `a7acadc`.

### Remote course parsing and media handling

Changes across `src-tauri/src/parser.rs`, the remote-provider modules, and the
Google Drive/remote commands improve remote course discovery and streaming:

- Recognizes videos and subtitle files across remote folder layouts, including
  nested section and subtitle folders.
- Filters sample/trailer videos, identifies section-like folder names, and
  improves lesson sorting and title cleanup for numbered lectures.
- Avoids accepting empty remote folders as courses and supports flat remote
  course layouts.
- Supports remote video metadata and range-based streaming, including bounded
  open-ended range requests used when a media client seeks.
- Extracts embedded subtitle tracks to WebVTT with FFmpeg where applicable.
- Adds/updates remote browsing and Google authorization response handling.

Relevant implementation is in `src-tauri/src/parser.rs`,
`src-tauri/src/remote/`, `src-tauri/src/google.rs`,
`src-tauri/src/stream_cache.rs`, `src-tauri/src/video_protocol.rs`, and
`src-tauri/src/subtitle.rs`.

### Shared progress for duplicate videos

Lesson rows in different courses that have the same exact `video_path` share
video-level state:

- Newly imported lessons inherit the maximum existing completion value,
  positive duration, and resume position for that path.
- Completion toggles and resume-position/duration updates propagate to all
  matching lesson rows.
- Resetting a course clears completion for videos in that course across their
  duplicate entries, while clearing the selected course's last-watched markers.
- Course timestamps are refreshed for courses affected by shared progress.

This identity is exact path equality; files at different paths are not
considered duplicates solely because their contents match.

### Notes shared across duplicate videos

Notes now include the associated `video_path` in the Rust/TypeScript models.
Course note queries can discover notes associated with the same video in another
course, and the course detail UI maps those notes to the active lesson for
display. On course deletion, eligible notes are reassigned to a remaining
course/lesson with the same video path before cascading deletion.

The main implementation is in `src-tauri/src/db.rs`,
`src/pages/CourseDetail.tsx`, and `src/types/course.ts`.

## Known issues and unverified areas

- **1.3 note timestamp thumbnails:** the all-notes IPC response now includes
  `videoPath` (the vendored frontend already expected it). Local-video stills
  are extracted by the bundled FFmpeg through the note-id-based
  `get_note_frame` command, not browser canvas readback. Accurate input seeking
  decodes from the preceding keyframe to the requested timestamp; originals
  are never rewritten. Small JPEGs are cached under the app cache directory,
  keyed by source path/size/modification time and timestamp. Extraction is
  serialized with a 15-second process timeout. Remote videos and notes without
  a timestamp retain the course cover, matching upstream's fallback behavior.
  Local hover playback remains browser-based.

- **Dashboard sidebar button can land on the previous page instead of home
  (deferred to a 2.0.x point update).** Verified against the 2.0.0 AppImage:
  after search-driven navigation, clicking Dashboard restores a remembered
  course page via `sectionMemory` instead of going to `/`, despite the
  `SidebarButton` home short-circuit. Back-button behavior is correct and
  unaffected.
- **Seeking flashes once per seek (mitigated, at the platform floor).** Every
  `currentTime` write is a flushing seek: the GStreamer sink drops its buffers
  and paints nothing until the first frame after the new position decodes.
  Measured on 720p H.264 course content (8 s keyframe interval, VA-API decode),
  re-prime takes ~12 ms per second of distance from the previous keyframe
  (~50–90 ms typical) — it is forward-decoding through the GOP, confirmed by a
  linear seek-timing correlation in a replicated playbin pipeline, identical
  with hardware and software decoders. The seek bar therefore commits once on
  mouseup instead of scrubbing live, so a drag produces one flash instead of a
  strobe. An optional dim-veil pulse (Settings → Playback → "Dim on seek",
  off by default) can still be enabled to make the remaining flash read as
  intentional buffering rather than a glitch; with it off the raw flash is
  infrequent enough to have been accepted in daily use. A freeze-frame cover
  was attempted and abandoned: both `drawImage`
  and `createImageBitmap` silently read back nothing on this pipeline, so there
  is no frame to cover the gap with. Shortening the flash further would require
  shorter GOPs in the content (re-encode) or a sink that holds its last frame
  (WebKit internals) — neither is reachable from the app.
- **DEB and RPM are not functionally tested.** Tauri generated these bundles,
  but they have not been installed and exercised on a clean system. Do not
  treat generation as validation.
- **AppImage is the tested Linux package.** It was built and launched in the
  `ckourse24` Distrobox; streamed playback was reported working. A clean-host
  playback test is still useful for detecting undeclared host dependencies.
- Cross-course synchronization should continue to be tested for duplicate-course
  import, completion toggle, resume position, note visibility, note survival
  after deleting one duplicate course, and progress reset.
- Matching uses `video_path` equality. Remote URL normalization and different
  local paths to identical files are not unified by content identity.
- AppImage packaging depends on external tooling and may fail during Tauri's
  initial linuxdeploy pass; the post-processing script handles the observed
  generated-AppDir workflow. Updater artifacts are not produced without the
  private signing key.
- The updater endpoint points to this fork. Its public key still needs to be
  replaced with the public half of a fork-owned signing key before publishing
  signed updater artifacts; releases are manual downloads until then.
- The bundle identifier remains `com.ckourse.app`; installing this fork
  alongside upstream Ckourse can conflict and is not supported.

## Verification recorded

- `npm run build` passed in `ckourse24`.
- `cargo test` passed: 36 Rust tests.
- `npm run appimage:build` produced a launchable AppImage in `ckourse24`.
- The AppImage output is generated under
  `src-tauri/target/release/bundle/appimage/` and is not committed to Git.
- The dev app was launched with `npm run tauri dev`; this requires the pinned
  GStreamer plugin checkout used by the `pretauri` hook.

## Suggested follow-up

1. The seek flash is characterized (see above); no further action unless
   re-encoding content with short GOPs or patching WebKit is on the table.
2. Install and test the DEB and RPM packages in clean environments, or clearly
   document that only the AppImage is a supported/tested deliverable.
3. Run the cross-course progress/notes scenarios above against a disposable
   database.
4. Test the final AppImage on a clean Linux host and verify streamed playback
   without undeclared build-container dependencies.
5. If AppImage is the only required deliverable, consider an AppImage-only
   build mode; it was measured substantially faster, but the current build
   script still requests all Tauri bundle formats.
6. Landing page (post-2.0): update the README to state this is a Linux-only
   fork (Windows/Mac users go to the original redaantar/ckourse), with a
   feature/fix list of everything implemented over the original app. State
   up front that Google Drive and remote-server sources do not work on
   Linux yet — local folders only.
7. Consider adding screenshots to the README (dashboard, course view,
   search) when the landing page is reworked. Inspo: Deskemy's README
   (NFRohan) — one hero library screenshot up top, a collapsible "More
   screenshots" grid (course view, player, fullscreen, shortcuts, search),
   then a grouped Features list (Library & import, …).

## 2026-11-29 — Upstream 1.3 preview checkpoint

This dated update supersedes conflicting status in the historical sections
above, including the branch name, sidebar issue, seek-veil default, and bundle
selection. Earlier entries are retained as a record, not rewritten.

### Current baseline and delivery constraints

- Working branch: `port/upstream-1.3.0`. The released stable version is 2.1.0
  (`aa95571`, tag `v2.1.0`); the redesign remains a separate local preview.
- The upstream-1.3 frontend lives in `src/next/` and is the default. The
  previous design remains in `src/` as a fallback. `src/main.tsx` selects the
  design before mounting to avoid CSS collisions:
  `localStorage["ckourse.design"]` accepts `current` or `v13`, with
  `VITE_DESIGN` taking precedence.
- No push, merge, or release of this preview work without user approval.
  Signed automatic updates remain unconfigured; delivery is manual.
- Preserve the functionality from `9662e1c` (native timestamp thumbnails).
  Its eight files were verified unchanged through `d4facf2`. This documentation
  append is now an intentional exception for `DEVELOPMENT_NOTES.md`; the seven
  implementation files must remain intact unless a subsequent change is
  explicitly scoped and verified.

### Redesign work already present

- Ported upstream backend attachment/resource fixes and retained fork settings,
  keyboard shortcuts/modifier guards, exact lesson search navigation, folder
  rescanning, playback-start last-watched updates, and search-close blur.
- Restored Folders in search and fixed visible keyboard indices that had been
  consumed by hidden backend section entries (`caf8e37`).
- Added app-wide accent selection, fork penguin branding with a neutral
  **Ckourse Linux** wordmark, and neutral sidebar-style search selection.
  Removed the visible Command-K hint.
- Existing checkpoints include seek safeguards (`24e3677`), real recent-video
  history (`c2289ba`), migration index ordering (`2320e84`), and native note
  timestamp extraction/cache (`9662e1c`). These are retained, not replaced by
  the later UX fixes.

### Completed follow-up fixes

- `a21d962` — shared notes, switching, settings, and curriculum:
  - Match shared-video notes by `videoPath`, retain original note IDs for
    thumbnail extraction, and map navigation to the active lesson.
  - Order position/history writes, guard overlapping lesson switches, report
    failures, and reject stale subtitle responses.
  - Recover settings after load failure and roll back failed saves with
    ordered persistence.
  - Reveal the active lesson within the curriculum pane without scrolling the
    whole page; reopen its section on navigation.
  - Added `npm run test:ux` (`scripts/test-v13-ux.mjs`).
- `608a765` — seek veil defaults **on** in both designs when no preference is
  saved; an explicitly saved off preference remains respected.
- `e83cfde` — sidebar tabs navigate to their main paths instead of restoring
  `sectionMemory` course URLs. A course belonging to Home/Notes/etc. no longer
  causes that tab's click to be ignored. Clicking an already-open main page
  preserves its filters.
- `d4facf2` — root `build-appimage.sh` now invokes
  `tauri build --bundles appimage`. AppImage is the requested deliverable;
  DEB/RPM are not built by this command. The preceding all-bundle build was
  stopped and restarted with this selection.
- Recent UX fixes did not modify the seeking/player implementation or native
  thumbnail implementation.

### Verification and installed preview

- Latest UX regression run: **25 passing tests**. These exercise mocked
  hooks/handlers, not actual WebKit DOM or GStreamer integration.
- TypeScript (`npx tsc --noEmit`), shell syntax (`bash -n build-appimage.sh`),
  and `git diff --check` passed for the relevant changes.
- Rust verification after the UX fixes: **45 passed, 1 ignored**. The ignored
  `extracts_the_requested_frame_and_reuses_cache` test was then explicitly run
  with FFmpeg and passed.
- AppImage-only build completed in `ckourse24`; Tauri reported **1 bundle**.
  Missing updater private-key signing is expected and no signed updater
  artifact was generated.
- Preview repacking changes only desktop metadata to `ckourse-preview`; it
  does not change the application/database identifier (`com.ckourse.app`).
  Stable and preview therefore share normal application data and settings.
- After repacking, an isolated-XDG 12-second boot smoke-test returned 124
  (the application stayed running until timeout). This does not establish
  playback correctness or full UI correctness. The recurring bundled-plugin
  startup warning was present; by itself it does not prove playback failure.
- Updated preview copies:
  - `~/AppImages/ckoursepreview.appimage` (existing Gear Lever integration).
  - `~/Documents/ckourse_linux-2.1.0-design-preview.appimage`.
  - SHA256 for both:
    `186a9901d80b604369f3042ab490ef5a6b2d2e28481beac52c0b3f5be4650fe1`.
- Stable `~/AppImages/ckourse_linux.appimage` was not replaced. Preview updates
  use temporary sibling files and atomic rename to avoid "Text file busy".

### Open investigation: blank course page after Home → Play

User reports about **3 seconds** of blank main content after clicking Play on
Home, particularly after app startup. The sidebar remains visible. The supplied
screenshot shows a whole-page loading/paint delay, not merely a video spinner.
No performance fix or diagnostic instrumentation has been implemented yet.

Evidence collected:

- Read-only queries against the existing database found 8 courses, 213 sections,
  and 1,425 lessons; the largest course has 383 lessons across 71 sections.
- A single pass of course-detail-equivalent section/lesson/resource reads took
  roughly **0.01–1.02 ms per course**. This excludes Tauri IPC, lock contention,
  full application scheduling, and frontend rendering; it is not an end-to-end
  measurement and does not rule out those delays.
- `CourseDetail.tsx` shows blank content while its initial course/detail
  requests are pending. Its main content also has a 600 ms entrance transition
  with an 80 ms delay.
- `SectionAccordion.tsx` mounts lesson rows even for collapsed sections and
  specifies per-row stagger delays of `index * 30 ms`. The largest observed
  section has 40 lessons (1.17 seconds of specified delay before its last row's
  transition). This is a rendering/visual-delay candidate, not a measured cause
  of the reported blank screen.
- `video_protocol.rs` reads an entire local file before responding to a request
  without a Range header; open-ended ranges can also request large buffers.
  Whether this path is involved in the reported delay is unconfirmed.

Planned next steps, not completed:

1. Measure click → course IPC completion → first visible page → video metadata/
   readiness in the actual WebKit application, including cold versus repeat
   course opens. Check main-thread work and backend lock wait rather than
   attributing the delay to SQL or media without measurements.
2. If rendering dominates, avoid mounting collapsed lesson rows and reduce
   unnecessary entrance delays, preserving active-lesson reveal and controls.
3. Consider immediate loading feedback instead of an empty pane. A placeholder
   improves feedback but is not itself a performance fix.
4. Investigate video request size/latency only if timings implicate playback.
   Do not change stream handling or seeking speculatively.
5. Validate any fix against the sidebar, settings, shared-note, switching, and
   thumbnail regressions; build only AppImage when another preview is requested.

### Other deferred work and documentation practice

- Search reliability work remains deferred: stale response replacement,
  Tab-focus versus highlighted-Enter mismatch, and the first type-to-search
  character not issuing a query.
- Full manual UI/playback verification and a clean-host AppImage check remain
  useful; mocked tests and boot smoke-tests are not substitutes.
- Keep this document updated as work proceeds: record implemented changes and
  commit references, actual verification and its limits, user-approved plans,
  and unresolved findings. Clearly distinguish proposed work from completed
  work and hypotheses from measured causes.

### Old versus new design: source comparison (2026-11-29)

Compared corresponding settings, dashboard, notes, progress, import, course
detail, player, and store code. This is a source-level comparison, not an
exhaustive manual parity certification. No feature port is authorized by this
inventory alone.

Confirmed old-design options/presentations absent from the new design:

- Theme families (`src/hooks/useTheme.ts`): Legacy, GNOME, Classic, Ocean, and
  Modern. New appearance settings offer light/dark/system and an accent picker,
  not the old full-palette families.
- Notes sorting (`src/pages/Notes.tsx`): explicit updated/created/course sort
  fields and ascending/descending direction. New Notes groups by recent update
  or course, without creation-date or reverse-order controls.
- Dashboard statistics (`src/components/dashboard/DashboardStats.tsx`): watch
  time, completed-courses fraction, seven-day activity strip, and detailed
  numeric level/progress card are not reproduced in the new Home stats row.
  New Home shows course count, lessons done, streak, and level name; learning
  time, course completion, weekly activity, and level details remain available
  on the new Progress page rather than being lost from the app entirely.
- Progress chart presentations: old category course-count donut and separate
  per-course completion bar chart are replaced by topic progress bars and a
  course progress list. These are presentation changes, not loss of underlying
  progress data.
- Course-loading feedback: old course detail renders a spinner while loading;
  new course detail renders an empty `aria-busy` container. This is relevant to
  the reported blank page but does not establish the cause of its duration.

Source comparison also confirms equivalents for the shared playback settings,
player keyboard handlers, note editing/deletion/search/course filtering,
course import reordering/renaming, folder rescans, and resume-target access.
These should not be described as missing merely because their UI was redesigned.
Any later parity work must be scoped separately and tested; retain the native
thumbnail implementation.

### Course-entry rendering optimization (2026-11-29)

Implemented a scoped frontend response to the reported approximately three-second
blank course page:

- `SectionAccordion.tsx` defers lesson-row creation for sections that have never
  opened. The active section is rendered immediately. Once a section opens, its
  rows stay mounted so collapse/reopen animations and interaction state retain
  continuity. Navigation into a previously unopened section also mounts its rows.
- `CourseDetail.tsx` no longer initially hides the main content and curriculum
  with opacity zero while waiting for a requestAnimationFrame/state update and
  delayed entrance fades. Curriculum width transitions remain.
- No backend, video player, seeking, settings, or thumbnail implementation changes.
  This is not a speculative change to the local video protocol.

Measurement:

- Added `scripts/benchmark-v13-course-load.py`, an optional Python GI/WebKitGTK
  harness. Run after `npm run build` inside `ckourse24`; it also accepts an
  alternative built `dist` directory. Uses an ephemeral WebKit context,
  synthetic 383-lesson/71-section data, immediate mocked Tauri IPC, and an
  intentionally nonexistent video. No real library data or playback is used.
- Compared the committed baseline (`2e40ea3`, built in an isolated directory)
  with the modified frontend, three fresh-WebKit runs each:
  - Baseline: 5,631 DOM elements; click to double-requestAnimationFrame paint
    opportunity **188–200 ms**, with main content computed opacity **0**.
  - Updated: about 1,486 DOM elements; **118–128 ms**, with main content
    computed opacity **1**.
- An earlier exploratory baseline run was slower (about 856 ms to the same
  paint opportunity); repeated runs above are the controlled comparison,
  not a claim of a stable 856 ms baseline.
- A double-requestAnimationFrame callback is a paint opportunity, not a measured
  compositor presentation timestamp. These timings exclude real IPC/lock waits,
  media I/O, decoder startup, and video readiness. They establish reduced initial
  rendering work and removal of the visibility gate, **not** that the user's
  full three-second delay is resolved.
- `npm run build` and **27 mocked UX regression tests** passed, including new
  unopened-section/retained-row/navigation checks and existing curriculum reveal,
  switching, sidebar, notes, and settings checks.

Next: build an AppImage-only preview, isolated boot-smoke-test it, then verify
Home → Play after a real app restart. If a significant blank interval persists,
measure actual Tauri request completion versus first visible content before
making further changes. Actual playback readiness remains a separate check.

User-directed verification change: stop AppImage packaging and test the native
dev app first. The in-flight AppImage build was terminated during bundling
(exit 143); installed previews were not replaced. Started
`VITE_DESIGN=v13 npm run tauri -- dev` in `ckourse24` for manual Home → Play
testing with the existing library/settings. Native dev compilation and launch
succeeded; the user's timing observations are pending. Do not restart AppImage packaging before
the dev test and user approval.

Dev-test result: the user reports the Home → Play blank interval is **"much
shorter"** and has approved building the AppImage. This is qualitative manual
confirmation, not a measured end-to-end duration. Proceed with AppImage-only
packaging, isolated boot smoke-test, and replacement of the two preview copies;
leave stable installation unchanged.

AppImage result: AppImage-only build completed with **1 bundle** (DEB/RPM
skipped). Missing updater signing is expected. Preview repack used only the
`ckourse-preview` desktop name; application/database identity is unchanged.
An isolated-XDG 12-second boot smoke-test returned **124** (stayed running);
this is a boot check, not playback or full UI verification. The bundled-plugin
startup warning was present, as in prior builds. Installed atomically:
- `~/AppImages/ckoursepreview.appimage`
- `~/Documents/ckourse_linux-2.1.0-design-preview.appimage`
- SHA256 for both:
  `8c7c0855f82e4702e40bc0bf872d5119bcea703602ce93452b84ae5085df1194`
Stable `~/AppImages/ckourse_linux.appimage` was not replaced. Restart
ckourse-preview to load the update. Nothing pushed or released.

### Root cause of the remaining AppImage-only delay (2026-11-29)

After the rendering fix, the dev app was fast but the installed AppImage still
showed the approximately three-second blank on Home → Play. The difference is
the GStreamer plugin registry, not course IPC or React rendering:

- The AppImage runtime mounts the app at a new `/tmp/.mount_*` path on every
  launch. Two consecutive mounts observed:
  `/tmp/.mount_ckourshjCKpN` and `/tmp/.mount_ckoursDaOEGO`.
- The generated GStreamer hook points `GST_PLUGIN_SYSTEM_PATH_1_0` and
  `GST_PLUGIN_PATH_1_0` at that mount and sets
  `GST_REGISTRY_REUSE_PLUGIN_SCANNER=no`.
- GStreamer's registry cache stores absolute plugin paths. A changed mount path
  invalidates all 271 bundled plugins, so the first media element triggers a
  full rescan with one scanner process per plugin. The course page's `<video>`
  is committed with its `src` during the same commit that first paints the
  course, so that work delays first paint. Dev uses stable paths, keeps a valid
  registry, and does not pay this cost.
- Confirmed the installed preview embeds the fixed frontend bundle
  (`app-GceQyruw.js`) and that the stored production design choice is `v13`, so
  neither a stale bundle nor the legacy design explains the report.
- Read-only timing of the real largest course (383 lessons, 71 sections):
  SQL plus response construction about 2.8 ms; JSON about 130 KB. The blank is
  therefore not the database or response size.

Measured with the AppImage's own 271-plugin set and a cold/warm registry:

- changed plugin path, cold registry, scanner reuse disabled: **~1.20 s**
- changed plugin path, cold registry, scanner reuse enabled: **~0.35–0.38 s**
- same path, warm registry: **~0.01 s**
- stable symlink, different underlying mount, warm registry: **~0.01 s**

These are local registry/plugin-scan timings. They exclude squashfs reads and
WebKit media-process startup, so they are not a claim about the exact observed
wall-clock delay. They do establish the only production-only cost found at
course entry.

Fix in `build-appimage.sh`:

- Append a guarded block to the generated GStreamer hook that exposes the
  bundled plugin directories through stable symlinks under
  `${XDG_CACHE_HOME:-$HOME/.cache}/ckourse/gstreamer`, and point
  `GST_PLUGIN_SYSTEM_PATH_1_0` / `GST_PLUGIN_PATH_1_0` at them. The registry
  then stays valid across random mount paths.
- Set `GST_REGISTRY="$GST_STABLE_DIR/registry.bin"` so this cache is isolated
  from the system registry, other GStreamer apps, and the older stable
  AppImage, none of which can invalidate it.
- Set `GST_REGISTRY_REUSE_PLUGIN_SCANNER=yes` so any remaining rebuild reuses a
  single scanner process.
- If the symlinks cannot be created, the original mount paths remain in effect:
  the app still runs, but the delay returns.
- The first launch after updating still rebuilds the registry once because the
  cached plugin paths change. Subsequent launches should reuse it.

Verification so far: the patched hook was sourced against two different AppDir
copies. A cold registry took 0.38 s; the second copy, at a different mount path
but the same stable symlinks, took 0.01 s. AppImage packaging and real
Home → Play timing remain pending.

### Preview packaging and video alignment (2026-11-29)

The GStreamer registry fix was packaged. An intermediate preview with SHA256
`0db8acd060ee248c1c2b2a0d890b124b100b4c25f0de65896d98a2f282a6e1d9` was
installed to both preview paths; the stable installation was untouched. The
user still needs to relaunch the preview and confirm the Home → Play delay.
The first launch after the registry change rebuilds the cache once.

Two smoke-test pitfalls were identified while packaging:

- `--appimage-extract-and-run` fails in this environment with
  "Exec format error" even for the unmodified build. The installer now launches
  the AppImage via FUSE with isolated XDG directories under `~/.cache`.
- Stale `/tmp/appimage_extracted_*` caches can make extraction produce
  zero-byte files, and the built AppImage has an empty embedded desktop target
  that `appimagetool` refuses to repack. The installer writes a valid preview
  desktop entry and clears stale caches before staging.

Video alignment: the sampled lesson files are all 1280x720, and the normal
player sizes the `<video>` to `aspect-video w-full`, so a non-16:9 source
cannot explain the report. The likely cause is fullscreen: the player container
fills the viewport while the video kept its 16:9 height and sat at the top,
leaving black space below. The player now centers the video with
`object-contain` while fullscreen and keeps the original 16:9 block inline.
This is a layout hypothesis until the user checks the fullscreen preview.

Ctrl+Q: added a shared `isQuitShortcut` helper, wired it to both 1.3 and legacy
shells with `getCurrentWindow().close()`, listed it in both shortcut dialogs,
and added a unit test. `npm run test:ux` passes 28 tests and `npm run build`
passes. Not yet verified in the packaged app.

Final preview (2026-11-29): the committed tree, including the legacy-tree video
centering, was rebuilt AppImage-only. The repack was smoke-tested via FUSE with
isolated XDG directories (exit 124 = stayed running) and installed atomically to
both preview paths. SHA256 for both copies:
`3f12f7e2417d8da8aca35bcbd3dd9b7b6b1f7a85389f9be47849c62bc1194671`.
The binary embeds `app-BfzWejRj.js`, the final frontend bundle. The GStreamer
hook in the packaged AppDir contains the stable-registry block. Stable
`~/AppImages/ckourse_linux.appimage` was not touched. Nothing pushed or
released. User verification of Home → Play timing, fullscreen video centering,
and Ctrl+Q in the packaged app is still pending.

### Paused fullscreen thumbnail (2026-11-29)

User verification of the final preview: the video is now centered and plays
correctly, but entering or leaving fullscreen while paused leaves the video
black until Play is pressed. This is consistent with WebKit dropping the
composited frame when a paused video is resized; playback resumes decoding and
the image returns.

Fix in both design trees: on `fullscreenchange`, after a short delay for the
resize to settle, a paused video with decoded data gets a one-frame `currentTime`
nudge. A shared `pausedFrameRefreshTarget()` helper picks the nearest safe
target (backwards near the end), and a `silentSeekRef` keeps the refresh out of
the normal seek UI (no dim veil or buffering spinner, with a timeout safety net
if `seeked` never arrives). This is a WebKit behavior hypothesis; packaged-app
verification is pending. Added a unit test for the helper; 29 UX tests pass and
the frontend build passes.

Preview with the paused-fullscreen fix was rebuilt AppImage-only, smoke-tested
via FUSE (exit 124) and installed atomically to both preview paths. SHA256 for
both copies: `2d4424a799444479fafe0079d7976c5c6f9cd362c0e5c8a7b7e5ae6f5c3ce956`.
The embedded frontend bundle is `app-CVs_Ufmu.js`. Stable
`~/AppImages/ckourse_linux.appimage` was not touched. Nothing pushed, merged or
released. User verification of paused fullscreen transitions is still pending.

Root-cause experiment (2026-11-29): to determine whether our fullscreen styling
introduced the paused black frame, the frame-nudge workaround was removed and
the `<video>` element keeps its original `aspect-video w-full` class in both
modes. Centering is done only by the fullscreen container's flex layout, so no
video-element class change happens on the transition. Built and installed as a
separate experimental preview at
`~/AppImages/ckourse-preview-nonudge.appimage` (SHA256
`778eae056946845211995a7fec7703531dfd023f90a13b6bb11788ffec8daaf8`) with a
separate launcher. The main preview with the nudge remains installed. Smoke
test returned 124. User comparison pending; 28 UX tests and the build pass.

Experiment result (2026-11-29): the user reports the paused black frame still
occurs with the no-nudge build, confirming it is WebKit behavior on any paused
video resize rather than a regression from our fullscreen styling. The user
also reports the Home → Play delay is improved, confirming the GStreamer
stable-registry fix. The frame refresh was restored, but the cleaner centering
was kept: only the container becomes flex-centered in fullscreen; the `<video>`
keeps `aspect-video w-full` in both modes. 29 UX tests and the build pass.

Final preview after the experiment (2026-11-29): rebuilt AppImage-only from
commit 2f61b42, smoke-tested via FUSE (exit 124) and installed atomically to
both preview paths. SHA256 for both copies:
`1ddd4f17538284046cd62221cc8e3cd17593d98f7f318a8c18192971decc76ac`.
Embedded frontend bundle `app-Jt7hgRYo.js` confirmed. Stable
`~/AppImages/ckourse_linux.appimage` was not touched. The separate no-nudge
experimental preview and launcher were removed after the test. Nothing pushed,
merged or released. Final paused-fullscreen check by the user is pending.

Blink-free refresh (2026-11-29): the user reports the one-frame seek flashes
black (WebKit cuts to black on every `currentTime` write), which is not
acceptable. Replaced it with a decode-only refresh: after a fullscreen change
while paused, briefly call `play()` and pause again on the `playing` event (with
a 1 s safety timeout). No seek is performed, so there is no black cut. A
`refreshingFrameRef` suppresses the transient play/pause and timeupdate handlers
so the controls and saved position do not change. The paused helper/test for the
seek target were removed. 28 UX tests and the build pass. Packaged verification
is pending.

Final blink-free preview (2026-11-29): rebuilt AppImage-only from commit
0903525, smoke-tested via FUSE (exit 124) and installed atomically to both
preview paths. SHA256 for both copies:
`87e11157783c23d55e19d7e85192e987b63dfec0b8d6fcc94642c56a0cc73a2d`.
Embedded frontend bundle `app-BKodKOOl.js` confirmed. Stable
`~/AppImages/ckourse_linux.appimage` was not touched. Nothing pushed, merged or
released. User verification that the paused fullscreen transition no longer
blinks is pending.

Video work reverted (2026-11-29): the user reports that every frame-refresh
variant still blinks and asked to undo the top-alignment work. Both design
trees' `VideoPlayer.tsx` files were restored to their `b14db81` state, removing
the fullscreen centering and all paused-frame refresh logic. The video now uses
its original inline 16:9 block and top-aligned fullscreen behavior. The
GStreamer delay fix and Ctrl+Q shortcut remain; 28 UX tests and the build pass.

Reverted preview (2026-11-29): built AppImage-only from commit 23d1535,
smoke-tested via FUSE (exit 124) and installed atomically to both preview paths.
SHA256 for both copies:
`2591c33d17d29c949404b426471ddac2f1be0fa96db8f8ccf66c8e64c253b9d0`.
Embedded frontend bundle `app-CirIYaD2.js` confirmed, matching the reverted
frontend with the delay fix and Ctrl+Q intact. Stable
`~/AppImages/ckourse_linux.appimage` was not touched. Nothing pushed, merged or
released.

Ctrl+Q fix (2026-11-29): the shortcut handler was present but the Tauri window
`close()` command was denied because `core:default` → `core:window:default`
does not include `allow-close`. Added `core:window:allow-close` to
`src-tauri/capabilities/default.json`, made both shells log close rejections
instead of ignoring them, and added a capability regression test. 29 UX tests
and the build pass. Packaged verification pending.

Ctrl+Q preview (2026-11-29): rebuilt AppImage-only from commit 364e58f,
smoke-tested via FUSE (exit 124) and installed atomically to both preview paths.
SHA256 for both copies:
`d7617f21f302f51744afd8cfacb5e183eae5a1a226b97fc44ed30de9dd9279fb`.
The generated capability contains `core:window:allow-close`; embedded frontend
bundle `app-901m09wu.js` confirmed. Stable `~/AppImages/ckourse_linux.appimage`
was not touched. Nothing pushed, merged or released. User verification of Ctrl+Q
in the packaged app is pending.

User confirmation (2026-11-29): the Home → Play delay is "more-or-less gone" in
the final preview. The GStreamer stable-registry fix is now verified end to end.
Ctrl+Q verification after the close-permission fix is still unconfirmed.

User confirmation (2026-11-29): Ctrl+Q works in the packaged preview after the
`core:window:allow-close` fix. All reported issues are now either resolved or
explicitly reverted per user preference; no further changes pending.

Legacy design deprecated (2026-11-29)

The earlier `src/` frontend has been removed; `src/next/` is now the only UI.
This completes the checklist reviewed with the user. No legacy-only features
were ported, per user decision.

- `index.html` now loads `src/next/bootstrap.tsx` directly. The design switch in
  `src/main.tsx` and both design toggles were removed; earlier notes that mention
  `ckourse.design` / `VITE_DESIGN` are historical only.
- The pre-paint theme script now mirrors `src/next/lib/theme.ts` (`light`,
  `dark`, `system`; unset means dark), replacing the legacy JSON/family format.
- `isQuitShortcut` moved to `src/next/lib/shortcuts.ts`; both the shell import
  and the UX test were updated.
- `components.json`, README's project structure, CONTRIBUTING's conventions and
  the benchmark script were repointed to the v13 tree. The benchmark no longer
  injects the design preference.
- Settings label changed from "Follows your Mac" to "Follows your Device"
  ("with your device's schedule" in the description).
- No database migration, Tauri config change or build-script change was needed.
- 29 UX tests and `npm run build` pass; the build now emits one CSS chunk and one
  main JS chunk instead of two design bundles. Packaged-app verification is
  pending.

Deprecated-design preview (2026-11-29): built AppImage-only from commit 66a6851,
smoke-tested via FUSE (exit 124) and installed atomically to both preview paths.
SHA256 for both copies:
`b4efbf3420f0eb6160be283d16c1d4ea1d3a8bf28779c84500f29e673d47775b`.
The bundle contains only `index-CzlTTsaO.js` / `index-DTb_8no5.css` (one design),
down from two design bundles before deprecation. Stable
`~/AppImages/ckourse_linux.appimage` was not touched. Nothing pushed, merged or
released. User verification of the packaged app is pending.

Promoted to main release (2026-11-29)

The user declared the current build the main release and asked to stop using the
preview identity. The deprecation build was repacked with a valid
`Ckourse Linux` desktop entry, smoke-tested via FUSE (exit 124), and installed
atomically to `~/AppImages/ckourse_linux.appimage` (SHA256
`44cd94f270ecb6249f77f2b0000ab4792ea55f60d1ba2fb4120116ad2198d367`).
The existing `~/.local/share/applications/ckourse_linux.desktop` already points
at that path, so no launcher change was needed. The embedded bundle is
`index-CzlTTsaO.js` and the embedded desktop Name is `Ckourse Linux`.
The preview copies and launcher were left in place. The user clarified that the
preview remains the test channel: future changes are installed there first and
only promoted to `~/AppImages/ckourse_linux.appimage` after approval. Nothing
pushed, merged or released.

Release v2.2.0 (2026-11-29)

All work on `port/upstream-1.3.0` is being promoted to `main` and released as
v2.2.0 at the user's request. Highlights: upstream 1.3 is the only frontend,
legacy design removed, course-entry delay fixed via a stable GStreamer registry,
Ctrl+Q works, settings label reads "Follows your Device", protected native
thumbnail files from 9662e1c remain byte-identical.

MKV hover previews (2026-11-30): the user asked to enable note hover previews
for Matroska videos. `frameSrc()` in `MomentFrame.tsx` no longer excludes
`.mkv`; `.ts`, `.avi`, `.wmv`, `.flv` and remote Drive/server sources remain
excluded. The AppImage bundles `libgstmatroska.so`, so WebKit should decode MKV.
The user explicitly lifted the byte-identical protection for this one file; the
other six files from 9662e1c remain byte-identical. The native frame extraction
path was not changed.

Workflow change (2026-11-30): the user asked that future changes be tested in
the dev app first and that AppImage builds only happen after explicit approval.
No more automatic AppImage builds for verification. The preview remains for
user testing, but builds require a green light.

The preview installer's protected-file check was updated: `MomentFrame.tsx` is
no longer checked because the user approved lifting that file's byte-identical
constraint for MKV hover previews. The other six files from 9662e1c remain
protected.

Release v2.3.0 published (2026-11-30)

Version bumped to 2.3.0, tagged and pushed to `origin/main`. AppImage built and
installed to `~/AppImages/ckourse_linux.appimage` (SHA256
`391044bb4c70385e532d99c9d401ce7ef70955f4b353a85c04d6a6a302f8004c`), and the
same asset published at
https://github.com/l0udsil3nc3/ckourse-linux/releases/tag/v2.3.0.
The earlier `v2.2.0` tag remains on the pre-MKV commit with no release attached;
v2.3.0 is the published release.

Preview hidden from Gear Lever (2026-11-30): at the user's request the preview
desktop entry was removed and the preview AppImages were moved from `~/AppImages`
and `~/Documents` to `~/.cache/ckourse/preview/`. They are retained for testing
but no longer appear in Gear Lever. The preview installer was updated to use
that hidden location; future previews will not create a launcher.
