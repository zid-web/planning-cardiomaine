/**
 * Indicateurs du planning (tableau de bord, fiches médecins, vue Mois) : lecture seule,
 * calculés à partir des semaines enregistrées. Aucun effet sur le planning ni le solveur.
 */
import { DAYS, SPECIALTIES } from "@/lib/constants"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import { detectConflict } from "@/lib/assignment-validation"
import { dayNameOfDate, isoWeekKeyOfDate } from "@/lib/atl-night-calendar"
import { ASTREINTE_ROWS, GARDE_ROWS } from "@/lib/equity-tracking-rows"
import { getCellDisplayAssignees, isListedDoctor } from "@/lib/doctor-code"
import { isNonBlockingRow, isWeekendDay } from "@/lib/slot-blocking"
import { offSiteSlotOf } from "@/lib/off-site-slots"
import { WORKLOAD_STATS_EXCLUDED_ROWS } from "@/lib/scheduler-algo"
import type { DoctorVacation, FullSchedule, ScheduleData } from "@/lib/types"

export type LoadCategory = "examens" | "consultations" | "astreintes" | "gardes"

/** Ordre d'affichage fixe (en 3D : du fond vers l'avant, les plus grandes valeurs derrière). */
export const LOAD_CATEGORIES: { id: LoadCategory; label: string; light: string; dark: string }[] = [
  { id: "examens", label: "Examens et actes", light: "#0d9488", dark: "#0fa595" },
  { id: "consultations", label: "Consultations", light: "#2563eb", dark: "#3b82f6" },
  { id: "astreintes", label: "Astreintes", light: "#d97706", dark: "#d97706" },
  { id: "gardes", label: "Gardes", light: "#7c3aed", dark: "#8b5cf6" },
]

/** Catégorie de charge d'une ligne ; null pour les absences, repos et notes. */
export function categoryOfRow(row: string): LoadCategory | null {
  if (WORKLOAD_STATS_EXCLUDED_ROWS.has(row)) return null
  if (GARDE_ROWS.has(row)) return "gardes"
  if (ASTREINTE_ROWS.has(row)) return "astreintes"
  if (/ - Cs /.test(row)) return "consultations"
  return "examens"
}

export type LoadCounts = Record<LoadCategory, number> & { total: number; weekend: number }

export function emptyLoad(): LoadCounts {
  return { gardes: 0, astreintes: 0, consultations: 0, examens: 0, total: 0, weekend: 0 }
}

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

