# Loom — Design

Visual and UX rules. Behaviour lives in `spec.md`, code navigation in `CLAUDE.md`. Colours, spacing and
radii come from the semantic tokens in `client/src/index.css`; never raw values.

## Aesthetic

Clean, flat productivity dashboard: white panels, 1px borders, generous whitespace. Hierarchy comes from
colour, weight and spacing alone. **No shadows on internal elements**; `shadow-pop` is only for floating
things (modals, menus, popovers, toasts).

## Colour

- Canvas `#F3F4F6`, panels white, borders `#E5E7EB`, text `#111827` / secondary `#6B7280`.
- **Primary:** Slate Blue `#8499B1` (logo tile, active nav icons, primary buttons, checked boxes, progress).
- **Goal status tones:** Focus primary, Active teal, Bench and Closed gray. A track uses its own colour, else the Active tone.
- **Occurrences** take the category colour (or goal colour per the setting): low-opacity fill, solid left border. Neither: gray.
- **Badges:** `rounded-full px-2 py-0.5 text-xs font-medium`, tinted via `color-mix`; goal badges in the goal's colour, else its status tone.
- **Dark mode:** `.dark` on `<html>`. Tokens only; never branch on the theme in components.
- **Brand mark:** a plain weave of eight rounded filled bars on a 24x24 grid, white on primary in an `h-8 w-8 rounded-lg` tile.

## Typography

Inter, then `system-ui`. Page headers semibold 18-20px; titles 14px regular; metadata 11-12px muted.

- **Never bold** body text, metadata, buttons or inactive nav; only the active nav label is `font-semibold`.
- Done: strikethrough and faded. Skipped: never struck through.
- Section labels: `text-xs font-medium uppercase tracking-wide text-muted-foreground`.

## Layout

- **Sidebar:** 240px, sticky, white, right border. Brand, page items, a `border-t` "Lists" section (a muted plus beside the label; each list in its borrowed
  icon, lit in its colour when active, with a grip on hover), Guide and Settings at the bottom. Nav items 14px `gap-3 px-3 py-2`; active is
  `bg-accent` with a primary icon; inactive muted. Active on sub-routes too.
- **Mobile:** icon-only bottom bar, **max 5 slots** (Plan, Activities, Calendar, Occurrences, More). New pages go in the
  More sheet, never a 6th tab. More takes the primary tint when its page is active.
- **Page header:** 57px bar with prev/next, title, jump-to-today when off today, a compact date picker (`sm+`) and `+`.
- **Wide pages:** from `xl` the Daily Plan, Occurrences, Activities, Goals and Insights use the full width as columns split by 1px lines, with edge-to-edge lines between a
  column's sections. Type, colours and rows stay the same as below `xl`. Other pages keep a centred column.

## Components

- **Buttons:** primary, outlined, ghost; `h-9` / `h-8`, regular weight, no shadow. `Button` has no gap, so **never put an
  icon and a label in one `Button`**; hand-roll a `flex gap-1.5` button.
- **Delete:** icon-only `Trash2` square in `text-destructive`, `aria-label`, always through `ConfirmDialog`; `mr-auto` in a footer.
- **Cards:** `border bg-card rounded-[var(--radius-lg)] px-6 py-6`, no shadow.
- **Checkboxes:** square; checked `bg-primary` with white check; skipped a gray outline with "×".
- **Modals:** centred over `bg-black/40 backdrop-blur-sm`, `shadow-pop`. Escape closes the topmost only. Create dialogs focus
  the first field; edit dialogs focus nothing.
- **ConfirmDialog:** names the item; ghost Cancel, destructive confirm; stays open loading until success.
- **Toasts:** bottom-centre above the mobile nav, auto-dismiss 5s, at most one text action (Undo).
- **ActionMenu:** `MoreHorizontal` trigger, flips above when needed. Order: view, actions (Skip, Schedule, Duplicate, Add),
  Edit, separator, Delete.
- **Select:** an option's sublabel sits muted on the right (list and closed field) and is searchable.
- **Chip toggles** (tags): `rounded-full`, selected `border-primary bg-primary/10 text-primary`. Only the activity's
  tags show as chips; others come from an "Add tag..." combobox that also offers to create the typed name. Reminders use the
  selected style as removable chips, added from an amount + unit row.
- **Scroll areas** all get the same slim scrollbar, shown on hover, from the base styles in `index.css`; never style one locally. On the Plan the bar sits in the section's right padding, outside the bordered list.
- **Failure states:** `ErrorBoundary` with Try again / Reload; a slim muted `OfflineBanner`; full-screen `ConnectionLost` retry.
- **Icon picker:** group chips, then the active group's icons; all groups share one grid cell so switching never resizes the modal.

## Occurrence presentation

