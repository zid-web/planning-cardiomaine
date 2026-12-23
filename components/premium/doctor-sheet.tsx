"use client"

import { lazy, Suspense, useMemo, useState } from "react"
import { CalendarDays, Palmtree, Search } from "lucide-react"
import { DAYS, DOCTOR_METADATA, NURSES } from "@/lib/constants"
import { formatPersonLabel } from "@/lib/doctor-code"
import { doctorHex } from "@/lib/doctor-colors"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import {
  assignmentsOfDoctor, categoryOfRow, doctorSlots, emptyLoad, loadByDoctor, monthRange, rollingMonths, specialtiesOf,
  type SlotState,
} from "@/lib/planning-insights"
import { shortLabel } from "@/lib/planning-periods"
import { isWorkloadStatsDoctor } from "@/lib/scheduler-algo"
import type { DoctorVacation, FullSchedule, ScheduleData } from "@/lib/types"
import { cn } from "@/lib/utils"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { LONG_MONTHS, Loading3D, SHORT_MONTHS, frShort } from "@/components/premium/dashboard-view"
import { DoctorAvatar, Segmented } from "@/components/premium/tilt-card"
import type { LoadRow } from "@/components/premium/load-chart-3d"

const LoadChart3D = lazy(() => import("./load-chart-3d").then((m) => ({ default: m.LoadChart3D })))
const LoadTable = lazy(() => import("./load-chart-3d").then((m) => ({ default: m.LoadTable })))
const LoadLegend = lazy(() => import("./load-chart-3d").then((m) => ({ default: m.LoadLegend })))

export const SLOT_LABEL: Record<SlotState, string> = { libre: "Libre", occupe: "Occupé", repos: "Repos", absent: "Absent" }
export const SLOT_CLASS: Record<SlotState, string> = {
  libre: "border border-teal-600 text-teal-700",
  occupe: "bg-blue-600 text-white",
  repos: "bg-slate-200 text-slate-700",
  absent: "bg-slate-500 text-white",
}

export function statusLabel(code: string): string {
  if ((NURSES as readonly string[]).includes(code)) return "Infirmière"
  const m = DOCTOR_METADATA[code]
  if (!m) return "Intervenant"
  if (m.status === "ch") return "Centre hospitalier"
  return m.is_externe ? "Intervenant externe" : "Cardiologue du service"
}

