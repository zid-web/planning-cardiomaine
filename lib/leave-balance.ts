/**
 * Compte à rebours des congés (consigne 25/12/2026), par année civile :
 * 8 semaines de congés (9 pour les coronarographistes M, W, O) et 15 jours de congrès /
 * formation. Une semaine = 5 jours ouvrés ; week-ends et jours fériés ne sont pas décomptés.
 */
import { DAYS } from "@/lib/constants"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import { publicHolidayName } from "@/lib/french-calendar"
import type { DoctorVacation, ScheduleData } from "@/lib/types"

/** Médecins concernés (les autres, infirmières et externes n'ont pas de compte). */
export const LEAVE_BALANCE_DOCTORS = ["A", "B", "G", "H", "M", "O", "P", "S", "U", "W", "Z"] as const
const CORO_DOCTORS = ["M", "W", "O"]
export const DAYS_PER_WEEK = 5
export const TRAINING_DAYS_PER_YEAR = 15

export function leaveDaysPerYear(doctor: string): number {
  return (CORO_DOCTORS.includes(doctor) ? 9 : 8) * DAYS_PER_WEEK
}

const isTraining = (reason: string | null | undefined) => /congr|formation/i.test(reason ?? "")
/** Récupération : ni congé ni congrès. */
const isRecovery = (reason: string | null | undefined) => /r[eé]cup/i.test(reason ?? "")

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

export type LeaveBalance = {
  doctor: string
  leave: { allowance: number; taken: number; remaining: number }
  training: { allowance: number; taken: number; remaining: number }
}

/** `weeks` : planning par semaine, pour les médecins inscrits dans la case « Congrès ». */
export function computeLeaveBalances(
  year: number,
  vacations: DoctorVacation[],
  weeks: Record<string, ScheduleData | undefined> = {},
): LeaveBalance[] {
  const congres: Array<{ doctor: string; date: string }> = []
  for (const [weekKey, schedule] of Object.entries(weeks)) {
    for (const day of DAYS) {
      const doctors = schedule?.["Congrès"]?.[day]?.value ?? []
      if (!doctors.length) continue
      const date = dateStrForWeekDay(weekKey, day)
      if (!date || !workingDays(date, date, year).length) continue
      for (const doctor of doctors) congres.push({ doctor, date })
    }
  }

  return LEAVE_BALANCE_DOCTORS.map((doctor) => {
    const training = new Set(congres.filter((c) => c.doctor === doctor).map((c) => c.date))
    const leave = new Set<string>()
    for (const v of vacations) {
      if (v.doctor_id !== doctor || isRecovery(v.reason)) continue
      const target = isTraining(v.reason) ? training : leave
      for (const date of workingDays(v.start_date.slice(0, 10), v.end_date.slice(0, 10), year)) target.add(date)
    }
    // Un jour de congrès n'est pas décompté une seconde fois en congé
    for (const date of training) leave.delete(date)
    const count = (allowance: number, taken: number) => ({ allowance, taken, remaining: allowance - taken })
    return {
      doctor,
      leave: count(leaveDaysPerYear(doctor), leave.size),
      training: count(TRAINING_DAYS_PER_YEAR, training.size),
    }
  })
}

/** 17 → « 3 sem. 2 j » ; négatif → « dépassé de … ». */
export function formatWeeksDays(days: number): string {
  const n = Math.abs(days)
  const w = Math.floor(n / DAYS_PER_WEEK)
  const d = n % DAYS_PER_WEEK
  const text = [w ? `${w} sem.` : "", d || !w ? `${d} j` : ""].filter(Boolean).join(" ")
  return days < 0 ? `dépassé de ${text}` : text
}