- **Calendar blocks:** solid scheduled, **dashed and striped planned**. Done keeps its colour, faded, struck title. Skipped is
  an empty solid outline with a muted `×` title (solid, because dashed means planned), drawn under live blocks with a 14px
  sliver showing on the right. Titles are followed by the short label as plain text, then muted goals ("Lab 2 DL · ARH2"); a Due pin puts its goals on the time line instead ("14:00 · ARH2").
  A narrow block (mobile week view, split columns) keeps words whole and clips them rather than breaking mid-word, and
  drops its goals, tags and end time.
- **List rows:** short label as a solid `bg-muted` pill after the title (occurrence and activity rows); a matching icon-only `Flag` pill after the goals on a
  deadline that sessions point at; planned as a dashed muted `PLAN` badge after the goals.
  Tags are plain muted `#name` text, so goals stay the only coloured chips.
- **Stages:** a `CalendarClock` + `shortDate` beside the subtask (and after the subtask count on list rows), muted,
  `text-destructive` once missed. Subtask titles edit in place wherever they are listed for editing (Enter or leaving saves, Escape reverts). In the edit form a subtask row puts its date under the title, and a dated stage on a Due occurrence
  adds a Plan-icon "[n] days" lead input on the same line, placeholder the deadline's lead. In the Plan's Unfinished a stage row has an occurrence row's frame: checkbox, stage title with its occurrence's short label and goal pills, then "Due <date>", its occurrence's title after a `ListChecks` icon, category and tags, and its occurrence's "..." menu (topped by a `CheckCheck` "Mark occurrence done"). In Upcoming the next stage is one line inside its occurrence's row, behind a left rule: small checkbox, truncated title (opens the subtasks), "<date> · nd" on the right ("nd ago" in `text-destructive` once missed). The dialog with all of them stacks every stage behind the same rule. Such a row aligns its checkbox and menu with the title, and shows no subtask count. On the calendar's Due row a stage is a dashed chip in its occurrence's colour; a done due pin is faded and struck through, a skipped one a grey outline with ×.
