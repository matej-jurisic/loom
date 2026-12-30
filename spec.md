# Loom — Product Spec

A brain space for goals, deadlines and motivation, built around **Goals**, **Activities** and
**Occurrences**. Single user in practice; every query is scoped by user.

This document describes what the app does today, as product rules. API shapes live in the code and
tests, visual rules in `design.md`, code navigation in `CLAUDE.md`.

## What Loom is not

Loom does not ask you to log your life. There is no suggestion engine, no scheduling model, and no
stat that divides by the length of a day, so sleep, work and commuting never need entering and
nothing is wrong when they are missing. The test for any new feature:

> Does this still produce a correct answer if the user logs only the things they care about?

Free-slot placement, "unaccounted" time and inferred availability fail it. The calendar is a
**visualization and a fast way to add things**, not a planner and not a log.

---

## Timezone & day semantics

All day logic runs server-side (`DayMath`), in the user's timezone offset by the day boundary setting.

- A **day** runs from the boundary to the next day's boundary (with 04:00, 02:30 belongs to the day before).
- An **occurrence belongs to the day it starts on**; one crossing midnight is drawn on its start day.
- **Overdue** is decided by the server; the client never recomputes it.
- An unknown timezone falls back to UTC.
- **Daylight saving:** transition days are 23 or 25 hours and days always tile with no gap. A boundary
  skipped by spring-forward falls at the end of the gap; one repeated by fall-back, at its second occurrence.

---

## Activities

An **Activity** is the definition of a piece of work; an **Occurrence** is one instance of it in time.

| Field | Notes |
|---|---|
| Title | Required, max 255 |
| Short label | Optional, max 12. Shown beside every occurrence of the activity (after the title on the calendar, as a pill in lists and on its Activities row), to tell apart occurrences that share a title under different activities ("Lab 3" deadline vs defence). |
| Goals | Any number. What its new occurrences start with; changing them leaves existing occurrences alone. |
| Category | Optional |
| Tags | Any number. The tags its occurrences pick from. |
| Subtasks | Checklist template copied onto every new occurrence. |
| Repeat after | Optional: a count of days (up to 365), weeks (52), months (24) or years (10). See Do again. |
| Reminders | Up to 5 offsets before an occurrence (0 minutes to 365 days), typed as an amount and unit, inherited by its occurrences. |
| Show on Plan | Optional, 0-365 days: how long before its date an occurrence of this activity enters the Plan's Upcoming. Empty leaves deadlines on the Deadlines ahead setting and everything else off the list. |
| Show as unfinished when overdue | Default on. Off: its occurrences are never overdue or behind, so they stay out of Unfinished and the Overdue group; a past pending one lands in a neutral Past group on the Occurrences page. |
| No sessions needed | Default off. On: its deadlines carry no session marker on the Plan (bills, birthdays). Events have the same switch. |

Deleting an activity deletes its occurrences. Deleting a category, goal or tag only removes the link.

**Archiving** an activity keeps it and its occurrences, existing ones stay where they are and stay
editable, but it leaves the pickers and takes no new occurrences: no create, duplicate, re-point onto it,
Do again or reschedule copy. Unarchiving restores it.

**Goals are many-to-many**, so per-goal figures overlap: an occurrence with two goals
is in both goals' counts, heatmaps and history, and these are never presented as parts of a total.
Anything summed across goals counts the occurrence once.

**Tags** belong to the user, unique by name ignoring case, with no colour, status or archive. An
activity's tags are the list its occurrences pick from, for light variants of one activity ("Remote" /
"Office" on Work); what a thing is *for* is its goal: one Lecture activity serves
every course, each occurrence carrying its course's goal. An occurrence carries only the tags it picked, and every
tag filter, grouping and search uses those. A new occurrence starts with the tags of the activity's
latest occurrence, or all of its tags if it has none; a repeat, duplicate or reschedule keeps the
source's. A tag added on an occurrence joins its activity's list; removing a tag from the list (after a
confirm) removes it from the activity's occurrences. Events pick from all tags.

The activity picker orders activities by how many occurrences they had in the last year (not counting
"No date" ones), most first, then alphabetically.

### Kinds: activity vs event

- **Activity** — reusable; owns many occurrences; what the activity picker offers.
- **Event** — a one-off: one hidden backing activity with one occurrence, created, edited and deleted
  together. The UI shows a Title field instead of a picker, and nothing can pick an event.
