"use client"

/** Barre latérale, recherche globale, notifications et raccourcis clavier. */
import React, { useEffect, useMemo, useState } from "react"
import { useTheme } from "next-themes"
import {
  Bell, CalendarDays, CalendarRange, ChevronsLeft, ChevronsRight, Gauge, Keyboard, LayoutGrid, Moon, Search, Sun, Users,
  type LucideIcon,
} from "lucide-react"
import { DOCTORS, DOCTOR_METADATA } from "@/lib/constants"
import { doctorHex } from "@/lib/doctor-colors"
import { cn } from "@/lib/utils"
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { CardiomaineMark } from "@/components/brand/cardiomaine-mark"
import { DoctorAvatar } from "@/components/premium/tilt-card"
import { useIsDark } from "@/components/premium/use-display"

export type AppTab = "dashboard" | "today" | "week" | "month" | "all" | "team"

export const APP_TABS: { id: AppTab; label: string; short: string; icon: LucideIcon; key: string }[] = [
  { id: "dashboard", label: "Tableau de bord", short: "Bord", icon: Gauge, key: "B" },
  { id: "today", label: "Aujourd'hui", short: "Jour", icon: Sun, key: "J" },
  { id: "week", label: "Ma semaine", short: "Semaine", icon: CalendarDays, key: "S" },
  { id: "month", label: "Mois", short: "Mois", icon: CalendarRange, key: "M" },
  { id: "all", label: "Planning global", short: "Global", icon: LayoutGrid, key: "G" },
  { id: "team", label: "Équipe", short: "Équipe", icon: Users, key: "E" },
]

export type AppAction = { id: string; label: string; icon: LucideIcon; run: () => void; badge?: number; inSidebar?: boolean }

const COLLAPSED_KEY = "cardiomaine-sidebar-collapsed"

export function AppSidebar({ tab, onTab, actions, onSearch }: {
  tab: AppTab
  onTab: (t: AppTab) => void
  actions: AppAction[]
  onSearch: () => void
}) {
  const [collapsed, setCollapsed] = useState(true)
  // Lu après le montage : le serveur ne connaît pas ce réglage
  useEffect(() => {
    const saved = localStorage.getItem(COLLAPSED_KEY)
    setCollapsed(saved ? saved === "1" : window.innerWidth < 1280)
  }, [])
  const dark = useIsDark()
  const { setTheme } = useTheme()
  const item = (props: { icon: LucideIcon; label: string; active?: boolean; badge?: number; hint?: string; onClick: () => void }) => (
    <button
      type="button"
      onClick={props.onClick}
      title={collapsed ? props.label : undefined}
      aria-label={props.label}
      aria-current={props.active ? "page" : undefined}
      className={cn("nav-item", props.active && "nav-item-active", collapsed && "justify-center px-0")}
    >
      <props.icon className="size-[18px] shrink-0" />
      {!collapsed && <span className="flex-1 truncate text-left">{props.label}</span>}
      {!collapsed && props.hint && <kbd className="text-[11px] opacity-50">{props.hint}</kbd>}
      {Boolean(props.badge) && (
        <span className={cn("rounded-full bg-amber-400 px-1.5 text-[10px] font-bold text-slate-950", collapsed && "absolute -right-0.5 -top-0.5")}>{props.badge}</span>
      )}
    </button>
  )
  return (
    <aside className={cn("app-sidebar hidden h-full shrink-0 flex-col gap-1 p-2.5 transition-[width] duration-200 md:flex", collapsed ? "w-[60px]" : "w-56")}>
      <div className={cn("mb-2 flex items-center gap-2.5 px-1 py-1.5", collapsed && "justify-center px-0")}>
        <span className="rounded-lg bg-[#fff] p-1"><CardiomaineMark size={24} tight /></span>
        {!collapsed && <span className="text-[15px] font-bold tracking-tight text-white">Cardiomaine</span>}
      </div>
      {item({ icon: Search, label: "Rechercher", hint: "Ctrl K", onClick: onSearch })}
      <div className="my-1.5 h-px bg-white/10" />
      <nav aria-label="Vues" className="flex flex-col gap-1">
        {APP_TABS.map((t) => (
          <React.Fragment key={t.id}>{item({ icon: t.icon, label: t.label, hint: t.key, active: tab === t.id, onClick: () => onTab(t.id) })}</React.Fragment>
        ))}
      </nav>
      <div className="my-1.5 h-px bg-white/10" />
      <div className="scrollbar-none flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto">
        {actions.filter((a) => a.inSidebar).map((a) => (
          <React.Fragment key={a.id}>{item({ icon: a.icon, label: a.label, badge: a.badge, onClick: a.run })}</React.Fragment>
        ))}
      </div>
      {item({ icon: dark ? Sun : Moon, label: dark ? "Mode clair" : "Mode sombre", onClick: () => setTheme(dark ? "light" : "dark") })}
      {item({
        icon: collapsed ? ChevronsRight : ChevronsLeft,
        label: collapsed ? "Déplier le menu" : "Replier le menu",
        onClick: () => {
          setCollapsed(!collapsed)
          localStorage.setItem(COLLAPSED_KEY, collapsed ? "0" : "1")
        },
      })}
    </aside>
  )
}

