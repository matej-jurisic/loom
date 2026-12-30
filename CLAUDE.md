# CLAUDE.md

Working guide for the Loom repository.
- **`README.md`** — setup, Docker deployment, env vars, config keys. Update it when a config key or deploy step changes.
- **`spec.md`** — product spec: what the app does, domain rules, data model fields.
- **`design.md`** — visual/UX spec.

## Doc sync rule

**After every feature or meaningful change, update the docs before closing the task.**

- `CLAUDE.md` — update the file map or conventions if the codebase structure changed.
- `spec.md` — update if product behaviour, domain rules, or the data model changed.
- `design.md` — update if the UI or visual language changed.

There is no build-history doc: `spec.md` describes the app as it is now, in the present tense, with no
record of what it used to do or what is planned. Git history is the changelog.

Keep `spec.md` and `design.md` lean too: a rule in a sentence or two, no endpoint params, DTO field
names, absent-vs-null semantics or "so that" reasoning. Prefer editing an existing sentence to adding a bullet.

Keep `CLAUDE.md` small: it is a navigation and convention guide, not a product spec. Say where things live
and what traps exist; behaviour belongs in `spec.md`, visual rules in `design.md`. Don't put Tailwind
classes, endpoint walkthroughs or step-by-step feature behaviour here.

## What this is

A brain space for goals, deadlines and motivation, built around **Goals**, **Activities** and
**Occurrences**. Single-user initially; schema and auth are multi-user-ready from day one.

**The app does not ask the user to log their life.** No suggestion engine, no scheduling model, no
stat with a 24-hour denominator - so sleep, work and commuting need never be entered, and nothing
computes a wrong answer when they are missing. Before adding anything, apply the test in `spec.md`:
*does this still produce a correct answer if the user logs only what they care about?* Free-slot
placement, availability inference, and "unaccounted time" all fail it. The calendar is a
visualization and a fast way to add things, not a planner.

**No occurrence is created without a user action.** Do not add recurring occurrences, repeat rules,
series or anything that fills the calendar ahead of time: every occurrence exists because the user put
it there. The one form of repetition is the activity's repeat gap (`RepeatEvery` + `RepeatUnit`), which only
produces a pending copy when the user completes, skips or deletes an occurrence and says yes (see "Do again" in `spec.md`).
Nothing is generated when the user does nothing, so there is no backlog. Month and year gaps keep the
source's date; other calendar-anchored rules (weekdays, nth weekday of month) stay out.

## Stack & layout

- **Backend:** ASP.NET Core (.NET 10) minimal APIs, EF Core, SQLite. Solution: `Loom.slnx`.
- **Frontend:** React 19 + Vite + TypeScript, Tailwind CSS v4, TanStack Query, React Router.
- **Tests:** xUnit (unit + `WebApplicationFactory` integration); vitest for client `lib/` helpers (`*.test.ts`, excluded from `tsc -b`).

```
src/Loom.Core    Entities, EF DbContext, business services. No web dependencies.
src/Loom.Api     ASP.NET Core host: endpoints, auth wiring, serves the SPA.
tests/Loom.Tests Unit/ and Integration/ folders.
client/            React frontend (path alias `@` → `client/src`).
```

## Commands

```bash
dotnet build
dotnet test                                 # all tests (keep them green)
dotnet run --project src/Loom.Api         # backend on :5200
cd client && npm install && npm run dev     # frontend on :5173, proxies /api → :5200
cd client && npm run build                  # tsc -b + production build
cd client && npm test                       # vitest (pure lib helpers)
cd client && npm run gen:brand              # regenerate favicon + native icon SVGs

# EF migration:
dotnet ef migrations add <Name> --project src/Loom.Core --startup-project src/Loom.Api --output-dir Migrations

# Docker:
cp .env.example .env && docker compose up --build   # http://localhost:8080

# Release (homeserver): signed APK built in Docker -> /data/loom/releases, then web redeploy
./loom-build.sh [--no-web | --web-only]   # keystore + password live in ~/.loom (back it up)
```

## File map

**Backend (`Loom.Core`)**
- `Entities/` — POCOs; `Guid Id = Guid.NewGuid()` + `DateTimeOffset CreatedAt`, no base class. Enums in
  `Enums/` are stored as strings (`HasConversion<string>`).
