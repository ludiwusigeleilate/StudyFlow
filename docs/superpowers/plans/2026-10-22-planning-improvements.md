# StudyFlow planning improvements

> **For agentic workers:** Use subagent-driven-development to implement the tasks, with test-first regression checks and review.

**Goal:** Make local and AI plans respect the same availability, require explicit confirmation of AI creation, and offer reversible, capacity-aware overdue recovery.

**Architecture:** Extract the existing AI day-capacity rules into one pure shared module. Keep Vue previews separate from persisted state; recompute against current state immediately before applying. Reuse existing task records, save queue, checkpoints, and sync contracts without a database migration.

**Tech Stack:** Vue 3, Electron/Capacitor, JavaScript modules, Node assertions, Playwright.

## Task 1 — Shared availability

- [x] Add behavioral tests for weekly study windows, busy periods, today's elapsed time, daily budget, historical sessions without double counting, and preservation of fixed/started tasks.
- [x] Extract shared day-capacity/free-window/slot helpers from `src/lib/ai-planner.mjs` into `src/lib/schedule-capacity.mjs`.
- [x] Update `suggestSchedule` in `src/lib/planner.mjs` to accept state and deterministic `now` options while preserving legacy array calls used by tests. Use saved timetable, budget and future-only slots for state calls.
- [x] Update `suggestAdaptivePlan` in `src/lib/learning.mjs` to validate actual time slots and keep fixed, completed, active or partially studied tasks unchanged. Keep existing date-only assignment format while reserving a real slot for every proposed move.
- [x] Reuse shared capacity rules in AI planning, including dynamic replan and weekly recommendations. Default buffer is zero; optional buffer percentage reserves part of the daily budget. Existing ten-minute task spacing stays in place.
- [x] Run planner, learning, AI planner and growth regression scripts.

## Task 2 — AI preview

- [x] Update `tests/ai-planner-ui.cjs` to assert generation writes nothing, exclusion/editing changes the preview, confirmation writes selected tasks, cancellation writes nothing, and fresh sync/time changes cannot apply a stale preview.
- [x] In `src/components/AIPlanner.vue`, capture the validated model answer/input as an editable local draft with title/description/minutes/selection. Render a responsive preview with dated slots and daily totals. Recompute after edits using `scheduleAIPlan`.
- [x] Submit the selected draft through the existing App apply event only on explicit confirmation. Pass expected fields and revalidate immediately before/after checkpoint creation; reject changed slots instead of silently replacing the preview.
- [x] Invalidate pending requests/previews on account or planning-input changes. Preserve cancellation, duplicate prevention, safe undo and restart behavior.
- [x] Update growth UI regression to confirm the preview before expecting persisted tasks.

## Task 3 — Overdue recovery and integration

- [x] Add pure recovery proposal/application regression tests including changed task baselines, active/partial/fixed/completed protection, shrinking never losing the remaining work, defer behavior, buffer capacity, and undo preserving newer edits.
- [x] Add `src/lib/overdue-recovery.mjs`: selected overdue flexible tasks can be deferred to a chosen date, moved to a capacity-aware real future slot, or split into a smaller session plus remaining task. All changes are previewed and atomic; preserve all original study content/links.
- [x] Add a compact `OverdueRecovery.vue` section to the existing plan tools with mode, selected tasks, target date/session minutes and daily buffer. Show exact changes and skipped reasons before confirmation.
- [x] Wire existing local schedule calls in `StudyPlan.vue`/`App.vue` to the shared state-aware API. On applying recovery, flush saves, checkpoint, recompute, commit once, then allow safe undo during the current runtime.
- [x] Make all previews respect optional daily buffer; persist its setting through existing settings JSON. Reject stale preview applications and keep drafts on validation failure.
- [x] Run `npm run verify`, targeted desktop/mobile light/dark AI/recovery UI regressions, and existing growth/general UI suites. Inspect captured screenshots for narrow layouts.

## Acceptance and delivery

- [x] Neither timetable conflicts nor past slots can be proposed through any planning entry point.
- [x] Generating, editing or cancelling previews never changes saved tasks.
- [x] Recovery retains unfinished work and does not overwrite records changed during preview/checkpoint.
- [x] No production cloud changes, publishing or remote push is required by this request.
- [x] Record actual verification results in the final response and leave the reviewed changes on the local branch.


## Verification completed — 2026-10-23

- `npm run verify`: all 32 test scripts, PostgreSQL square regression and production build passed on Node 24.
- Browser regressions passed using installed Edge: `tests/ai-planner-ui.cjs`, `tests/overdue-ui.cjs`, `tests/growth-ui.cjs`, `tests/ui.cjs`, `tests/study-document-ui.cjs`, and `tests/mobile-ui.cjs`.
- Added red/green regressions for retained flexible-task load, calibrated duration versus saved duration, completed checklist protection, historical session load, old-client buffer omission, and explicit buffer disabling on desktop/mobile.
- AI UI verifies checkpoint-time sync rejects stale insertion and editing/exclusion persists only the confirmed content. Recovery UI verifies splitting retains all minutes, stale rejection, failed checkpoints, safe undo and restart persistence.
- Inspected desktop dark AI preview and 360px mobile recovery screenshots; no horizontal clipping found.
- Read-only code review completed; identified capacity, split horizon, draft retention and historical ID issues were fixed and covered by regressions.
- Delivery stays on local branch `codex/planning-improvements-20261022`. No push, release, live model call, production CloudBase change, or native mobile package validation was performed.