- **Session marker** (Plan's Upcoming, after the time): a `primary` dot per done session, a dashed ring per one ahead, then "next 24/12". With a gap it
  reads "no sessions" (or "no session date", or "last 3/12"), muted, then `text-warning` within its lead time, plus a `bg-warning/10` row within 3.
- **Plan's Upcoming rows** are trimmed: no year, no 23:59 on a deadline, the category as its icon alone (name on hover), which never wraps onto a line of its own.
- **Meta line buttons:** what opens a dialog brightens to `text-foreground` on hover: the subtask count and a stage row's parent title (subtasks), the session marker, deadline flag, links and linked counts (See related). The rest of the row edits.
- **Deadline and Related links** are quiet metadata, never badges or progress bars: `Flag` / `CornerDownRight` plus the
  target's title on the meta line; a source shows "1/3 related", a deadline only its flag and session marker. Their pickers label options
  with goals and date ("ARH2 · Mon 27/10").
- **Occurrence dialog:** activity, goals and title override (or an event's title, category and goals) and When always visible; the rest under an inset "More options"
  panel in order Deadline, Related to, Tags, Reminders, Show on Plan, No sessions needed (due events), Subtasks. Open by default when editing.
  Reminders show only for occurrences that can fire, Show on Plan only for Due; saving clears either while hidden. A new
  one with no given date starts on today, date only; switching that untouched default to Scheduled proposes the next full hour.
- **Detail modal footer:** Delete, the "Again <date>" checkbox, `...`, a round filled primary Done, a round bordered skip `X`.
- **Notes:** a three-row textarea in the detail modal, saving on blur and close. Shown nowhere else.
- **History dialog:** four stat tiles, an eight-week day strip, then a scrolling recent list. Renders at final height with
  placeholders while loading. Read-only.
- **Related dialog:** small-caps section headings with counts (Deadline, Sessions, Related to, Related), each over the
  standard occurrence list rows, which keep their checkbox and menu.

## Calendar

- **Grid lines:** one flat `--calendar-line` shade for every rule; hours are told apart by labels, not weight.
  `--calendar-edge` closes the tray and the all-day row, where it doubles as the 00:00 rule. Now is a `destructive` hairline with a gutter dot.
- **Tray:** DUE / SOON / FLOAT rows as one band above the day headers, since they are lists rather than days; the ALL DAY row sits below the headers, against the grid. All gutter-labelled. Shown only with content or during a drag; DUE and
  SOON fade during a drag and keep their place, so the headers don't move. Pill rows wrap (DUE, SOON one line, FLOAT two) and fold the rest into a `+N` pill that expands in place.
- **Due pins:** a 1px line across the column (dashed planned, gray skipped, faded done) with a small tinted two-row pill sitting
  on it at its right end: title, then `HH:mm` and tags. It hangs below the line only near 00:00. Above blocks; only the pill takes pointers.
  In a narrow column the pill spans the full width, clips instead of using an ellipsis, and shows only the time on its second row.
- **Nothing is drawn on empty grid**: no availability, no suggested slots.
- **View toggle:** segments from `sm` (active gets `bg-muted`, never a weight change), without 3 days from `md`. No header control below `sm`: the bottom bar's Calendar tab cycles, its icon unchanged.
- **Compact mode** (`FoldVertical` / `UnfoldVertical`): no grid lines, no now line; gutter labels each stretch at its start time (whole hours inside it where they fit), and only where one scale fits all columns.
- **Filter** (`SlidersHorizontal`): primary border while active, no count. Its dialog has the Lists as chip toggles, then a two-column grid of `Select`s and search, applied live.
- **Pinned Lists** (month only): icon buttons left of Filter in the List's icon and colour, name in the tooltip; the active one gets a primary border and tint.
- **Activity palette** (`Paintbrush`, not in month): a scrolling strip of rounded chips under the header, a colour dot then the title. The armed chip fills with a tint of its colour and an inset ring, its goals and tags after the title in muted `· Remote`; a drawn span previews in that colour.
- **Swipe:** day headers, all-day row, grid and Due row slide together under the finger with the neighbouring days in view; the hour gutter stays put. Release eases out to a day boundary.
- **Month:** a square per day, today's number in a `primary` circle, days outside the month on `bg-muted/30`. From `sm`, up to
  three tinted chips (`HH:mm`, then the same text and colours as all-day pills) and `+N`; below `sm`, tighter title-only
  rows, as many as the square fits. A swipe drags
  the squares with the neighbouring months beside them (weekday row stays put) and eases out to a whole month.
- **Hover guide:** a primary hairline with an `HH:mm` tab at the quarter hour a click would create.

## Pages

- **Daily Plan:** Unfinished (a plain section like the rest, only its overdue rows are red; "Move to tomorrow" is a muted text button), agenda (time gutter, 1px spine with dots, primary
  now line), Stages, Upcoming (deadlines read "Due <date>"), Planned, Floating, then under a `border-t` focus chips and the heatmap. Planned rows: `~` and a hollow
  dot. An overdue row today gets `bg-destructive/10`. Nearness is said in words, with one urgency colour: a deadline with no sessions. From `xl`, three full-width columns split by 1px lines, the middle only slightly wider than the sides; each section keeps its header and scrolls its own list, short ones at full height and long ones sharing the rest:
  Unfinished and Upcoming, then Today, Stages and Planned, then Floating, focus chips and the heatmap. A line runs edge to edge between a column's sections; a side column with nothing in it is dropped. Rows look the same at every width. **No completion ring or done/left stats.**
- **Goals:** Focus as full cards, others compact rows with a chevron. A goal with an icon or colour shows a `GoalTile`.
  Stale shows as foreground weight, no colour change. From `xl`, three columns that scroll on their own: every goal as a one-line list item by section
  (Closed folded, the picked goal on `bg-muted`), the picked goal in its own colour, then its occurrences, whose rows drop that goal's pill and the category.
- **Categories / Tags:** one bordered `divide-y` list at every width: tile, name over muted counts, `ActionMenu`.
- **Multi-select** (Activities, Occurrences; `ListChecks` in the header): rows swap their controls for a checkbox and tint
  `bg-primary/10`, sections get Select all, and a bottom bar holds the count and the actions.
- **Occurrences:** toolbar of search and a `Filters` button (count pill when active) expanding a grid of `Select`s,
  then a row of sort `Select`s, each level appearing once the one before is set. While Manual sorts first, rows have a
  `GripVertical` handle (hover-only on pointer screens); a dragged row lifts with `shadow-lg` and stays in its section.
  Saved List rows on `/occurrences` use the same handle. From `xl`, search, filters, grouping and sort are an always-open
  300px right column that holds still while the list scrolls; Activities does the same, its dropdowns replacing the filter chips.
- **Insights:** one `max-w-2xl` column of bordered cards, no charts. Summary tiles with a muted "vs previous" line and no
  good/bad colouring. From `xl`, the period and totals are a strip across the top, then columns: category, activity, goal and tag. Rows with right-aligned `tabular-nums` duration and a 4px bar in the category colour.

## Copy

The user designed the domain, so the UI never explains it back.

- **No concept explainers**; an empty state is a title and a CTA.
- **No restating the controls**; labels are labels, not sentences.
- One terse line of generated summary is fine when it shows numbers not otherwise on screen.
- No em dashes, plain sentences, no blame.
- **Dates:** day first, numeric month (`Sat 24/10`, `24/10`); the year only outside the current year, except the calendar title.
  Times 24-hour `HH:mm`.