export function MobileNav({ tab, onTab }: { tab: AppTab; onTab: (t: AppTab) => void }) {
  return (
    <nav aria-label="Vues" className="app-sidebar safe-area-pb relative z-[45] shrink-0 px-1.5 pt-1.5 md:hidden">
      <div className="mx-auto grid max-w-lg grid-cols-6 gap-1">
        {APP_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            aria-current={tab === t.id ? "page" : undefined}
            data-testid={t.id === "all" ? "nav-global" : undefined}
            onClick={() => onTab(t.id)}
            className={cn("nav-item min-h-12 flex-col justify-center gap-0.5 px-0 py-1 text-[11px]", tab === t.id && "nav-item-active")}
          >
            <t.icon className="size-5" />
            {t.short}
          </button>
        ))}
      </div>
    </nav>
  )
}

/** « S12 », « semaine 12 » ou « 28/12 » : date à afficher, sinon null. */
export function parseGoTo(query: string, from: Date): { label: string; date: Date } | null {
  const q = query.trim().toLowerCase()
  const w = /^(?:s|sem|semaine)\s*(\d{1,2})$/.exec(q)
  if (w) {
    const week = Number(w[1])
    if (week < 1 || week > 53) return null
    const year = from.getFullYear()
    const jan4 = new Date(year, 0, 4, 12)
    const date = new Date(year, 0, 4 - ((jan4.getDay() + 6) % 7) + (week - 1) * 7, 12)
    return { label: `Aller à la semaine ${week} (${year})`, date }
  }
  const d = /^(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?$/.exec(q)
  if (!d) return null
  const year = d[3] ? Number(d[3]) + (d[3].length === 2 ? 2000 : 0) : from.getFullYear()
  const date = new Date(year, Number(d[2]) - 1, Number(d[1]), 12)
  if (date.getMonth() !== Number(d[2]) - 1) return null
  return { label: `Aller au ${date.toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}`, date }
}

export function CommandPalette({ open, onOpenChange, currentDate, onTab, onDate, onDoctor, onActivity, activities, actions }: {
  open: boolean
  onOpenChange: (o: boolean) => void
  currentDate: Date
  onTab: (t: AppTab) => void
  onDate: (d: Date) => void
  onDoctor: (code: string) => void
  onActivity: (row: string) => void
  activities: string[]
  actions: AppAction[]
}) {
  const [query, setQuery] = useState("")
  const goTo = useMemo(() => parseGoTo(query, currentDate), [query, currentDate])
  const pick = (fn: () => void) => () => {
    onOpenChange(false)
    setQuery("")
    fn()
  }
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange} title="Recherche" description="Médecin, activité, semaine, date ou action" className="glass-panel sm:max-w-xl" showCloseButton={false}>
      <CommandInput value={query} onValueChange={setQuery} placeholder="Médecin, activité, « S12 », « 28/12 », action…" />
      <CommandList className="max-h-[60vh]">
        <CommandEmpty>Aucun résultat.</CommandEmpty>
        {goTo && (
          <CommandGroup heading="Date">
            <CommandItem value={`date ${query}`} keywords={[query]} onSelect={pick(() => onDate(goTo.date))}><CalendarDays />{goTo.label}</CommandItem>
          </CommandGroup>
        )}
        <CommandGroup heading="Équipe">
          {DOCTORS.filter((d) => d !== "I" && d !== "Y").map((d) => (
            <CommandItem key={d} value={`medecin ${d}`} keywords={[d, DOCTOR_METADATA[d]?.name ?? ""]} onSelect={pick(() => onDoctor(d))}>
              <DoctorAvatar code={d} color={doctorHex(d)} size={24} />
              {DOCTOR_METADATA[d]?.name ?? d}
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Vues">
          {APP_TABS.map((t) => (
            <CommandItem key={t.id} value={`vue ${t.label}`} onSelect={pick(() => onTab(t.id))}>
              <t.icon />{t.label}<kbd className="ml-auto text-xs opacity-60">{t.key}</kbd>
            </CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Actions">
          {actions.map((a) => (
            <CommandItem key={a.id} value={`action ${a.label}`} onSelect={pick(a.run)}><a.icon />{a.label}</CommandItem>
          ))}
        </CommandGroup>
        <CommandGroup heading="Activités">
          {activities.map((row) => (
            <CommandItem key={row} value={`activite ${row}`} onSelect={pick(() => onActivity(row))}><LayoutGrid />{row}</CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}

export type AppNotification = { id: string; title: string; text: string; tone: "alert" | "warn" | "info"; run: () => void }

export function NotificationsBell({ items }: { items: AppNotification[] }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={items.length ? `Notifications : ${items.length}` : "Notifications"}
          className="relative flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500"
        >
          <Bell className="size-4" />
          {items.length > 0 && (
            <span className={cn("absolute -right-1 -top-1 min-w-4 rounded-full px-1 text-center text-[10px] font-bold leading-4", items.some((i) => i.tone === "alert") ? "bg-red-600 text-white" : "bg-amber-400 text-slate-950")}>
              {items.length}
            </span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="glass-panel z-[120] w-80 p-1.5">
        <p className="px-2 py-1.5 text-sm font-bold text-slate-900">Notifications</p>
        {items.map((n) => (
          <button
            key={n.id}
            type="button"
            onClick={() => {
              setOpen(false)
              n.run()
            }}
            className="flex w-full items-start gap-2.5 rounded-lg px-2 py-2 text-left hover:bg-slate-100"
          >
            <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.tone === "alert" ? "bg-red-600" : n.tone === "warn" ? "bg-amber-500" : "bg-blue-600")} />
            <span>
              <span className="block text-sm font-semibold text-slate-900">{n.title}</span>
              <span className="block text-xs text-slate-600">{n.text}</span>
            </span>
          </button>
        ))}
        {!items.length && <p className="px-2 pb-2 text-sm text-slate-600">Rien à signaler cette semaine.</p>}
      </PopoverContent>
    </Popover>
  )
}

const SHORTCUTS: [string, string][] = [
  ["Ctrl K", "Rechercher"],
  ...APP_TABS.map((t): [string, string] => [t.key, t.label]),
  ["← →", "Semaine précédente ou suivante"],
  ["T", "Revenir à la semaine actuelle"],
  ["Échap", "Annuler un déplacement"],
  ["?", "Afficher ces raccourcis"],
]

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="glass-panel sm:max-w-sm">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2"><Keyboard className="size-5" /> Raccourcis clavier</DialogTitle>
          <DialogDescription>Actifs partout, sauf pendant une saisie.</DialogDescription>
        </DialogHeader>
        <dl className="space-y-1.5 text-sm">
          {SHORTCUTS.map(([k, label]) => (
            <div key={k} className="flex justify-between gap-4">
              <dt className="text-slate-700">{label}</dt>
              <dd><kbd className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 text-xs font-semibold text-slate-700">{k}</kbd></dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  )
}

/** Raccourcis globaux : inactifs pendant une saisie ou quand une fenêtre est ouverte. */
export function useAppShortcuts(h: {
  onSearch: () => void
  onHelp: () => void
  onTab: (t: AppTab) => void
  onShift: (delta: -1 | 1) => void
  onToday: () => void
  onEscape: () => void
}) {
  const ref = React.useRef(h)
  useEffect(() => {
    ref.current = h
  })
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const c = ref.current
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault()
        c.onSearch()
        return
      }
      if (e.key === "Escape") return c.onEscape()
      if (e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
      const el = e.target as HTMLElement | null
      if (el?.closest("input, textarea, select, [contenteditable=true], [role=radiogroup], [role=menu]")) return
      if (document.querySelector("[role=dialog], [data-app-modal]")) return
      const tab = APP_TABS.find((t) => t.key.toLowerCase() === e.key.toLowerCase())
      if (tab) c.onTab(tab.id)
      else if (e.key === "ArrowLeft") c.onShift(-1)
      else if (e.key === "ArrowRight") c.onShift(1)
      else if (e.key.toLowerCase() === "t") c.onToday()
      else if (e.key === "?") c.onHelp()
      else return
      e.preventDefault()
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [])
}
