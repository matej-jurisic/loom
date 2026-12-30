import { useState, useMemo } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Plus,
  Layers,
  Search,
  X,
  ChevronDown,
  Hash,
  ListChecks,
  Shapes,
  Tags,
  Target,
  Trash2,
} from "lucide-react";
import { activitiesApi, goalsApi, categoriesApi, tagsApi } from "@/lib/api";
import { WIDE_QUERY, useMediaQuery } from "@/lib/useMediaQuery";
import { toastError } from "@/store/toasts";
import type { Activity } from "@/lib/types";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Select } from "@/components/ui/Select";
import { PageHeader } from "@/components/layout/PageHeader";
import { ActivityModal } from "@/components/activities/ActivityModal";
import { ActivityListRow } from "@/components/activities/ActivityListRow";
import { ActivityHistoryModal } from "@/components/activities/ActivityHistoryModal";
import { BulkAssignModal } from "@/components/activities/BulkAssignModal";
import { invalidateActivities } from "@/lib/invalidate";

type GroupBy = "goal" | "category" | "tag" | "none";

const GROUPS: { value: GroupBy; label: string }[] = [
  { value: "goal", label: "Goal" },
  { value: "category", label: "Category" },
  { value: "tag", label: "Tag" },
  { value: "none", label: "None" },
];

const headingCls =
  "px-1 text-xs font-semibold uppercase leading-[22px] tracking-wide text-muted-foreground";

const GROUP_KEY = "loom-activities-group";
const NONE_BUCKET = "__none__";
const ARCHIVED_BUCKET = "__archived__";

function storedGroupBy(): GroupBy {
  const saved = localStorage.getItem(GROUP_KEY);
  return GROUPS.some((g) => g.value === saved) ? (saved as GroupBy) : "goal";
}

interface Section {
  key: string;
  /** Null for the ungrouped view, which renders one headerless card. */
  label: string | null;
  items: Activity[];
}

