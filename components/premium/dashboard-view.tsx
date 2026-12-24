"use client"

import { lazy, Suspense, useMemo, useState } from "react"
import { AlertTriangle, CheckCircle2, ChevronRight, Moon, Palmtree, Sparkles } from "lucide-react"
import { DAYS, DOCTOR_METADATA } from "@/lib/constants"
import { byDoctorCode, formatPersonLabel, getCellDisplayAssignees } from "@/lib/doctor-code"
import { doctorHex } from "@/lib/doctor-colors"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import {
  addDaysIso, emptyLoad, loadByDoctor, monthRange, rollingMonths, uncoveredGuards,
  type PlanningConflict,
} from "@/lib/planning-insights"
import { shortLabel } from "@/lib/planning-periods"
import type { DoctorVacation, FullSchedule, ScheduleData } from "@/lib/types"
import { cn } from "@/lib/utils"
import { DoctorAvatar, Segmented, TiltCard } from "@/components/premium/tilt-card"
import type { LoadRow } from "@/components/premium/load-chart-3d"
import type { RoomState } from "@/components/premium/rooms-3d"

const LoadChart3D = lazy(() => import("./load-chart-3d").then((m) => ({ default: m.LoadChart3D })))
const LoadTable = lazy(() => import("./load-chart-3d").then((m) => ({ default: m.LoadTable })))
const LoadLegend = lazy(() => import("./load-chart-3d").then((m) => ({ default: m.LoadLegend })))
const Rooms3D = lazy(() => import("./rooms-3d").then((m) => ({ default: m.Rooms3D })))
const RoomsTable = lazy(() => import("./rooms-3d").then((m) => ({ default: m.RoomsTable })))

export const SHORT_MONTHS = ["Janv", "Févr", "Mars", "Avr", "Mai", "Juin", "Juil", "Août", "Sept", "Oct", "Nov", "Déc"]
export const LONG_MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"]
/** Activités qui correspondent à une salle, dans l'ordre d'affichage. */
const ROOM_ACTIVITIES = [
  "ETT salle 1", "ETT salle 2", "ETT Tessé", "Stress", "EE1", "EE2", "Rythmo", "Coro", "Cs PSS", "Cs Tessée", "RÉEDUCATION", "Visite",
]
const dayLabel = (d: string) => d.charAt(0) + d.slice(1).toLowerCase()

export const Loading3D = () => (
  <div className="flex h-full items-center justify-center text-sm text-slate-500">Chargement de la vue 3D…</div>
)

type Props = {
  schedule: ScheduleData
  fullSchedule: FullSchedule
  weekKey: string
  weekNumber: number
  currentDate: Date
  currentDayIndex: number
  vacations: DoctorVacation[]
  conflicts: PlanningConflict[]
  proposalCount: number
  isAdmin: boolean
  doctorCode: string
  isCellBlocked: (row: string, day: string) => boolean
  onOpenDoctor: (code: string) => void
  onOpenCell: (row: string, day: string) => void
  onOpenGrid: () => void
  onOpenVacations: () => void
}