export function monthRange(year: number, month: number): { from: string; to: string } {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const mm = String(month).padStart(2, "0")
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, "0")}` }
}

/** Mois glissants se terminant au mois donné, du plus ancien au plus récent. */
export function rollingMonths(year: number, month: number, count: number): { year: number; month: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(year, month - 1 - (count - 1 - i), 1))
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 }
  })
}

export type Assignment = { date: string; day: string; weekKey: string; row: string; doctor: string }

/** Parcourt les affectations (une par médecin et par case) entre deux dates incluses. */
export function forEachAssignment(
  full: FullSchedule,
  from: string,
  to: string,
  visit: (a: Assignment) => void,
): void {
  for (let date = from; date <= to; date = addDaysIso(date, 1)) {
    const weekKey = isoWeekKeyOfDate(date)
    const day = dayNameOfDate(date)
    const week = weekKey && day ? full[weekKey] : null
    if (!week || !weekKey || !day) continue
    for (const [row, days] of Object.entries(week)) {
      const values = days?.[day]?.value
      if (!Array.isArray(values)) continue
      for (const doctor of new Set(values)) if (doctor) visit({ date, day, weekKey, row, doctor })
    }
  }
}

export function loadByDoctor(full: FullSchedule, from: string, to: string): Record<string, LoadCounts> {
  const out: Record<string, LoadCounts> = {}
  forEachAssignment(full, from, to, ({ doctor, row, day }) => {
    const cat = categoryOfRow(row)
    if (!cat || !isListedDoctor(doctor)) return
    const c = (out[doctor] ??= emptyLoad())
    c[cat] += 1
    c.total += 1
    if (isWeekendDay(day) && (cat === "gardes" || cat === "astreintes")) c.weekend += 1
  })
  return out
}

export function assignmentsOfDoctor(full: FullSchedule, doctor: string, from: string, to: string): Assignment[] {
  const out: Assignment[] = []
  forEachAssignment(full, from, to, (a) => {
    if (a.doctor === doctor) out.push(a)
  })
  return out
}

export type SlotState = "occupe" | "libre" | "repos" | "absent"

/** Disponibilité matin / après-midi d'un médecin, un jour de la semaine affichée. */
export function doctorSlots(
  schedule: ScheduleData,
  doctor: string,
  day: string,
  date: string | null,
  vacations: DoctorVacation[],
): { matin: SlotState; apm: SlotState; rows: string[] } {
  const rows = Object.keys(schedule).filter(
    (r) => r !== "Notes du jour" && (schedule[r]?.[day]?.value ?? []).includes(doctor),
  )
  const onLeave =
    rows.includes("Congés") ||
    rows.includes("Congrès") ||
    Boolean(date && vacations.some((v) => v.doctor_id === doctor && v.start_date <= date && date <= v.end_date))
  if (onLeave) return { matin: "absent", apm: "absent", rows }
  const state = (half: "matin" | "apm"): SlotState => {
    const busy = rows.some((r) => {
      if (isNonBlockingRow(r) || r.startsWith("Astreintes") || r.startsWith("1/2")) return false
      if (r.startsWith("Hors site")) {
        const slot = offSiteSlotOf(schedule, r, day) || "day"
        return slot === "day" || slot === half
      }
      return half === "matin"
        ? r.startsWith("Matin - ") || r === "Garde Matin"
        : r.startsWith("Apm - ") || r === "Garde Midi"
    })
    if (busy) return "occupe"
    return rows.includes(half === "matin" ? "1/2 journée off Matin" : "1/2 journée off Après-midi") ? "repos" : "libre"
  }
  return { matin: state("matin"), apm: state("apm"), rows }
}

export type PlanningConflict = { row: string; day: string; doctor: string; reason: string }

/** Conflits de la semaine : règles d'affectation (`computeRuleConflicts`) et congés. */
export function listConflicts(
  schedule: ScheduleData,
  weekKey: string,
  vacations: DoctorVacation[],
  ruleConflicts: Map<string, string>,
): PlanningConflict[] {
  const out: PlanningConflict[] = []
  for (const [row, days] of Object.entries(schedule)) {
    for (const day of DAYS) {
      const date = dateStrForWeekDay(weekKey, day)
      if (!date) continue
      for (const doctor of new Set(getCellDisplayAssignees(days?.[day]))) {
        if (!isListedDoctor(doctor)) continue
        const leave = detectConflict(doctor, date, row, vacations)
        const reason = leave.hasConflict ? leave.message || "En congés ce jour" : ruleConflicts.get(`${row}||${day}||${doctor}`)
        if (reason) out.push({ row, day, doctor, reason })
      }
    }
  }
  return out.sort((a, b) => DAYS.indexOf(a.day) - DAYS.indexOf(b.day))
}

/** Gardes de la semaine sans médecin (l'interne seul ne suffit pas ; case fermée ignorée). */
export function uncoveredGuards(schedule: ScheduleData): { row: string; day: string }[] {
  const out: { row: string; day: string }[] = []
  for (const row of GARDE_ROWS) {
    for (const day of DAYS) {
      const cell = schedule[row]?.[day]
      if (cell?.closed) continue
      if (!getCellDisplayAssignees(cell).some((d) => d !== "I")) out.push({ row, day })
    }
  }
  return out
}

const SPECIALTY_LABELS: Record<string, string> = {
  echo: "Échocardiographie",
  coro: "Coronarographie",
  rythmo: "Rythmologie",
  general: "Cardiologie générale",
}

export function specialtiesOf(doctor: string): string[] {
  return Object.entries(SPECIALTIES)
    .filter(([, docs]) => docs.includes(doctor))
    .map(([k]) => SPECIALTY_LABELS[k] ?? k)
}