export function DoctorSheet({
  code, onClose, schedule, fullSchedule, weekKey, weekNumber, currentDate, vacations, isAdmin, onFocusInGrid, onManageVacations,
}: {
  code: string | null
  onClose: () => void
  schedule: ScheduleData
  fullSchedule: FullSchedule
  weekKey: string
  weekNumber: number
  currentDate: Date
  vacations: DoctorVacation[]
  isAdmin: boolean
  onFocusInGrid: (code: string) => void
  onManageVacations: (code: string) => void
}) {
  return (
    <Sheet open={Boolean(code)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent side="right" className="z-[130] w-full gap-0 overflow-y-auto border-slate-200 bg-white p-0 sm:max-w-xl">
        {code && (
          <Body {...{ code, schedule, fullSchedule, weekKey, weekNumber, currentDate, vacations, isAdmin, onFocusInGrid, onManageVacations }} />
        )}
      </SheetContent>
    </Sheet>
  )
}

function Body({
  code, schedule, fullSchedule, weekKey, weekNumber, currentDate, vacations, isAdmin, onFocusInGrid, onManageVacations,
}: Omit<Parameters<typeof DoctorSheet>[0], "code" | "onClose"> & { code: string }) {
  const [mode, setMode] = useState<"3d" | "tableau">("3d")
  const year = currentDate.getFullYear()
  const month = currentDate.getMonth() + 1
  const meta = DOCTOR_METADATA[code]

  const data = useMemo(() => {
    const months = rollingMonths(year, month, 6)
    const perMonth = months.map((m) => {
      const r = monthRange(m.year, m.month)
      return { ...m, all: loadByDoctor(fullSchedule, r.from, r.to) }
    })
    const rows: LoadRow[] = perMonth.map((m) => ({
      id: `${m.year}-${m.month}`,
      label: SHORT_MONTHS[m.month - 1],
      title: `${LONG_MONTHS[m.month - 1]} ${m.year}`,
      load: m.all[code] ?? emptyLoad(),
    }))
    const current = perMonth[perMonth.length - 1].all
    // Moyenne des médecins suivis par les statistiques de charge, présents dans le mois
    const peers = Object.entries(current).filter(([d]) => isWorkloadStatsDoctor(d))
    const average = peers.length ? peers.reduce((s, [, l]) => s + l.total, 0) / peers.length : 0
    const history = assignmentsOfDoctor(
      fullSchedule, code, monthRange(months[0].year, months[0].month).from, monthRange(year, month).to,
    )
    const tasks = new Map<string, number>()
    for (const a of history) {
      const cat = categoryOfRow(a.row)
      if (cat === "consultations" || cat === "examens") {
        const name = shortLabel(a.row)
        tasks.set(name, (tasks.get(name) ?? 0) + 1)
      }
    }
    return {
      rows,
      now: current[code] ?? emptyLoad(),
      average,
      guards: history.filter((a) => ["gardes", "astreintes"].includes(categoryOfRow(a.row) ?? "")).reverse(),
      skills: [...tasks].sort((a, b) => b[1] - a[1]).slice(0, 8),
    }
  }, [fullSchedule, code, year, month])

  const leaves = vacations.filter((v) => v.doctor_id === code).sort((a, b) => b.start_date.localeCompare(a.start_date))
  const compared = isAdmin && isWorkloadStatsDoctor(code) && data.average > 0
  const ratio = compared ? data.now.total / data.average : 0
  const onCall = [
    meta?.can_be_assigned_to_guards && "Gardes",
    meta?.can_be_assigned_to_astreinte && "Astreintes ATL",
    meta?.can_be_assigned_to_nct && "NCT",
  ].filter(Boolean) as string[]

  return (
    <>
      <SheetHeader className="sheet-hero gap-0 p-5 pr-12 text-white">
        <div className="flex items-center gap-4">
          <DoctorAvatar code={code} color={doctorHex(code)} size={64} />
          <div className="min-w-0">
            <SheetTitle className="text-2xl font-bold text-white">{meta?.name ?? formatPersonLabel(code)}</SheetTitle>
            <SheetDescription className="text-sm text-[#cfe1ff]">{statusLabel(code)}</SheetDescription>
            <p className="mt-1 text-sm text-[#cfe1ff]">{specialtiesOf(code).join(", ")}</p>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button size="sm" className="bg-white/15 text-white hover:bg-white/25" onClick={() => onFocusInGrid(code)}>
            <Search className="size-4" /> Voir dans la grille
          </Button>
          <Button size="sm" className="bg-white/15 text-white hover:bg-white/25" onClick={() => onManageVacations(code)}>
            <Palmtree className="size-4" /> Congés
          </Button>
        </div>
      </SheetHeader>

      <div className="space-y-6 p-5">
        <section>
          <h3 className="text-sm font-bold text-slate-900">Disponibilités, semaine {weekNumber}</h3>
          <div className="mt-2 grid grid-cols-7 gap-1.5 text-center text-xs">
            {DAYS.map((d) => {
              const s = doctorSlots(schedule, code, d, dateStrForWeekDay(weekKey, d), vacations)
              return (
                <div key={d} title={s.rows.map(shortLabel).join(", ") || "Rien de prévu"}>
                  <span className="mb-1 block font-medium text-slate-500">{d.charAt(0) + d.slice(1, 3).toLowerCase()}</span>
                  {(["matin", "apm"] as const).map((h) => (
                    <span key={h} className={cn("mb-1 block truncate rounded-md px-0.5 py-1 text-[11px] font-semibold", SLOT_CLASS[s[h]])}>
                      {SLOT_LABEL[s[h]]}
                    </span>
                  ))}
                </div>
              )
            })}
          </div>
          <p className="text-xs text-slate-500">En haut le matin, en bas l&apos;après-midi.</p>
        </section>

        <section>
          <h3 className="text-sm font-bold text-slate-900">Charge de {LONG_MONTHS[month - 1]}</h3>
          <dl className="mt-2 grid grid-cols-5 gap-2">
            {[
              ["Gardes", data.now.gardes], ["Astreintes", data.now.astreintes], ["Consult.", data.now.consultations],
              ["Examens", data.now.examens], ["Week-end", data.now.weekend],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-slate-50 px-2 py-2.5 text-center">
                <dd className="text-2xl font-bold tabular-nums text-slate-900">{v}</dd>
                <dt className="text-[11px] text-slate-600">{k}</dt>
              </div>
            ))}
          </dl>
          {compared && (
            <div className="mt-3">
              <div className="relative h-2.5 rounded-full bg-slate-200">
                <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.min(100, ratio * 50)}%` }} />
                <span className="absolute -top-1 left-1/2 h-4.5 w-0.5 bg-slate-700" />
              </div>
              <p className="mt-1.5 text-xs text-slate-600">
                {data.now.total} créneaux, {Math.abs(Math.round((ratio - 1) * 100))} % {ratio >= 1 ? "au-dessus" : "en dessous"} de la moyenne du service ({Math.round(data.average)}, repère central).
              </p>
            </div>
          )}
        </section>

        <section>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900">Six derniers mois</h3>
            <Segmented label="Affichage" value={mode} onChange={setMode} options={[{ value: "3d", label: "3D" }, { value: "tableau", label: "Tableau" }]} />
          </div>
          <Suspense fallback={<div className="h-64"><Loading3D /></div>}>
            <div className="mt-2"><LoadLegend /></div>
            <div className="h-64">
              {mode === "3d" ? <LoadChart3D rows={data.rows} label="Charge mensuelle en 3D. Mêmes valeurs dans l'affichage Tableau." /> : <LoadTable rows={data.rows} />}
            </div>
          </Suspense>
        </section>

        <section>
          <h3 className="text-sm font-bold text-slate-900">Compétences exercées</h3>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {data.skills.map(([name, n]) => (
              <span key={name} className="rounded-md bg-blue-50 px-2 py-1 font-medium text-blue-800">{name} <span className="tabular-nums opacity-70">{n}</span></span>
            ))}
            {onCall.map((name) => (
              <span key={name} className="rounded-md bg-slate-100 px-2 py-1 font-medium text-slate-700">{name}</span>
            ))}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">D&apos;après les créneaux tenus sur six mois ; en gris, les fonctions ouvertes à cette personne.</p>
        </section>

        <section>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900"><CalendarDays className="size-4" /> Gardes et astreintes</h3>
          <ul className="mt-2 max-h-60 divide-y divide-slate-100 overflow-y-auto text-sm">
            {data.guards.map((g) => (
              <li key={g.date + g.row} className="flex justify-between gap-3 py-1.5">
                <span className="font-medium text-slate-900">{shortLabel(g.row)}</span>
                <span className="text-slate-600">{g.day.charAt(0) + g.day.slice(1).toLowerCase()} {frShort(g.date)}/{g.date.slice(2, 4)}</span>
              </li>
            ))}
            {!data.guards.length && <li className="py-1.5 text-slate-600">Aucune garde ni astreinte sur six mois.</li>}
          </ul>
        </section>

        <section>
          <h3 className="flex items-center gap-1.5 text-sm font-bold text-slate-900"><Palmtree className="size-4" /> Congés et absences</h3>
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {leaves.slice(0, 12).map((v) => (
              <li key={v.id ?? v.start_date} className="flex justify-between gap-3 py-1.5">
                <span className="font-medium text-slate-900">{frShort(v.start_date)}/{v.start_date.slice(2, 4)} au {frShort(v.end_date)}/{v.end_date.slice(2, 4)}</span>
                <span className="truncate text-slate-600">{v.reason}</span>
              </li>
            ))}
            {!leaves.length && <li className="py-1.5 text-slate-600">Aucun congé enregistré.</li>}
          </ul>
        </section>
      </div>
    </>
  )
}
