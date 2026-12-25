/**
 * Lignes d'absence du planning. « Congrès » vaut exactement « Congés » (consigne
 * 25/12/2026) : un médecin qui y est inscrit est absent ce jour-là.
 */
import type { ScheduleData } from "@/lib/types"

export const ABSENCE_ROWS = ["Congés", "Vacances", "Congrès"] as const

export function isAbsenceRow(row: string): boolean {
  return (ABSENCE_ROWS as readonly string[]).includes(row)
}

export function absentOnPlanning(schedule: ScheduleData | undefined, day: string): string[] {
  return ABSENCE_ROWS.flatMap((row) => schedule?.[row]?.[day]?.value ?? []).filter(Boolean)
}

export function isAbsentOnPlanning(schedule: ScheduleData | undefined, day: string, doctor: string): boolean {
  return absentOnPlanning(schedule, day).includes(doctor)
}