export function ActivitiesPage() {
  const qc = useQueryClient();
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Activity | undefined>();
  const [duplicating, setDuplicating] = useState<Activity | undefined>();
  const [deleting, setDeleting] = useState<Activity | null>(null);
  const [historyFor, setHistoryFor] = useState<Activity | null>(null);
  const [group, setGroup] = useState<GroupBy>(storedGroupBy);
  const [search, setSearch] = useState("");
  const isWide = useMediaQuery(WIDE_QUERY);
  // Category and tag filters live in the URL, so the Categories and Tags pages can link here.
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const categoryFilter = params.get("category");
  const tagFilter = params.get("tag");
  const goalFilter = params.get("goal");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [archivedOpen, setArchivedOpen] = useState(false);

  // Multi-select: the page swaps row actions for checkboxes and a bottom action bar.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [assignOpen, setAssignOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const { data: activities = [], isLoading } = useQuery({
    queryKey: ["activities"],
    queryFn: () => activitiesApi.list(),
  });

  const { data: goals = [] } = useQuery({
    queryKey: ["goals"],
    queryFn: () => goalsApi.list(),
  });

  const { data: categories = [] } = useQuery({
    queryKey: ["categories"],
    queryFn: () => categoriesApi.list(),
  });

  const { data: tags = [] } = useQuery({
    queryKey: ["tags"],
    queryFn: () => tagsApi.list(),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => activitiesApi.delete(id),
    onSuccess: () => {
      setDeleting(null);
      invalidateActivities(qc);
    },
    onError: (err) => toastError(err, "Could not delete the activity."),
  });

  const archiveMutation = useMutation({
    mutationFn: (a: Activity) => activitiesApi.setArchived(a.id, !a.isArchived),
    onSuccess: () => invalidateActivities(qc),
    onError: (err) => toastError(err, "Could not update the activity."),
  });

  // No bulk endpoint exists; this fans out over the single-item route.
  const bulkDeleteMutation = useMutation({
    mutationFn: () =>
      Promise.all(Array.from(selected).map((id) => activitiesApi.delete(id))),
    onSuccess: () => {
      setBulkDeleting(false);
      setSelected(new Set());
      setSelecting(false);
      invalidateActivities(qc);
    },
    onError: (err) => toastError(err, "Could not delete the selected activities."),
  });

  function openCreate() {
    setEditing(undefined);
    setDuplicating(undefined);
    setModalOpen(true);
  }

  function openDuplicate(a: Activity) {
    setEditing(undefined);
    setDuplicating(a);
    setModalOpen(true);
  }

  function openEdit(a: Activity) {
    setEditing(a);
    setDuplicating(undefined);
    setModalOpen(true);
  }

  function chooseGroupBy(value: GroupBy) {
    setGroup(value);
    localStorage.setItem(GROUP_KEY, value);
  }

  function toggleCollapsed(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleSelected(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
  }

  const query = search.trim().toLowerCase();

  // Search spans the row's visible text, so typing a category or goal narrows the list too.
  const visible = useMemo(() => {
    return activities.filter(
      (a) =>
        (!categoryFilter || a.categoryId === categoryFilter) &&
        (!tagFilter || a.tags.some((t) => t.id === tagFilter)) &&
        (!goalFilter || [a.goals, ...(a.usedGoalSets ?? [])].some((set) => set.some((g) => g.id === goalFilter))) &&
        (!query ||
          [a.title, a.category?.name, ...a.goals.map((g) => g.title), ...a.tags.map((t) => t.name)].some((field) =>
            field?.toLowerCase().includes(query),
          )),
    );
  }, [activities, query, categoryFilter, tagFilter, goalFilter]);

  const filterChips = [
    categoryFilter && {
      key: "category",
      label: categories.find((c) => c.id === categoryFilter)?.name ?? "Category",
    },
    tagFilter && {
      key: "tag",
      label: `#${tags.find((t) => t.id === tagFilter)?.name ?? "tag"}`,
    },
    goalFilter && {
      key: "goal",
      label: goals.find((g) => g.id === goalFilter)?.title ?? "Goal",
    },
  ].filter((c): c is { key: string; label: string } => !!c);

  function setFilter(key: string, value: string) {
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    }, { replace: true });
  }

  // Grouping is keyed by attribute so a new grouping dimension is one entry, not a new branch.
  // Buckets are seeded in canonical order so sections do not reshuffle as the filter changes,
  // then empty ones are dropped and the catch-all bucket is pushed to the end.
  // Archived activities leave the grouping and sit together in one last section, closed by default.
  const sections = useMemo<Section[]>(() => {
    const archived = visible
      .filter((a) => a.isArchived)
      .sort((a, b) => a.title.localeCompare(b.title));
    const archivedSection = archived.length
      ? [{ key: ARCHIVED_BUCKET, label: "Archived", items: archived }]
      : [];
    return [...groupSections(visible.filter((a) => !a.isArchived)), ...archivedSection];
  }, [group, visible, goals, categories, tags]);

  function groupSections(visible: Activity[]): Section[] {
    if (group === "none") {
      const items = [...visible].sort((a, b) => a.title.localeCompare(b.title));
      return items.length ? [{ key: "all", label: null, items }] : [];
    }

    const buckets = new Map<string, { label: string; items: Activity[] }>();
    const noneLabel =
      group === "goal" ? "No goal" : group === "tag" ? "No tag" : "No category";

    if (group === "goal") {
      for (const g of goals.filter((g) => g.status !== "closed"))
        buckets.set(g.id, { label: g.title, items: [] });
    } else if (group === "tag") {
      for (const t of tags) buckets.set(t.id, { label: t.name, items: [] });
    } else {
      for (const c of categories) buckets.set(c.id, { label: c.name, items: [] });
    }
    buckets.set(NONE_BUCKET, { label: noneLabel, items: [] });

    for (const a of visible) {
      const keys =
        group === "goal"
          ? a.goals.length
            ? a.goals.map((g) => g.id)
            : [NONE_BUCKET]
          : group === "tag"
            ? a.tags.length
              ? a.tags.map((t) => t.id)
              : [NONE_BUCKET]
            : [a.categoryId ?? NONE_BUCKET];
      for (const key of keys) {
        if (!buckets.has(key)) {
          const label =
            group === "goal"
              ? (a.goals.find((g) => g.id === key)?.title ?? noneLabel)
              : group === "tag"
                ? (a.tags.find((t) => t.id === key)?.name ?? noneLabel)
                : noneLabel;
          buckets.set(key, { label, items: [] });
        }
        buckets.get(key)!.items.push(a);
      }
    }

    const filled = Array.from(buckets.entries())
      .filter(([, b]) => b.items.length > 0)
      .map(([key, b]) => ({
        key,
        label: b.label,
        items: [...b.items].sort((a, b2) => a.title.localeCompare(b2.title)),
      }));

    const catchAll = filled.filter((s) => s.key === NONE_BUCKET);
    return [...filled.filter((s) => s.key !== NONE_BUCKET), ...catchAll];
  }

  const selectedActivities = activities.filter((a) => selected.has(a.id));
  const allVisibleSelected =
    visible.length > 0 && visible.every((a) => selected.has(a.id));

  const hasToolbar = !isLoading && activities.length > 0;
  const searchBox = (
    <div className="relative min-w-0 flex-1">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
        strokeWidth={2}
      />
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder={isWide ? "Search..." : "Search title, category, goal, tag..."}
        className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-9 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring"
      />
      {search && (
        <button
          onClick={() => setSearch("")}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" strokeWidth={2} />
        </button>
      )}
    </div>
  );

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <PageHeader
        title="Activities"
        action={
          selecting ? (
            <button
              onClick={stopSelecting}
              className="flex h-8 items-center rounded-md border border-border px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors"
            >
              Done
            </button>
          ) : (
            <div className="flex items-center gap-1">
              {activities.length > 0 && (
                <button
                  onClick={() => setSelecting(true)}
                  aria-label="Select activities"
                  title="Select activities"
                  className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted transition-colors"
                >
                  <ListChecks className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              )}
              <button
                onClick={openCreate}
                aria-label="New activity"
                className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground hover:bg-muted transition-colors"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={2} />
              </button>
            </div>
          )
        }
      />

      {/* From xl the search and filters are a column of their own, as on Occurrences. */}
      <div className="flex min-h-0 flex-1">
        {hasToolbar && isWide && (
          <aside className="order-last w-[300px] shrink-0 divide-y divide-border overflow-y-auto border-l border-border">
            <div className="flex p-5">{searchBox}</div>
            <section className="flex flex-col gap-2 p-5">
              <h2 className={headingCls}>Filters</h2>
              <Select
                icon={<Shapes className="h-4 w-4" strokeWidth={2} />}
                value={categoryFilter ?? ""}
                onChange={(v) => setFilter("category", v)}
                options={[
                  { value: "", label: "Any category" },
                  ...categories.map((c) => ({ value: c.id, label: c.name })),
                ]}
              />
              <Select
                icon={<Hash className="h-4 w-4" strokeWidth={2} />}
                value={tagFilter ?? ""}
                onChange={(v) => setFilter("tag", v)}
                options={[
                  { value: "", label: "Any tag" },
                  ...tags.map((t) => ({ value: t.id, label: t.name })),
                ]}
              />
              <Select
                icon={<Target className="h-4 w-4" strokeWidth={2} />}
                value={goalFilter ?? ""}
                onChange={(v) => setFilter("goal", v)}
                options={[
                  { value: "", label: "Any goal" },
                  ...goals.map((g) => ({ value: g.id, label: g.title })),
                ]}
              />
            </section>
            <section className="flex flex-col gap-2 p-5">
              <h2 className={headingCls}>Group</h2>
              <Select
                icon={<Layers className="h-4 w-4" strokeWidth={2} />}
                value={group}
                onChange={(v) => chooseGroupBy(v as GroupBy)}
                options={GROUPS.map((g) => ({ value: g.value, label: `Group: ${g.label}` }))}
              />
            </section>
            {(filterChips.length > 0 || search) && (
              <div className="flex justify-end px-6 py-4">
                <button
                  onClick={() => {
                    setSearch("");
                    setParams({}, { replace: true });
                  }}
                  className="text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  Reset filters
                </button>
              </div>
            )}
          </aside>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Toolbar sits outside the scroll area so search and grouping stay reachable. */}
          {hasToolbar && !isWide && (
            <div className="shrink-0 border-b border-border px-4 py-3 md:px-6">
              <div className="mx-auto flex max-w-2xl flex-col gap-2.5">
                <div className="flex items-center gap-2">
                  {searchBox}
                  <select
                    value={group}
                    onChange={(e) => chooseGroupBy(e.target.value as GroupBy)}
                    aria-label="Group by"
                    className="h-9 shrink-0 rounded-md border border-input bg-background px-2.5 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                  >
                    {GROUPS.map(({ value, label }) => (
                      <option key={value} value={value}>
                        Group: {label}
                      </option>
                    ))}
                  </select>
                </div>

                {filterChips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    {filterChips.map((chip) => (
                      <button
                        key={chip.key}
                        onClick={() => setFilter(chip.key, "")}
                        aria-label={`Clear ${chip.key} filter`}
                        className="flex h-7 max-w-[12rem] items-center gap-1 rounded-full border border-border bg-muted px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted/60"
                      >
                        <span className="truncate">{chip.label}</span>
                        <X className="h-3 w-3 shrink-0" strokeWidth={2} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="flex-1 overflow-y-auto px-4 py-4 md:px-6 md:py-6 xl:p-0">
            <div className="mx-auto max-w-2xl xl:max-w-none">
              {isLoading ? (
                <div className="flex justify-center py-16">
                  <span className="h-5 w-5 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                </div>
              ) : activities.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-16 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Layers className="h-6 w-6" strokeWidth={1.5} />
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    No activities yet
                  </p>
                  <button
                    onClick={openCreate}
                    className="flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-xs font-medium text-foreground hover:bg-muted transition-colors"
                  >
                    <Plus className="h-3.5 w-3.5" strokeWidth={2} />
                    New Activity
                  </button>
                </div>
              ) : sections.length === 0 ? (
                <div className="flex flex-col items-center gap-1 py-12 text-center">
                  <p className="text-sm text-foreground">No matches</p>
                  {search.trim() && (
                    <p className="text-xs text-muted-foreground">
                      Nothing matches "{search.trim()}".
                    </p>
                  )}
                </div>
              ) : (
                <div className="flex flex-col gap-4 xl:gap-0 xl:divide-y xl:divide-border">
                  {sections.map((section) => {
                    const isArchived = section.key === ARCHIVED_BUCKET;
                    const isCollapsed = isArchived
                      ? !archivedOpen
                      : collapsed.has(`${group}:${section.key}`);
                    const sectionSelected = section.items.every((a) =>
                      selected.has(a.id),
                    );
                    return (
                      <div key={section.key} className="xl:p-5">
                        {section.label !== null && (
                          <div className="mb-2 flex items-center gap-2 px-1">
                            <button
                              onClick={() =>
                                isArchived
                                  ? setArchivedOpen((o) => !o)
                                  : toggleCollapsed(`${group}:${section.key}`)
                              }
                              aria-expanded={!isCollapsed}
                              className="flex min-w-0 items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground transition-colors hover:text-foreground"
                            >
                              <ChevronDown
                                className={`h-3 w-3 shrink-0 transition-transform ${
                                  isCollapsed ? "-rotate-90" : ""
                                }`}
                                strokeWidth={2.5}
                              />
                              {/* A requirement set can outrun the header, so keep the full text on hover. */}
                              <span className="truncate" title={section.label}>
                                {section.label}
                              </span>
                              <span className="font-normal opacity-60">
                                {section.items.length}
                              </span>
                            </button>
                            {selecting && (
                              <button
                                onClick={() =>
                                  setSelected((prev) => {
                                    const next = new Set(prev);
                                    for (const a of section.items) {
                                      if (sectionSelected) next.delete(a.id);
                                      else next.add(a.id);
                                    }
                                    return next;
                                  })
                                }
                                className="ml-auto shrink-0 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                              >
                                {sectionSelected ? "Clear" : "Select all"}
                              </button>
                            )}
                          </div>
                        )}
                        {!isCollapsed && (
                          <div className="overflow-hidden rounded-lg border border-border">
                            <ul className="divide-y divide-border">
                              {section.items.map((a) => (
                                <ActivityListRow
                                  key={a.id}
                                  activity={a}
                                  selecting={selecting}
                                  selected={selected.has(a.id)}
                                  onToggleSelect={() => toggleSelected(a.id)}
                                  onEdit={() => openEdit(a)}
                                  onDuplicate={() => openDuplicate(a)}
                                  onDelete={() => setDeleting(a)}
                                  onHistory={() => setHistoryFor(a)}
                                  onViewOccurrences={() => navigate(`/occurrences/all?activity=${a.id}`)}
                                  onToggleArchived={() => archiveMutation.mutate(a)}
                                  hiddenGoalId={group === "goal" && !isArchived ? section.key : undefined}
                                  hiddenTagId={group === "tag" && !isArchived ? section.key : undefined}
                                  hideCategory={group === "category" && !isArchived}
                                />
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {selecting && (
            <div className="shrink-0 border-t border-border bg-background px-4 py-2.5 md:px-6">
              <div className="mx-auto flex max-w-2xl items-center xl:max-w-none gap-2">
                <button
                  onClick={() =>
                    setSelected(
                      allVisibleSelected ? new Set() : new Set(visible.map((a) => a.id)),
                    )
                  }
                  className="shrink-0 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  {allVisibleSelected ? "Clear" : "Select all"}
                </button>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {selected.size} selected
                </span>

                <div className="ml-auto flex items-center gap-1">
                  <button
                    onClick={() => setAssignOpen(true)}
                    disabled={selected.size === 0}
                    title="Set goal or category"
                    className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:opacity-50"
                  >
                    <Tags className="h-3.5 w-3.5" strokeWidth={2} />
                    <span className="hidden sm:inline">Assign</span>
                  </button>
                  <button
                    onClick={() => setBulkDeleting(true)}
                    disabled={selected.size === 0}
                    title="Delete selected"
                    className="flex h-8 items-center gap-1.5 rounded-md border border-border px-2.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-destructive disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" strokeWidth={2} />
                    <span className="hidden sm:inline">Delete</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <ActivityHistoryModal
        open={historyFor !== null}
        activity={historyFor}
        onClose={() => setHistoryFor(null)}
      />

      <ActivityModal
        key={editing?.id ?? (duplicating ? `copy-${duplicating.id}` : "new")}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        activity={editing}
        duplicateFrom={duplicating}
        goals={goals}
        categories={categories}
        tags={tags}
      />

      <BulkAssignModal
        key={assignOpen ? "assign-open" : "assign-closed"}
        open={assignOpen}
        onClose={() => setAssignOpen(false)}
        activities={selectedActivities}
        goals={goals}
        categories={categories}
        onApplied={() => setSelected(new Set())}
      />

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => deleting && deleteMutation.mutate(deleting.id)}
        loading={deleteMutation.isPending}
        title="Delete activity?"
        message={`"${deleting?.title ?? ""}" and all of its occurrences will be permanently deleted.`}
      />

      <ConfirmDialog
        open={bulkDeleting}
        onClose={() => setBulkDeleting(false)}
        onConfirm={() => bulkDeleteMutation.mutate()}
        loading={bulkDeleteMutation.isPending}
        title={`Delete ${selected.size} ${selected.size === 1 ? "activity" : "activities"}?`}
        message="The selected activities and all of their occurrences will be permanently deleted."
      />
    </div>
  );
}