- **Linking an event to an activity.** Edit Event's Activity / Event toggle moves the occurrence onto
  an activity (picked or created there). It keeps dates, status, notes, subtasks, goals, tags, reminders and
  deadline link; the title stays as an override unless it equals the activity's; the activity's
  category takes over, and its goals if the event had none. The reverse is not offered.

### Subtasks

The activity holds the template; each occurrence gets its own copy with done ticks at creation. The
create dialog shows that copy to edit before saving. An occurrence's subtasks are listed dated first,
earliest on top, then undated in the order added.
Template titles added later can be pushed to pending occurrences that lack them ("Add to N pending
occurrences" in Edit Activity): it only appends missing titles, never renames, removes or unticks,
and leaves done and skipped occurrences alone.

**Stages.** An occurrence's own subtask may carry a date, splitting a big deadline into checks on the
way without a second deadline. A stage shows on its day in the calendar's Due row and the Daily Plan's
Stages section, and its occurrence's list row shows the next one. On a Due-shaped occurrence a stage may
also carry its own Show on Plan lead time, which brings the deadline onto the Plan that early. A stage still unticked after its day
is missed: it stays its occurrence's next stage in Upcoming (in Unfinished if the occurrence is floating or already started), but its occurrence is not behind or overdue, and is never moved by the
sweep. Unticked stages of a pending occurrence send one push at 09:00 on their day. Template subtasks
have no dates, so nothing copied from one (Do again) carries a stage date.

## Occurrences

| Field | Notes |
|---|---|
| Activity | Required |
| Title | Optional override of the activity title, max 255 |
| Goals | Any number, started from the activity's. It counts toward each. |
| Notes | Optional, max 4000. Not copied by duplicate or reschedule. |
| Start / End | See Scheduling states. End must be after start. |
| All day | Date only |
| Planned | Flexible: dashed on the calendar, never overdue. Cleared when marked done. |
| No date | A written-down todo. Excludes start, end, all-day and planned. |
| Status | `pending`, `done`, `skipped` |
| Subtasks | Own checklist, seeded from the template |
| Deadline | Optional link to what this works toward |
| Related to | Optional link to what this follows up on |
| Reminders | Optional override of the activity's; an empty list silences them |
| Show on Plan | Optional override of the activity's lead time, offered on dated occurrences |
| Sort order | Manual position in lists, set by dragging |

**Deadline link.** A "Lab work" session can point at the "Lab 3 report" it works toward. The target
must be pending when linked and either an event or a Due-shaped occurrence (exactly one of start and
end); no self-links or loops. The link survives the target later being completed. The picker lists
valid targets with their goals and date, those sharing a goal with the occurrence first, then those
sharing its category. The target shows how many linked sessions are done and their summed time; there
is deliberately no progress percentage. Deleting either side only clears the link. Reschedule,
move-or-skip and duplicate carry it while the target is pending.

**Related link.** "L01 - revise" points back at "Lecture 01". It points backward at something usually
done, so it is separate from the deadline link and both can be set. One level only: a follow-up
cannot have follow-ups and cannot be one if it already has them. The source shows how many follow-ups
are done and their summed time. The picker offers occurrences from the last 60 days onward (same
goal-then-category ordering) followed by pending undated ones. "Add related" creates a follow-up with
the link filled in (on a follow-up, linking to its source). Do again, reschedule, move-or-skip and
duplicate keep the link. Deleting the source only clears it.

**See related.** An occurrence with either link, or linked to by one, has a "See related" action listing
its deadline, the sessions working toward it (or toward this), its source, and the follow-ups of that
source (or of this). The links, linked counts and session marker on a list row open it too, and a deadline's has an Add session
button. With nothing linked yet, the session marker goes straight to a new occurrence linked to that deadline.

### Scheduling states

- **Scheduled** — a start, not planned. Solid block; can be overdue.
- **Due pin** — a start with no end, a deadline rather than a span: drawn as a line over other blocks
  and pinned in the calendar's Due row. (An end with no start is also Due-shaped.)
- **Planned** — window bounds when both start and end are set; end alone is a soft due date; all-day
  marks a flexible day task. Dashed and striped, never overdue, grouped under "Planned" in lists. The
  Daily Plan keeps a planned occurrence with a start time on its timeline.
- **Floating** — no date. Planned floating means committed, just needs a time; unplanned means not yet.
  Unplanned ones show in the calendar's FLOAT row and the Daily Plan's Floating group. Never overdue.
  Hidden from the FLOAT row when all its goals are benched. An unplanned one can be
  **archived** (parked): it leaves both and is reachable from the Floating dialog; any date, plan or
  No date unarchives it.
- **No date** — a todo and nothing more: lives only on the Occurrences page ("No date" group), never on
  the plan or calendar, never overdue, still counted in history and goal counts. Giving it a date
  ends the state.
- **All-day planned** — belongs to a day but not an hour of it.

### Reminders

A push to the native app some minutes before an occurrence. It creates nothing.

- The activity's list is inherited; an occurrence may override it. Events have only their own.
- **Anchor:** start for a timed occurrence, end for an end-only one, 09:00 local for all-day. Floating,
  no-date, done and skipped never fire. A planned occurrence fires only as a timed Due pin (an
  unconfirmed date); planned windows and all-day ones never do.
- Each fire time sends once, only within 10 minutes after it and not if it predates the occurrence,
  so new items and outages cause no bursts. Moving an occurrence gives new fire times. Reminders due
  together send one push: effective title, time in the user's timezone ("Today, 10:00 - 11:00") and
  its goals that are not closed; tapping opens it on the Daily Plan.
- The app registers its device on sign-in and drops it on sign-out; dead tokens are pruned. Without a
  Firebase credential on the server nothing is sent.

### Daily overdue notification

Optional, at a chosen time (off by default). Once per local day, within an hour of that time, one
push lists what is overdue: the count as title, the first three titles plus "+N more". Nothing is sent
when nothing is overdue, and a missed window is not made up. Tapping opens the Daily Plan.

### Overdue

Pending, not planned, has a start, and: its end has passed; or it is all-day and its date is before
today; or it has a start only and its day has ended.

### Creating, editing, scheduling

One modal creates an occurrence of an activity (picker with quick-create) or a one-off event. Time
mode is **due** (end only), **scheduled** (start, optional end), **floating** or **no date**, with
**all day** and **planned** as flags (not for no date). The detail menu has one-tap **Float** and
**No date**. On the calendar, blocks drag to move, drop in from the FLOAT and all-day rows, and resize.

**Skip with reschedule.** Skipping an occurrence whose activity doesn't repeat offers a new date
(default: the next day). Confirming skips the original and creates a pending copy on that date.

**Do again.** An activity's repeat gap never creates anything by itself; there is no series and no backlog.

- Completing, skipping or deleting an occurrence of such an activity asks whether to add the next one,
  naming its date. Yes adds one pending copy; a toast names the date and offers Undo.
- The date steps the gap from the occurrence's own day to the first day after today, so a weekly
  Monday item lands on next Monday however late it is done. Never today or the past. Months and years
  keep the calendar date (a 31st or 29 February falls back to the month's last day). An undated one
  becomes all-day planned one gap after today.
- The copy keeps title, goals, reminder and Show on Plan overrides, clock time and length, all-day, the planned flag it had,
  the deadline link while the target is pending, and the related link. Subtasks come fresh from the
  template; notes are not copied.
- Nothing is added if a pending occurrence of the activity with the same goals already sits on that day. Events never repeat.

**Duplicate** opens a pre-filled create modal.

**Re-pointing.** An occurrence can move to another activity from the same picker, mainly to correct
history after splitting an activity, or onto one created there. It keeps its own goals,
taking the activity's only when it has none. Never onto or off an event.

---

## Categories

Name, `#RRGGBB` colour, optional icon. The colour draws every row and block of its activities.
Managed on `/categories`.

---

## Goals

| Field | Notes |
|---|---|
| Title | Required |
| Description, Notes | Optional |
| Status | `focus`, `active`, `bench`, `closed` |
| Kind | `goal` (default) or `track` |
| End date | Optional, display only |
| Color, Icon | Optional |

**Status.** Focus: what you are working on, shown on the Daily Plan. Active: live. Bench:
deprioritised, its occurrences leave the FLOAT row. Closed: archived, dimmed. The number of Focus
goals is a hard limit (a setting).

**Tracks** group occurrences that are not an outcome, like a college course. A track is only active or
closed (never stale, so a semester break isn't neglect), has its own section on the Goals page before
Closed, and does not count as goal work on the Plan page's Goal activity grid.

**End date** shows as "ends in 12 days" / "ends today" / "ended". Past it, a goal sorts last in its
group and is never stale. It never closes the goal by itself.

**Order:** Focus → Active → Bench → Tracks → Closed; within a group, ended goals last, otherwise most
recently active first. Deleting a goal removes its links; activities and occurrences stay.

### Progress signals

- **Heatmap:** the last 280 days across the goal's occurrences, shaded by completions per day, faint
  red for a day of only skips. Pending and undated occurrences are not on it. No grid without linked
  occurrences. Lifetime done / skipped / pending counts show as a bar on the Plan goal chip.
- **Recency:** days since the last completion, "active today" / "active 3d ago" / "no activity yet".
  A Focus goal 14+ days quiet (and not ended) shows it emphasised, as a hint, not an alert.

---

## Views

| Route | Purpose |
|---|---|
| `/plan` | Daily Plan, the index route. |
| `/calendar` | 3-day (mobile only) or week grid, or a month of day squares. |
| `/occurrences` | Phone: saved Lists, then "All occurrences". With the sidebar showing, opens `/occurrences/all`. |
| `/occurrences/all` | Every occurrence, filtered and grouped. Clicking a row opens it. |
| `/occurrences/lists/{id}` | The same view from a saved List. |
| `/categories`, `/tags` | Add, rename, recolour, delete. |
| `/goals` | Goals by status, tracks before Closed. Focus goals expanded with slots used (`2/3`); others expand by chevron. Tapping opens History. On desktop, a list of goals with the picked one open beside it: dates, rhythm, heatmap, time by activity, and its open and recent occurrences. |
| `/activities` | Activity list; title edits, menu opens History. |
| `/insights` | Totals over what was logged. |
| `/guide` | In-app guide to the concepts. |
| `/settings` | Preferences, export, sign out. |

`/inbox` redirects to `/occurrences`. The Tags page shows, per tag, its activities and the occurrences it reaches.

Navigation: desktop sidebar (the pages, then the saved Lists, which are added and reordered there, Guide and Settings at the
bottom); mobile bottom bar (Plan, Activities, Calendar, Occurrences) plus a More sheet.

### Daily Plan

One day as a list, with no score for the day (no completion ring, no done/left counts).

- **Unfinished** (today only) — every pending occurrence dated before today, planned ones included,
  plus end-only ones whose end has passed, plus each missed stage of a floating or already started occurrence as its own tickable row unless its occurrence is already there. Floating occurrences themselves are not listed. One button moves
  the dated-before-today ones to tomorrow, keeping times and flags.
- **Agenda** — the day's all-day items, then timed ones in time order on a spine with a live **now** marker and
  relative labels on today. The marker sits by time alone: an item done or skipped early stays in its slot. Rows have a done checkbox, skip and a menu. Planned ones show `~` and a hollow dot.
- **Stages** — stages due on the viewed day, tickable in place. A stage row on the Plan carries its occurrence's row menu, plus marking the occurrence done.
- **Upcoming** — pending dated occurrences from today on, soonest first, with days remaining,
  counted from today whatever day is viewed. Each appears once its days remaining reach its Show on Plan lead time, or once its next unticked stage's reach the stage's lead time (else the occurrence's). A missed stage brings it in whatever the lead times, non-deadlines included. That stage is listed inside the row, its date red once missed, tickable in place; an unticked stage never blocks marking the occurrence done. Only deadlines fall back to the Deadlines ahead setting; anything else shows only with a lead time of its own or its activity's, and not on the viewed day. Collapsible, except in the wide column layout. A button opens a dialog with all of them, ignoring lead times and listing every unticked stage in date order.
  Each deadline shows its linked sessions: done, still ahead, and the next one's date. One with none dated between today and the deadline's time (its day, if either is all-day) and none done in the last 7 days is a gap: it stands out once within its Show on Plan lead time and again at 3 days, and shows from 14 days out even when the Deadlines ahead setting is shorter. A lapsed one shows the date of the last session. Missed and skipped sessions don't count. Sessions themselves, planned day tasks and deadlines marked No sessions needed have no marker.
- **Planned** — planned occurrences with no hour: all-day ones and windows without a start.
- **Floating** — unplanned undated occurrences, on every day, archived ones left out. A button opens a dialog with all of them, archived ones in their own group.
- **Focus goals** — a chip per focus goal: recency, occurrence bar.
- **Goal activity** — a heatmap of completions linked to any goal-kind goal, each
  counted once; skips don't count. Hidden when nothing was ever logged toward a goal.
- Day navigation: prev / next / today / date picker.

### Calendar

3-day (mobile only), week and month views (remembered), with navigation. On mobile, tapping Calendar in the
bottom bar while on the calendar steps to the next view. A picture of what you decided; an empty grid
means nothing.

- **Month** shows whole Monday-first weeks as squares listing each day's occurrences. Clicking a square
  opens a dialog with that day's occurrences as standard list rows, and an Add for that day. On touch a
  horizontal swipe pages a month.

- On touch the grid follows a horizontal swipe and settles on the nearest day; a flick pages a whole
  view (3 or 7 days). One swipe moves at most one view, and the week view need not start on Monday afterwards.

- Scheduled blocks solid, planned dashed. Overlaps sit side by side. Due pins and skipped blocks take no
  width from other blocks; a skipped block sits underneath, peeking out on the right.
- Sticky **FLOAT** row above the day headers and **all-day** row below them; items drag between rows, into the grid (gaining a time) and
  across days. Dropping on the DUE or SOON list or the day headers cancels the move.
- **Clicking empty grid creates** a 30-minute occurrence there; dragging (long press on touch) sets a span.
  On touch only a deliberate, still tap creates; a tap that stops scrolling does not.
- Blocks move and resize in 15-minute steps and cannot be dragged across midnight. Done and skipped
  stay visible and editable.
- **Dropping a pending occurrence on another date asks**: Move, or Skip & reschedule. Same-day drags
  and done/skipped items move without asking. **Ctrl-drop duplicates**; on touch, two fingers on a block
  drag a copy, and a second finger during a drag turns it into one. Otherwise two fingers pinch.
- The sticky bottom **Due** row holds end-of-day due pins (finished ones too), pending ones below the fold, and each day's unticked stages.
- Header **DUE** lists everything pending dated before today (planned too); **SOON** lists due pins
  from today on. Both are anchored to today and leave out what the visible range already shows.
- **Filters** apply to everything the calendar shows, in every view, and are remembered until cleared. They are the
  Occurrences filters, and the saved Lists are the presets: tapping one applies its filters except status, tapping it again clears them. Current filters can be saved as a List.
  Lists pinned from their menu are also buttons on the month view, in List order.
- The **activity palette** (toggle remembered; not in month) lists, in picker order, activities that have had at least two
  timed start-to-end occurrences. Tapping one arms it on its own goals (else the latest used) and the tags a new occurrence would start with; tapping it again steps through
  each of its tags alone, then none, for each open goal used on it, latest first, then no goal if it has none of its own, then disarms (Esc also disarms). While armed, a click or drawn span on the grid saves
  an occurrence of it with those goals and tags and no dialog, with an Undo toast.
- Zoom (buttons and pinch, remembered). **Compact mode** drops empty stretches of each day (no grid
  lines, no now line); any drag restores the full grid for the gesture.

### Hide the past

An opt-in display mode for the Daily Plan and the calendar; no data changes, and every other page still shows everything.

- Neither page goes back before today. The week view runs from today, and the month opens on the current week with past squares empty.
- Done, skipped and past occurrences are not shown. Marking one done or skipped, or ticking a stage, offers Undo.
- Unfinished ones whose time has passed sit with the Floating ones, without their date or an overdue mark, on both pages; missed
  stages do so on the Plan. Those of activities not shown as unfinished are left out.
- Unfinished, the goal heatmap, the focus chips' recency and occurrence bar, and the calendar's header DUE row are gone.

### Occurrences

One list over every occurrence.

- **Filters:** status (All by default), category, tag, goal, deadline (each with "No ..." for none) and
  text search. Category and tag take several picks and match any of them. A deadline filter keeps the deadline itself and the sessions linked to it. All but search live in the URL, so other pages link to filtered views.
- **Grouping** (remembered): **When** (Overdue → Today → Planned → Upcoming → Floating → No date →
  Completed → Skipped), **Category**, **Tag**, **Goal**, **Activity**, **Related** (a section per
  source with its follow-ups, then "Not linked") or **None**. An occurrence with several tags or goals
  appears under each. Sections collapse and show counts; an Activity section has a plus that starts a new occurrence of that activity.
- **Multi-select** moves the picked occurrences to another activity and adds, removes or replaces their goals and
  tags, all of them or none. Everything else about them stays, and a filtered-out row is never touched.
- **Sort** (remembered): up to three levels, each breaking the previous one's ties, applied inside every
  section: **Manual** (the default), **Earliest**, **Latest**, **Deadline** (the linked deadline's date,
  or a deadline's own; none last), **Title**, **Newest added** or **Oldest added**.
- **Manual order:** while Manual is the first sort, drag a row by its grip within its section. The order belongs
  to the occurrence, so it holds in every list and grouping; unranked rows follow ranked ones in the
  section's date order.
- **Lists** are saved filter presets (name, filters, grouping, sort) and create nothing. A list takes its
  goal's or (first) category's icon and colour. `/occurrences` shows each with a live count. Their order is set
  by dragging, there or in the sidebar (new lists go last). Inside a list,
  changed filters can be saved back or reverted. A list whose tag, category or goal was deleted
  matches nothing rather than widening to "any".

### Activities

Title search and grouping by Goal / Category / Tag / None (remembered); sections collapse with counts.
An activity with several goals or tags appears under each; the goal filter also matches the open goals of its occurrences. Category, tag and goal filters come from links on
those pages, and on a wide screen can be set here too. Rows show a category-coloured tile and a menu: history, edit, duplicate (pre-filled create
with the template and settings, no occurrences), archive or unarchive, delete. Archived
activities sit in a closed Archived section at the end. **Multi-select** bulk-assigns goals
(add, remove, replace) and category, or deletes.

**Activity history** (read-only): last done, cadence, usual time and length, an eight-week grid, and
dated occurrences newest first (future pending ones left out) with their time span, and notes on done ones. Derived from that activity alone, and opened from a goal, from that goal's occurrences only.

---

## Insights

Totals over **done, dated occurrences** in a 7 / 30 / 90 / 365-day window (default 7).

| Stat | Rule |
|---|---|
| Summary | Timed minutes, done count, days with something done; time and done also compared to the previous window. |
| By activity | Minutes and count, sorted by time, bars in category colour. |
| By category | Including "No category". |
| By goal | Once per goal, so rows overlap the total. Skipped dated occurrences in the window are noted beside the goal. |
| By tag | By occurrence tag; overlaps like goals. |

**No stat has the length of a day as its denominator**: no unaccounted time, no gap analysis.

---

## Settings

| Setting | Notes |
|---|---|
| Timezone | From the browser at registration; editable. |
| Day start | When the day rolls over. |
| Max focus goals | 1-20. |
| Theme | Light / dark / system, per device. |
| Calendar colours | By category (default) or goal. By goal, a block takes its goal colour when its coloured goals agree, else the category colour. Calendar only. |
| Hide the past | Off by default, per device. See Hide the past. |
| Deadlines ahead | The default Show on Plan lead time for deadlines with none of their own, 0-365 days; empty = no limit. |
| Daily overdue reminder | Native only: on/off and time. |
| Server URL | Native only. |
| Notifications | Native only: send a test push. |
| Webhooks | Endpoints (name, URL, signing secret) that receive completed occurrences; see Webhooks. Send test, edit, retry failed, delete. |
| Export data | One JSON file of everything, for reading or handing to an LLM; not a backup (no import). |
| Delete history | Confirmed: only the past, or everything. Deletes occurrences and events; keeps activities, categories and goals. |
| Account | Username and sign out. |

### Webhooks

One-way export of completed occurrences to another app (Operum). Each webhook has a scope of categories,
goals, activities and tags; an occurrence matches if any one applies, and an empty scope matches everything.
Marking an in-scope occurrence done sends a snapshot of it (titles, category, goals, tags, times, duration,
subtask counts). Un-completing, skipping or deleting an occurrence that was sent sends a delete, including when
its activity is deleted or history is cleared. Edits to a done occurrence are not re-sent.

Deliveries are signed with the secret, go out in order, and retry for about a day before counting as failed.
