import { useState, type ReactNode } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { BookOpen, CalendarRange, CalendarDays, ChartColumn, GripVertical, Hash, Layers, ListFilter, ListTodo, Plus, Settings, Shapes, Target } from 'lucide-react'
import { DndContext } from '@dnd-kit/core'
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { categoriesApi, goalsApi, listsApi } from '@/lib/api'
import { ICON_MAP } from '@/components/categories/categoryIcons'
import { listLook } from '@/lib/occurrenceView'
import type { OccurrenceList } from '@/lib/types'
import { useListReorder } from '@/lib/useListReorder'
import { ListModal } from '@/components/lists/ListModal'
import { LoomMark } from './LoomMark'

function NavItem({
  to,
  label,
  Icon,
  isActive: forcedActive,
}: {
  to: string
  label: string
  Icon: typeof CalendarRange
  isActive?: boolean
}) {
  return (
    <NavLink to={to} className="block">
      {({ isActive: routerActive }) => {
        const isActive = forcedActive ?? routerActive
        return (
        <span
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
            isActive
              ? 'bg-muted font-semibold text-foreground'
              : 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'
          }`}
        >
          <Icon
            className={`h-[18px] w-[18px] shrink-0 ${isActive ? 'text-primary' : ''}`}
            strokeWidth={2}
          />
          {label}
        </span>
        )
      }}
    </NavLink>
  )
}

function ListLink({ list, active, children }: { list: OccurrenceList; active: boolean; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: list.id })
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`group relative rounded-lg ${isDragging ? 'z-10 bg-background shadow-lg' : ''}`}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={`Drag to reorder ${list.name}`}
        className="absolute inset-y-0 left-0 z-10 flex w-3 cursor-grab touch-none items-center justify-center text-muted-foreground/60 opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 active:cursor-grabbing group-hover:opacity-100"
      >
        <GripVertical className="h-3 w-3" strokeWidth={2} />
      </button>
      <NavLink to={`/occurrences/lists/${list.id}`} draggable={false} className="block">
        <span
          className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors ${
            active
              ? 'bg-muted font-semibold text-foreground'
              : 'font-medium text-muted-foreground hover:bg-muted/60 hover:text-foreground'
          }`}
        >
          <span className="flex h-[18px] w-[18px] shrink-0 items-center justify-center">{children}</span>
          <span className="truncate">{list.name}</span>
        </span>
      </NavLink>
    </li>
  )
}

export function Sidebar() {
  const location = useLocation()
  const navigate = useNavigate()
  const [addOpen, setAddOpen] = useState(false)
  const onOccurrences = location.pathname.startsWith('/occurrences')
  const activeListId = location.pathname.match(/^\/occurrences\/lists\/([^/]+)/)?.[1] ?? null

  const { data: lists = [] } = useQuery({ queryKey: ['lists'], queryFn: listsApi.list })
  const { data: goals = [] } = useQuery({ queryKey: ['goals'], queryFn: () => goalsApi.list() })
  const { data: categories = [] } = useQuery({ queryKey: ['categories'], queryFn: categoriesApi.list })
  const dnd = useListReorder(lists)

  return (
    <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-border bg-background">
      <div className="flex items-center gap-2.5 px-5 py-5">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <LoomMark className="h-4 w-4" />
        </div>
        <span className="text-base font-semibold tracking-tight text-foreground">Loom</span>
      </div>

      <nav className="flex-1 min-h-0 flex flex-col px-3 py-1">
        <ul className="flex flex-col gap-0.5 shrink-0">
          <li><NavItem to="/plan"        label="Daily Plan"  Icon={CalendarRange} /></li>
          <li><NavItem to="/calendar"    label="Calendar"    Icon={CalendarDays} /></li>
          <li><NavItem to="/occurrences/all" label="Occurrences" Icon={ListTodo} isActive={onOccurrences && !activeListId} /></li>
          <li><NavItem to="/goals"       label="Goals"       Icon={Target} /></li>
          <li><NavItem to="/activities"  label="Activities"  Icon={Layers} /></li>
          <li><NavItem to="/categories"  label="Categories"  Icon={Shapes} /></li>
          <li><NavItem to="/tags"        label="Tags"        Icon={Hash} /></li>
          <li><NavItem to="/insights"    label="Insights"    Icon={ChartColumn} /></li>
        </ul>

        <div className="my-2 border-t border-border shrink-0" />

        <div className="flex shrink-0 items-center justify-between pb-1 pl-3 pr-1.5 pt-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Lists</p>
          <button
            onClick={() => setAddOpen(true)}
            aria-label="New list"
            className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <Plus className="h-3.5 w-3.5" strokeWidth={2} />
          </button>
        </div>
        <DndContext {...dnd}>
          <SortableContext items={lists.map((l) => l.id)} strategy={verticalListSortingStrategy}>
            <ul className="[scrollbar-gutter:stable] flex min-h-0 flex-col gap-0.5 overflow-y-auto">
              {lists.map((l) => {
                const look = listLook(l, goals, categories)
                const active = activeListId === l.id
                const Icon = (look?.icon && ICON_MAP[look.icon]) || ListFilter
                return (
                  <ListLink key={l.id} list={l} active={active}>
                    <Icon
                      className="h-[15px] w-[15px]"
                      strokeWidth={2}
                      style={active && look?.color ? { color: look.color } : undefined}
                    />
                  </ListLink>
                )
              })}
            </ul>
          </SortableContext>
        </DndContext>
      </nav>

      <div className="flex flex-col gap-0.5 border-t border-border px-3 py-4">
        <NavItem to="/guide" label="Guide" Icon={BookOpen} />
        <NavItem to="/settings" label="Settings" Icon={Settings} />
      </div>

      <ListModal open={addOpen} onClose={() => setAddOpen(false)} onSaved={(l) => navigate(`/occurrences/lists/${l.id}`)} />
    </aside>
  )
}