export function DashboardView(p: Props) {
  const { schedule, fullSchedule, weekKey, currentDate, vacations, conflicts, isAdmin, doctorCode } = p
  const [period, setPeriod] = useState<"semaine" | "mois" | "semestre">("mois")
  const [loadMode, setLoadMode] = useState<"3d" | "tableau">(() =>
    // Téléphone : vingt médecins en 3D y seraient illisibles, le tableau s'ouvre d'abord
    isAdmin && window.innerWidth < 640 ? "tableau" : "3d",
  )
  const [roomMode, setRoomMode] = useState<"3d" | "liste">("3d")
  const [day, setDay] = useState(DAYS[p.currentDayIndex])
  const [half, setHalf] = useState<"Matin" | "Apm">(() => (new Date().getHours() >= 13 ? "Apm" : "Matin"))

  const year = currentDate.getFullYear()
  const month = currentDate.getMonth() + 1

  const loadRows = useMemo<LoadRow[]>(() => {
    // Hors admin : seulement sa propre charge, comme la fenêtre Statistiques
    if (!isAdmin) {
      return rollingMonths(year, month, 6).map(({ year: y, month: m }) => {
        const r = monthRange(y, m)
        return {
          id: `${y}-${m}`,
          label: SHORT_MONTHS[m - 1],
          title: `${LONG_MONTHS[m - 1]} ${y}`,
          load: loadByDoctor(fullSchedule, r.from, r.to)[doctorCode] ?? emptyLoad(),
        }
      })
    }
    const monday = dateStrForWeekDay(weekKey, "LUNDI") ?? ""
    const first = rollingMonths(year, month, 6)[0]
    const range =
      period === "semaine"
        ? { from: monday, to: addDaysIso(monday, 6) }
        : period === "mois"
          ? monthRange(year, month)
          : { from: monthRange(first.year, first.month).from, to: monthRange(year, month).to }
    return Object.entries(loadByDoctor(fullSchedule, range.from, range.to))
      .filter(([d]) => DOCTOR_METADATA[d] && !["CH", "I", "Y"].includes(d))
      .sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]))
      .map(([d, load]) => ({ id: d, label: d, title: `${formatPersonLabel(d)} (${DOCTOR_METADATA[d].name})`, load }))
  }, [fullSchedule, isAdmin, doctorCode, period, weekKey, year, month])

  const toCover = useMemo(() => uncoveredGuards(schedule), [schedule])
  const absences = useMemo(() => {
    const from = dateStrForWeekDay(weekKey, "LUNDI") ?? ""
    const to = addDaysIso(from, 6)
    return vacations.filter((v) => v.start_date <= to && v.end_date >= from).sort((a, b) => byDoctorCode(a.doctor_id, b.doctor_id) || a.start_date.localeCompare(b.start_date))
  }, [vacations, weekKey])

  const rooms = useMemo<RoomState[]>(
    () =>
      ROOM_ACTIVITIES.map((name) => ({ name, row: `${half} - ${name}` }))
        .filter(({ row }) => schedule[row])
        .map(({ name, row }) => {
          const cell = schedule[row]?.[day]
          return {
            row,
            name: name === "RÉEDUCATION" ? "Rééducation" : name,
            doctors: [...new Set(getCellDisplayAssignees(cell))],
            closed: Boolean(cell?.closed) || p.isCellBlocked(row, day),
            conflict: conflicts.find((c) => c.row === row && c.day === day)?.reason ?? null,
          }
        }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [schedule, day, half, conflicts],
  )

  const mine = isAdmin ? null : loadRows[loadRows.length - 1]?.load
  const stats = isAdmin
    ? [
        { icon: Moon, value: toCover.length, label: "gardes à pourvoir", tone: toCover.length ? "warn" : "ok", onClick: p.onOpenGrid },
        { icon: AlertTriangle, value: conflicts.length, label: conflicts.length > 1 ? "conflits détectés" : "conflit détecté", tone: conflicts.length ? "alert" : "ok", onClick: p.onOpenGrid },
        { icon: Sparkles, value: p.proposalCount, label: "propositions à valider", tone: p.proposalCount ? "warn" : "ok", onClick: p.onOpenGrid },
        { icon: Palmtree, value: new Set(absences.map((a) => a.doctor_id)).size, label: "absents cette semaine", tone: "neutral", onClick: p.onOpenVacations },
      ]
    : [
        { icon: Moon, value: mine?.gardes ?? 0, label: "gardes ce mois-ci", tone: "neutral", onClick: undefined },
        { icon: AlertTriangle, value: mine?.astreintes ?? 0, label: "astreintes ce mois-ci", tone: "neutral", onClick: undefined },
        { icon: CheckCircle2, value: mine?.consultations ?? 0, label: "consultations ce mois-ci", tone: "neutral", onClick: undefined },
        { icon: Sparkles, value: mine?.examens ?? 0, label: "examens et actes ce mois-ci", tone: "neutral", onClick: undefined },
      ]

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-4 pb-4">
      <div className="depth-scene grid grid-cols-2 gap-3 lg:grid-cols-4">
        {stats.map((s) => (
          <TiltCard key={s.label} onClick={s.onClick}>
            <span className="flex items-start justify-between gap-2">
              <span className="text-4xl font-bold leading-none tracking-tight text-slate-900 tabular-nums">{s.value}</span>
              <s.icon
                className={cn(
                  "size-5",
                  s.tone === "alert" ? "text-red-600" : s.tone === "warn" ? "text-amber-600" : s.tone === "ok" ? "text-teal-600" : "text-blue-600",
                )}
              />
            </span>
            <span className="mt-2 block text-sm text-slate-600">{s.label}</span>
          </TiltCard>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
        <section className="surface-panel rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-bold text-slate-900">
              {isAdmin ? "Charge par médecin" : "Ma charge sur 6 mois"}
            </h2>
            <div className="flex flex-wrap gap-2">
              {isAdmin && (
                <Segmented
                  label="Période"
                  value={period}
                  onChange={setPeriod}
                  options={[
                    { value: "semaine", label: `Semaine ${p.weekNumber}` },
                    { value: "mois", label: `${LONG_MONTHS[month - 1]}` },
                    { value: "semestre", label: "6 mois" },
                  ]}
                />
              )}
              <Segmented label="Affichage" value={loadMode} onChange={setLoadMode} options={[{ value: "3d", label: "3D" }, { value: "tableau", label: "Tableau" }]} />
            </div>
          </div>
          <Suspense fallback={<div className="h-[380px]"><Loading3D /></div>}>
            <div className="mt-2"><LoadLegend /></div>
            <div className="mt-2 h-[340px] md:h-[400px]">
              {loadRows.length === 0 ? (
                <p className="flex h-full items-center justify-center text-sm text-slate-500">Aucune affectation enregistrée sur cette période.</p>
              ) : loadMode === "3d" ? (
                <LoadChart3D rows={loadRows} onSelect={isAdmin ? p.onOpenDoctor : undefined} label="Charge en 3D. Les mêmes valeurs sont dans l'affichage Tableau." />
              ) : (
                <LoadTable rows={loadRows} onSelect={isAdmin ? p.onOpenDoctor : undefined} />
              )}
            </div>
          </Suspense>
        </section>

        <div className="flex flex-col gap-4">
          <section className="surface-panel rounded-2xl p-4">
            <h2 className="text-base font-bold text-slate-900">À régler en semaine {p.weekNumber}</h2>
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
              {conflicts.map((c) => (
                <AlertItem key={`${c.row}${c.day}${c.doctor}`} tone="alert" title={`${c.doctor} : ${shortLabel(c.row)}, ${dayLabel(c.day)}`} text={c.reason} onClick={() => p.onOpenCell(c.row, c.day)} />
              ))}
              {toCover.map((g) => (
                <AlertItem key={g.row + g.day} tone="warn" title={`${g.row}, ${dayLabel(g.day)}`} text="Aucun médecin affecté" onClick={() => p.onOpenCell(g.row, g.day)} />
              ))}
              {!conflicts.length && !toCover.length && (
                <li className="flex items-center gap-2 py-2 text-sm text-slate-600">
                  <CheckCircle2 className="size-4 text-teal-600" /> Aucun conflit, toutes les gardes sont pourvues.
                </li>
              )}
            </ul>
          </section>
          <section className="surface-panel flex-1 rounded-2xl p-4">
            <h2 className="text-base font-bold text-slate-900">Absents cette semaine</h2>
            <ul className="mt-2 space-y-1.5">
              {absences.map((v) => (
                <li key={v.id ?? `${v.doctor_id}${v.start_date}`} className="flex items-center gap-2.5 text-sm">
                  <DoctorAvatar code={v.doctor_id} color={doctorHex(v.doctor_id)} size={28} />
                  <span className="font-semibold text-slate-900">{DOCTOR_METADATA[v.doctor_id]?.name ?? v.doctor_id}</span>
                  <span className="ml-auto text-xs text-slate-500">
                    {frShort(v.start_date)}{v.end_date !== v.start_date && ` au ${frShort(v.end_date)}`}
                  </span>
                </li>
              ))}
              {!absences.length && <li className="text-sm text-slate-600">Tout le monde est présent.</li>}
            </ul>
          </section>
        </div>
      </div>

      <section className="surface-panel rounded-2xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900">Occupation des salles</h2>
          <div className="flex flex-wrap gap-2">
            <Segmented label="Jour" value={day} onChange={setDay} options={DAYS.slice(0, 5).concat(DAYS.slice(5).includes(day) ? [day] : []).map((d) => ({ value: d, label: dayLabel(d).slice(0, 3) }))} />
            <Segmented label="Demi-journée" value={half} onChange={setHalf} options={[{ value: "Matin", label: "Matin" }, { value: "Apm", label: "Après-midi" }]} />
            <Segmented label="Affichage" value={roomMode} onChange={setRoomMode} options={[{ value: "3d", label: "3D" }, { value: "liste", label: "Liste" }]} />
          </div>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          Occupées : {rooms.filter((r) => r.doctors.length).length}, libres : {rooms.filter((r) => !r.doctors.length && !r.closed).length}, fermées : {rooms.filter((r) => r.closed).length}. Disposition schématique.
        </p>
        <div className="mt-2 h-[340px] md:h-[440px]">
          <Suspense fallback={<Loading3D />}>
            {roomMode === "3d" ? (
              <Rooms3D rooms={rooms} label="Salles en 3D. Le même contenu est dans l'affichage Liste." onSelect={(row) => p.onOpenCell(row, day)} />
            ) : (
              <RoomsTable rooms={rooms} onSelect={(row) => p.onOpenCell(row, day)} />
            )}
          </Suspense>
        </div>
      </section>
    </div>
  )
}

export const frShort = (iso: string) => `${Number(iso.slice(8, 10))}/${iso.slice(5, 7)}`

function AlertItem({ tone, title, text, onClick }: { tone: "alert" | "warn"; title: string; text: string; onClick: () => void }) {
  return (
    <li>
      <button type="button" onClick={onClick} className="group flex w-full items-start gap-2 rounded-lg px-2 py-1.5 text-left hover:bg-slate-100">
        <AlertTriangle className={cn("mt-0.5 size-4 shrink-0", tone === "alert" ? "text-red-600" : "text-amber-600")} />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold text-slate-900">{title}</span>
          <span className="block text-xs text-slate-600">{text}</span>
        </span>
        <ChevronRight className="mt-0.5 size-4 text-slate-400 transition-transform group-hover:translate-x-0.5" />
      </button>
    </li>
  )
}