- `Data/LoomDbContext.cs` — DbSets + `OnModelCreating`. `Activity.Goals` and `Activity.Tags` are
  many-to-many join tables with no entity class (`ActivityGoals`, `ActivityTags`); `Occurrence.Goals` and
  `Occurrence.Tags` are two more (`OccurrenceGoals`, `OccurrenceTags`). Writers: `ActivityService` (`ResolveGoalsAsync`/`SetGoals`,
  `ResolveTagsAsync`) and `OccurrenceService` (goals inline, `ApplyTagsAsync`).
- `Common/Result.cs` — `Result`/`Result<T>` + `Error(ErrorType, msg)`. **Expected failures = Results, not exceptions.**
- `Common/Validators.cs` — shared static validation rules.
- `Common/DayMath.cs` — all "which day / is this overdue?" logic, in the user's IANA timezone offset by
  `DayBoundaryTime`. Get a `DayContext` via `UserSettingsService.GetDayContextAsync`.
- `Common/RepeatMath.cs` — "Do again" date stepping; `client/src/lib/repeat.ts` (`nextRepeatDate`) mirrors it.
- `Common/ReminderMath.cs` — reminder anchor and fire times. `Services/NotificationService.cs` sends due
  reminders (driven by `Loom.Api/ReminderScheduler.cs`) through `Notifications/IPushSender` (`FcmSender`; tests fake it).
- `Webhooks/` — `WebhookOutbox` writes outbox rows inside the caller's SaveChanges (status change in
  `OccurrenceService.SetStatusAsync`, and every occurrence delete path, including `ActivityService.DeleteAsync`
  and `ClearAllAsync`, which cascade). A new path that deletes occurrences must call `EnqueueRemovedAsync`.
  `Services/WebhookService.cs` holds subscriptions and the sender (driven by `Loom.Api/WebhookSender.cs`,
  removed in `LoomApiFactory`); `IWebhookPoster` is faked in tests.
- `Common/Optional.cs` — `Optional<T>` for partial-update requests (absent vs explicit null).
- `Dtos/Dtos.cs` — request/response records with `FromEntity` static factory. Never leak entities.
- `Services/*Service.cs` — ctor-inject `LoomDbContext`; return `Result`/`Result<T>`. Registered in `AddLoomCore`.
  Domain rules for each live in `spec.md`; the non-obvious ones are noted in Gotchas below.
- `Services/InsightsService.cs` — totals over completed occurrences only. **Never add a stat whose
  denominator is the length of a day.**

**Backend (`Loom.Api`)**
- `Program.cs` — registers core services, JWT + auth policy, rate limiter, security-header middleware, SPA fallback.
- `Endpoints/*Endpoints.cs` — thin: parse → service → `result.ToProblem()`. Auth required on all routes except `/api/auth/*`.
- `Endpoints/ApiResults.cs` — `Error.ToProblem()` + `principal.GetUserId()` (reads `sub` claim).

**Frontend (`client/src`)**
- `App.tsx` — auth-gated routing; index → `/plan`.
- `pages/` — one file per route in `spec.md`'s Views table. `OccurrencesPage.tsx` holds the only occurrence
  list view (`OccurrencesView`, behind `AllOccurrencesPage` and `OccurrenceListPage`); its pure logic is in `lib/occurrenceView.ts`.
  Drag-to-reorder is `events/SortableOccurrenceList.tsx` (`@dnd-kit`, one drag scope per section); `applyReorder` in `lib/occurrenceView.ts` mirrors
  `OccurrenceService.ReorderAsync` for the optimistic update.
- `lib/api.ts` — `request<T>` (bearer + one-shot 401 refresh), one namespace per resource (`activitiesApi`, `occurrencesApi`, ...).
- `lib/types.ts` — mirrors backend DTOs.
- `lib/invalidate.ts` — the query-invalidation helpers; every mutation goes through them.
- `lib/useMediaQuery.ts` — `WIDE_QUERY` (`xl`) is where pages switch to columns. `lib/useListReorder.ts` — saved-list dragging, shared by `Sidebar` and `ListsPage`.
- `lib/repeat.ts` — `askToRepeat` (opens `events/RepeatPrompt.tsx`, mounted in `AppShell`, via `store/repeatPrompt.ts`),
  `addNextOccurrence`, and the repeat-days parse/label helpers. A repeating delete is held until the prompt is answered,
  then sent as `DELETE ?again=` so the server copies before removing.
