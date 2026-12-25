/**
 * Capital annuel de congés (consigne 25/12/2026), par année civile.
 *
 * - Quota individuel de 8 ou 9 semaines, modifiable par l'admin (`settings.leave_quotas`).
 * - Une semaine = 5 jours ouvrés ; week-ends et jours fériés ne sont pas décomptés.
 * - Congés uniquement : congrès, formations, récupérations et autres motifs sont écartés.
 */
import { DAYS } from "@/lib/constants"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import { publicHolidayName } from "@/lib/french-calendar"
import type { DoctorVacation, ScheduleData } from "@/lib/types"

/** Praticiens concernés (les autres, infirmières et externes n'ont pas de compte). */
export const LEAVE_BALANCE_DOCTORS = ["A", "B", "G", "H", "M", "O", "P", "S", "U", "W", "Z"] as const
export const DAYS_PER_WEEK = 5

export const LEAVE_QUOTAS_SETTING_KEY = "leave_quotas"
export const LEAVE_QUOTA_CHOICES = [8, 9] as const
export type LeaveQuota = (typeof LEAVE_QUOTA_CHOICES)[number]
/** `null` = quota à configurer. */
export type LeaveQuotas = Record<string, LeaveQuota | null>

/** Quotas donnés par l'admin le 25/12/2026 ; `settings.leave_quotas` prime. */
const INITIAL_QUOTAS: LeaveQuotas = { A: 8, B: 8, G: 8, H: 8, M: 9, O: 9, P: 8, S: 8, U: 8, W: 9, Z: 8 }

export function isLeaveQuota(value: unknown): value is LeaveQuota {
  return LEAVE_QUOTA_CHOICES.includes(value as LeaveQuota)
}

/** Une valeur enregistrée invalide devient « à configurer », jamais un quota supposé. */
export function parseLeaveQuotas(raw: string | null | undefined): LeaveQuotas {
  if (!raw) return { ...INITIAL_QUOTAS }
  const saved: unknown = JSON.parse(raw)
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) throw new Error("Quotas de congés illisibles")
  const out = { ...INITIAL_QUOTAS }
  for (const [doctor, quota] of Object.entries(saved)) out[doctor] = isLeaveQuota(quota) ? quota : null
  return out
}

const LEAVE = /\b(conges?|vacances|cp|rtt)\b/
const NOT_LEAVE = /congres|formation|seminaire|reunion|recup|colloque|staff|cours|dpc/

/** Motif vide = congé (saisie par défaut de la rubrique Congés) ; tout motif inconnu est écarté. */
export function isLeaveReason(reason: string | null | undefined): boolean {
  const text = (reason ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim()
  return !text || (LEAVE.test(text) && !NOT_LEAVE.test(text))
}

function workingDays(from: string, to: string, year: number): string[] {
  const out: string[] = []
  const start = from > `${year}-01-01` ? from : `${year}-01-01`
  const end = to < `${year}-12-31` ? to : `${year}-12-31`
  for (let t = Date.parse(`${start}T00:00:00Z`); t <= Date.parse(`${end}T00:00:00Z`); t += 86_400_000) {
    const date = new Date(t)
    const iso = date.toISOString().slice(0, 10)
    if (date.getUTCDay() !== 0 && date.getUTCDay() !== 6 && !publicHolidayName(iso)) out.push(iso)
  }
  return out
}

/** Tout est en jours ouvrés. */
export type LeaveCapital = {
  doctor: string
  /** Semaines par an ; `null` = à configurer (capital et solde inconnus). */
  quota: LeaveQuota | null
  capital: number | null
  /** Congés effectués, jour en cours compris. */
  taken: number
  /** Congés enregistrés après aujourd'hui. */
  planned: number
  /** Capital moins congés pris ; négatif si dépassé. */
  remaining: number | null
  /** Part consommée, 0 → 100 et plus. */
  percent: number | null
}

/** `weeks` : planning par semaine ; un jour inscrit en « Congrès » n'est jamais un jour de congé. */
export function computeLeaveCapital(
  year: number,
  today: string,
  vacations: DoctorVacation[],
  quotas: LeaveQuotas,
  weeks: Record<string, ScheduleData | undefined> = {},
): LeaveCapital[] {
  const excluded = new Set<string>()
  for (const [weekKey, schedule] of Object.entries(weeks)) {
    for (const day of DAYS) {
      const doctors = schedule?.["Congrès"]?.[day]?.value ?? []
      if (!doctors.length) continue
      const date = dateStrForWeekDay(weekKey, day)
      for (const doctor of doctors) excluded.add(`${doctor}|${date}`)
    }
  }
  const datesOf = (v: DoctorVacation) => workingDays(v.start_date.slice(0, 10), v.end_date.slice(0, 10), year)
  for (const v of vacations)
    if (!isLeaveReason(v.reason)) for (const date of datesOf(v)) excluded.add(`${v.doctor_id}|${date}`)

  return LEAVE_BALANCE_DOCTORS.map((doctor) => {
    const leave = new Set<string>()
    for (const v of vacations) {
      if (v.doctor_id !== doctor || !isLeaveReason(v.reason)) continue
      for (const date of datesOf(v)) if (!excluded.has(`${doctor}|${date}`)) leave.add(date)
    }
    const taken = [...leave].filter((date) => date <= today).length
    const quota = quotas[doctor] ?? null
    const capital = quota === null ? null : quota * DAYS_PER_WEEK
    return {
      doctor,
      quota,
      capital,
      taken,
      planned: leave.size - taken,
      remaining: capital === null ? null : capital - taken,
      percent: capital === null ? null : (taken / capital) * 100,
    }
  })
}

export function splitWeeks(days: number): { weeks: number; days: number } {
  const n = Math.abs(days)
  return { weeks: Math.floor(n / DAYS_PER_WEEK), days: n % DAYS_PER_WEEK }
}

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`

/** 17 → « 3 semaines + 2 jours ». */
export function formatWeeksDays(total: number): string {
  const { weeks, days } = splitWeeks(total)
  if (!weeks) return plural(days, "jour")
  return days ? `${plural(weeks, "semaine")} + ${plural(days, "jour")}` : plural(weeks, "semaine")
}

/** 37.5 → « 37,5 % ». */
export function formatPercent(value: number): string {
  return `${value.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %`
}
