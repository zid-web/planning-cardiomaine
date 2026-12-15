/**
 * Coro du **mercredi après-midi** (consigne 12/2026) :
 * - M et W n'y sont **jamais**, sauf les semaines où **O est en congé** ;
 * - O en congé ce mercredi-là → M et W la prennent **à tour de rôle**
 *   (alternance gérée par `applyCoroWOMRotation`, `lib/coro-rotation.ts`).
 *
 * « O en congé » = congé en base (doctor_vacations) ou O présent sur la ligne
 * Congés du planning ce jour-là.
 */
import type { CellData, ScheduleData } from "@/lib/types"

export const WEDNESDAY_APM_CORO_ROW = "Apm - Coro"
export const WEDNESDAY_APM_CORO_STANDBY = ["M", "W"] as const

export function isWednesdayApmCoro(rowKey: string, day: string): boolean {
  return rowKey === WEDNESDAY_APM_CORO_ROW && day === "MERCREDI"
}

/** Motif de refus pour M/W sur la Coro du mercredi après-midi quand O n'est pas en congé, sinon null. */
export function wednesdayApmCoroRefusal(
  doctorId: string,
  rowKey: string,
  day: string,
  oAbsent: boolean,
): string | null {
  if (!isWednesdayApmCoro(rowKey, day)) return null
  if (!(WEDNESDAY_APM_CORO_STANDBY as readonly string[]).includes(doctorId)) return null
  if (oAbsent) return null
  return "M et W ne font la Coro du mercredi après-midi que les semaines où O est en congé (ils se relaient alors)."
}

/**
 * Retire M / W de la Coro du mercredi après-midi quand O n'est pas en congé.
 * Ne touche pas un choix explicite de l'admin (saisie manuelle ou affectation forcée).
 */
export function applyWednesdayApmCoroRule(schedule: ScheduleData, oAbsent: boolean): ScheduleData {
  if (oAbsent) return schedule
  const cell: CellData | undefined = schedule[WEDNESDAY_APM_CORO_ROW]?.MERCREDI
  if (!cell || cell.manualAssignment) return schedule
  const forced = new Set(cell.forced ?? [])
  const value = (cell.value ?? []) as string[]
  const kept = value.filter((d) => forced.has(d) || !(WEDNESDAY_APM_CORO_STANDBY as readonly string[]).includes(d))
  if (kept.length === value.length) return schedule
  return {
    ...schedule,
    [WEDNESDAY_APM_CORO_ROW]: {
      ...schedule[WEDNESDAY_APM_CORO_ROW],
      MERCREDI: { ...cell, value: kept, type: kept.length ? "doctor" : "empty" },
    },
  }
}