- `lib/planLead.ts` — Show on Plan lead time for the Plan's Upcoming: occurrence, else activity, else (deadlines only) the Deadlines ahead setting.
- `lib/hidePast.ts` — the per-device "Hide the past" mode: store, `isAhead`/`isLapsed` filters and the Undo toasts. Display only;
  a new query on the Plan or calendar must filter with `isAhead`.
- `lib/sessions.ts` — which deadlines track sessions and how loud a gap is (`events/SessionMarker.tsx` draws it); the counts come from `OccurrenceService.WithLinksAsync`.
- `lib/stages.ts` — stages (dated occurrence subtasks): per-day lookup for the Plan and the calendar Due row.
  A missed stage gets its own row in Unfinished (`unfinishedEntries`) without making its occurrence `isBehind`, so the sweep never moves it.
- `lib/nativePush.ts` — FCM registration and tap routing (native only). A tap lands on `?occurrence=<id>`, which
  `events/OccurrenceLinkModal.tsx` (mounted in `AppShell`) opens on any page. `lib/reminders.ts` + `components/reminders/ReminderPicker.tsx`.
- `store/auth.ts` — Zustand; access token in memory only. `store/toasts.ts` — toast store; `toastError(err)`.
- `store/calendarView.ts` — the saved calendar view, shared by the calendar and `BottomNav` (which cycles it). Read it with `useCalendarView`, which has no 3-day view on desktop.
- `components/ui/` — `Button, Badge, Card, Modal, Field, ConfirmDialog, ActionMenu, Toasts, DateTimePicker, InlineTitleInput`, plus `input.ts` (`inputCls`).
- `components/` is otherwise grouped by area (`events/`, `activities/`, `goals/`, `calendar/`, `categories/`, `tags/`,
  `lists/`, `insights/`, `settings/`, `layout/`). Shared pieces worth knowing: `events/OccurrenceListRow.tsx` (list row
  with optimistic status toggle; its menu, status mutation and dialogs live in `events/useOccurrenceActions.tsx`, which
  the stage rows in `events/StageList.tsx` reuse), `events/OccurrenceHeatmap.tsx` (day grid used by Goals, Plan and the history modals),
  `events/OccurrenceHistoryModal.tsx` (generic read-only history; the activity and goal modals wrap it),
  `events/BulkEditModal.tsx` (multi-select edit on `OccurrencesView`, one `PATCH /api/occurrences`),
  `events/RelatedOccurrencesModal.tsx` ("See related"; sections from `relatedSections` in `lib/occurrenceView.ts`),
  `goals/GoalDetail.tsx` (the picked goal on the wide Goals page; its history figures come from `lib/occurrenceHistory.ts`, shared with the history modal),
  `goals/useGoalActions.tsx` (a goal's menu, status moves and delete), `goals/GoalPicker.tsx`, `tags/TagPicker.tsx`, `categories/categoryIcons.tsx` (`ICON_GROUPS`).
- `components/layout/LoomMark.tsx` — brand mark; geometry lives once in `lib/brandMark.json`, and
  `npm run gen:brand` regenerates the favicon and native icons from it.
- Calendar: `pages/CalendarPage.tsx` keeps page state and every pointer gesture. Around it: `lib/calendarDates.ts`,
  `lib/calendarLayout.ts` (packing, snapping, `occurrenceColor`), `lib/timeScale.ts` (minute↔pixel map),
  `lib/useOccurrenceMutations.ts`, `lib/useCalendarModals.ts`, `lib/useCalendarColorBy.ts`, `lib/useCalendarFilter.ts` (applied with `filterOccurrences` to each query's result; a new calendar query must do the same), and `components/calendar/`.
  Every grid create goes through `createSpan`, which saves directly when a palette activity (`ActivityPalette.tsx`) is armed.
  The month view (`components/calendar/MonthGrid.tsx`) has its own query and swipe, and skips the time grid entirely.
- `components/settings/SettingSection.tsx` — layout primitives for `SettingsPage`, which holds preferences only.

**Tests**
- `Unit/TestContext.cs` — in-memory SQLite + real services. Naming: `Method_scenario`.
- `Integration/LoomApiFactory.cs` + `HttpHelpers.cs` — `SetupUserAsync`, `LoginAsync`, `UseBearer`, `ReadAsync<T>`. Fresh factory per class (`IDisposable`).

## Conventions — follow these

- **Business logic in `Loom.Core` services.** Endpoints are thin: parse → service → map result.
- **Result pattern, not exceptions.** `Error(ErrorType, msg)` → `error.ToProblem()`
  (Validation→400, NotFound→404, Conflict→409, Unauthorized→401, Forbidden→403).
- **No em dashes in client-facing text.** Use a hyphen, comma, or colon. Code comments are exempt.
- **24h clock everywhere.** Never render AM/PM. Format times as `HH:mm`; native `<input type="time">`
  needs `lang="en-GB"` or the browser falls back to its own locale.
- **Dates go through `lib/dates.ts`** (`shortDate`, `weekdayDate`): day first, numeric month. Never
  `toLocaleDateString`, whose output depends on the device locale. Date fields use `DatePicker` /
  `DateTimePicker` (`components/ui/DateTimePicker.tsx`), never `<input type="date">`, which renders month-first on a US device.
- **DTOs** in `Core/Dtos/Dtos.cs`; map via `FromEntity`. Don't leak entities.
- **Auth model:** JWT access token in response body (~15 min); 6-month refresh token in httpOnly
  `Secure` cookie (path `/api/auth`), rotated on every refresh. Logic in `TokenService.cs`; cookie I/O in `RefreshCookieManager.cs`.
- **Day math is server-side.** The client consumes `occurrence.isOverdue` and `occurrence.isBehind`; it
  never recomputes them. Purely presentational date formatting may stay client-side. (The calendar's DUE
  row and the "Hide the past" filters are the exceptions: `dueRowRef` and `hasPassed` in the client.)
- **`PATCH /api/occurrences/{id}` is a partial update** via `Optional<T>`: an absent field is kept, an
  explicit `null` clears it. Send only what changes (`occurrencesApi.patch`). The activity `PUT` is a
  full replace: a caller that omits `tagIds`, `repeatEvery`, `reminders`, `planLeadDays` or `noSessionsNeeded` clears them (and `repeatUnit` resets to days). Event-kind edits go
  through `PUT /{id}/event`, also a full replace (send `reminders`, `planLeadDays` and `noSessionsNeeded` every time).
- **Goals on occurrences:** `occurrence.goals` is what counts everywhere (figures, filters, colours, webhooks, FLOAT);
  `activity.goals` only seeds new occurrences. An event's backing activity has none. Any client copy of an occurrence must send `goalIds`.
- **Tags on occurrences:** an occurrence's `tags` are all it has (nothing is inherited); `activity.tags` is only the
  list the picker offers, kept a superset by `OccurrenceService.AddTagsToActivity`. Filters, grouping and counts use
  `occurrence.tags`, never `activity.tags`. Any query
  that builds an `ActivityDto` must `.Include(a => a.Tags)`; one that builds an `OccurrenceDto` must
  `.Include(o => o.Goals)` and `.Include(o => o.Tags)` beside the activity's (`WithFullIncludes`).
- **Per-goal figures count an occurrence once per goal; anything summed across goals counts it once.**
- **Destructive actions confirm via `ConfirmDialog`**; mutations without inline error display report
  failures with `toastError`. Row dropdowns use `components/ui/ActionMenu.tsx`.
- **Frontend:** `verbatimModuleSyntax` — use `import type` for type-only imports. TanStack Query for
  server state; Zustand for auth.
- **Query keys:** every occurrence list lives under `['events', ...]`. After any occurrence write invalidate
  `['events']`. After any activity write invalidate `['activities']`
  **and `['events']`** (occurrences embed their activity). After any goal write also invalidate `['goals']`.
  Never call `invalidateQueries` for these directly: use the helpers in `lib/invalidate.ts`.
- **Theming:** semantic CSS variables in `index.css` → Tailwind via `@theme inline`. Never hardcode
  `bg-slate-*` / `text-*-600`. Dark mode = `.dark` on `<html>`, controlled by `lib/theme.ts`. See `design.md`.

## Gotchas

- ⚠️ **A child with a pre-set `Guid Id` added to a *tracked* parent's nav collection is treated as an
  existing row** and issues an UPDATE matching nothing. Use `db.Set<T>().Add(...)` explicitly (see
  `OccurrenceService.ApplySubtasks`). Relationship fixup then also appends it to the parent collection,
  so don't add it twice if you build the response from that collection.
- ⚠️ **SQLite can't `ORDER BY` a `DateTimeOffset` or aggregate a `decimal`** — sort/sum client-side after `ToListAsync`.
  It also **can't translate a `DateTimeOffset` range `WHERE`**, so occurrence date-window filtering runs in
  memory. SQL pre-filters on those queries are limited to null checks.
- ⚠️ **SQLite can't do APPLY**, so a filtered `SelectMany` over `Occurrence.Goals` fails; use `o.Goals.Any(...)` or
  the join form in `GoalService`.
- ⚠️ **Guids are UPPER-case TEXT in SQLite.** Raw SQL in a migration that mints an id must produce upper-case
  (`hex()` already does; don't `lower()` it), or the row lists fine but matches nothing by key.
  `MigrationTests` guards this.
- ⚠️ **JWT config is read eagerly** in `Program.cs` (`jwt.Validate()` throws at startup for a missing or short
  secret). Both `JwtSecurityTokenHandler.DefaultMapInboundClaims = false` and `options.MapInboundClaims = false`
  must be set. In tests, use `builder.UseSetting("Jwt:Secret", ...)` in `ConfigureWebHost`, not
  `services.Configure<JwtOptions>()`. Tests set `RateLimit:Auth:PermitLimit` high in `LoomApiFactory`.
- ⚠️ **`tryRefresh()` in `lib/api.ts` returns `'ok' | 'denied' | 'unreachable'`, not a boolean.** Only `denied`
  may sign the user out; `unreachable` (no response, or 5xx) must keep the session.
- ⚠️ **Calendar:** plain click / tap on empty grid creates. The touch tap is guarded (`TAP_MAX_MS`,
  `SCROLL_SETTLE_MS`, no latched swipe, unchanged `scrollTop`) and the mouse path also checks
  `lastPointerTypeRef`, because a touch arrives a second time as a compatibility mouse event. A second
  touch pointer is a pinch unless `touchPressRef.armCopy` claims it for a copy drag (`copyGestureRef`),
  so every touch guard that checks `pinchActiveRef` checks `copyGestureRef` too. Every grid
  coordinate goes through `TimeScale` (`toPx`/`toMin`); any drag expands to the linear scale first
  (`expandForDrag`) and scroll position is held by `captureAnchor` + the anchor layout effect, captured
  *before* any state is queued. The `.calendar-all-day` bottom edge doubles as the grid's 00:00 line when the
  all-day row shows (else the day headers' does), so restyle it but don't remove it. Grid minutes are wall-clock: convert an instant with
  `wallMinute` and end a day with `eodMs` (`lib/calendarDates.ts`), never `(ms - dayStart) / 60000` or
  `+ 86400000`, which are an hour off on DST switch days. Swipe paging (`beginSwipe`, `lib/calendarSwipe.ts`)
  translates each `SwipeTrack` directly, no render per move; a new per-day row must sit in one or it won't
  move. The off-screen ghost views outlive the swipe, so the grid scroller keeps `overflow-x-hidden` or they
  flash a horizontal scrollbar. The calendar query spans the views either side too: `events` is that narrowed by `inDateRange`, and
  optimistic writes must target the fetch range's key.
- ⚠️ **Android drops a push that arrives while the app is open** unless `capacitor.config.ts` keeps
  `PushNotifications.presentationOptions` with `alert`. Nothing errors; "Send test" from Settings just never shows.
- **`dotnet ef database update` does not touch the app's database.** `LoomDbContextFactory` points
  design-time tooling at `loom-design.db`; `src/Loom.Api/loom.db` is migrated by the API on startup
  (`Database:MigrateOnStartup`), so restart the API to apply a new migration to dev data. If `dotnet ef`
  isn't found: `PATH="$PATH:$HOME/.dotnet/tools"`. SQLite only; no Postgres migration set exists.
- **A bare `JWT_SECRET` env var is never read by the app**: `docker-compose.yml` maps it onto `Jwt__Secret`.
  Env vars and cookie/proxy settings are in `README.md`.
- **Dev port:** `dotnet run` uses `launchSettings.json` (port 5200). Published DLL: set `ASPNETCORE_URLS`.
- **`DayMath` is DST-tested** (`Unit/DayMathTests.cs`). Keep `StartOfDay`/`EndOfDay` going through
  `LocalToInstant`; using `GetUtcOffset` directly on a skipped wall-clock time puts the boundary late.
- **Tests:** in-memory SQLite, kept-open connection, `EnsureCreated()` (not Migrate) in factory. Isolated DB per integration test class.

## Git

**Never run `git commit` unless the user explicitly asks.** Make the changes, stop, and wait.

## Verify changes

`dotnet test` for backend; `cd client && npm run build` for frontend. End-to-end: both dev servers or `docker compose up --build`.
