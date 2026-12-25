/**
 * Compte à rebours vers les prochains congés (consigne 25/12/2026).
 * Uniquement les périodes de congés / vacances de `doctor_vacations` : congrès, formations,
 * séminaires, réunions, récupérations et tout autre motif sont écartés.
 */
import { publicHolidayName, SCHOOL_HOLIDAYS_ZONE_B } from "@/lib/french-calendar"
import type { DoctorVacation } from "@/lib/types"

const DAY_MS = 86_400_000
/** Échelle du thermomètre quand aucun congé précédent n'est connu. */
const DEFAULT_WAIT_DAYS = 90

const LEAVE = /\b(conges?|vacances|cp|rtt)\b/
const NOT_LEAVE = /congres|formation|seminaire|reunion|recup|colloque|staff|cours|dpc/

/** Motif vide = congé (saisie par défaut de la rubrique Congés) ; tout motif inconnu est écarté. */
export function isLeaveReason(reason: string | null | undefined): boolean {
  const text = (reason ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
  return !text || (LEAVE.test(text) && !NOT_LEAVE.test(text))
}

export type LeavePeriod = { start: string; end: string }

const toMs = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
const addDays = (iso: string, n: number) => new Date(toMs(iso) + n * DAY_MS).toISOString().slice(0, 10)
export const daysBetween = (from: string, to: string) => Math.round((toMs(to) - toMs(from)) / DAY_MS)

function isDayOff(iso: string): boolean {
  const day = new Date(toMs(iso)).getUTCDay()
  return day === 0 || day === 6 || Boolean(publicHolidayName(iso))
}

/** Congés d'un médecin, dans l'ordre ; deux périodes séparées par un seul week-end n'en font qu'une. */
export function leavePeriods(doctor: string, vacations: DoctorVacation[]): LeavePeriod[] {
  const sorted = vacations
    .filter((v) => v.doctor_id === doctor && isLeaveReason(v.reason))
    .map((v) => ({ start: v.start_date.slice(0, 10), end: v.end_date.slice(0, 10) }))
    .sort((a, b) => a.start.localeCompare(b.start))
  const out: LeavePeriod[] = []
  for (const period of sorted) {
    const last = out[out.length - 1]
    let next = last ? addDays(last.end, 1) : ""
    while (last && next < period.start && isDayOff(next)) next = addDays(next, 1)
    if (last && next >= period.start) last.end = last.end > period.end ? last.end : period.end
    else out.push({ ...period })
  }
  return out
}

const HOLIDAY_LABELS: Record<string, string> = {
  Toussaint: "Vacances de la Toussaint",
  Noël: "Vacances de Noël",
  Hiver: "Vacances d’hiver",
  Printemps: "Vacances de printemps",
  Été: "Vacances d’été",
}

/** Nom tiré du calendrier scolaire (zone B) quand les dates se recoupent, sinon « Congés ». */
export function leaveName({ start, end }: LeavePeriod): string {
  let name = "Congés"
  let best = 0
  for (const h of SCHOOL_HOLIDAYS_ZONE_B) {
    const overlap = daysBetween(start > h.start ? start : h.start, end < h.end ? end : h.end) + 1
    if (overlap > best) {
      best = overlap
      name = HOLIDAY_LABELS[h.name] ?? "Congés"
    }
  }
  return name
}

export type LeaveCountdownState = {
  status: "waiting" | "onLeave" | "none"
  /** Congé en cours ou à venir. */
  period: LeavePeriod | null
  /** Congé suivant, une fois le congé en cours commencé. */
  following: LeavePeriod | null
  daysLeft: number
  /** Durée totale de l'attente, depuis la fin du congé précédent. */
  waitDays: number
  /** Niveau du mercure, 0 → 1 (1 = départ). */
  progress: number
}

export function leaveCountdown(doctor: string, vacations: DoctorVacation[], today: string): LeaveCountdownState {
  const periods = leavePeriods(doctor, vacations)
  const index = periods.findIndex((p) => p.end >= today)
  if (index < 0) return { status: "none", period: null, following: null, daysLeft: 0, waitDays: 0, progress: 0 }

  const period = periods[index]
  if (period.start <= today)
    return { status: "onLeave", period, following: periods[index + 1] ?? null, daysLeft: 0, waitDays: 0, progress: 1 }

  const daysLeft = daysBetween(today, period.start)
  const previous = periods[index - 1]
  const waitDays = previous ? daysBetween(previous.end, period.start) : Math.max(DEFAULT_WAIT_DAYS, daysLeft)
  return { status: "waiting", period, following: null, daysLeft, waitDays, progress: 1 - daysLeft / waitDays }
}

/** Graduations en jours restants, assez espacées pour rester lisibles. */
export function countdownTicks(waitDays: number): number[] {
  const out = [0]
  for (const d of [3, 7, 14, 30, 60, 90, 120, 180, 270, 365])
    if (d <= waitDays && (d - out[out.length - 1]) / waitDays >= 0.13) out.push(d)
  return out
}
