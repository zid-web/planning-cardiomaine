/**
 * EE du **mardi après-midi, semaines paires** (consigne 12/2026) :
 * Val tient EE1 **et** EE2 (miroir `ensureValOnBothEeRooms`) en binôme avec le
 * **Dr V**, le même médecin sur les deux salles.
 *
 * - Aucun autre médecin n'y est proposé tant que V est disponible.
 * - V n'est proposé sur aucune autre vacation de ce mardi après-midi.
 * - V en congé ce jour-là → règle levée, binôme habituel (solveur / préférences).
 * - Saisie manuelle et affectation forcée de l'admin : jamais touchées.
 */
import { isNurse } from "@/lib/nurse-rules"
import { isListedDoctor } from "@/lib/doctor-code"
import { isoWeekKeyOfDate } from "@/lib/atl-night-calendar"
import type { CellData, ScheduleData } from "@/lib/types"

export const TUESDAY_EE_DOCTOR = "V"
export const TUESDAY_EE_ROWS = ["Apm - EE1", "Apm - EE2"] as const
const DAY = "MARDI"

export function isEvenIsoWeek(weekKey: string): boolean {
  const n = Number.parseInt(weekKey.split("-W")[1] || "1", 10)
  return n % 2 === 0
}

function isTuesdayEeRow(rowKey: string): boolean {
  return (TUESDAY_EE_ROWS as readonly string[]).includes(rowKey)
}

/**
 * Motif de refus (ou null) pour la règle « mardi am semaine paire : EE = Val + V ».
 * `dateStr` = date ISO du jour, `vAbsent` = V en congé / indisponible ce jour-là.
 */
export function tuesdayEeVRefusal(
  doctorId: string,
  rowKey: string,
  day: string,
  dateStr: string,
  vAbsent: boolean,
): string | null {
  if (day !== DAY || vAbsent || isNurse(doctorId)) return null
  if (!rowKey.startsWith("Apm - ")) return null
  if (!isEvenIsoWeek(isoWeekKeyOfDate(dateStr))) return null
  if (isTuesdayEeRow(rowKey)) {
    if (doctorId === TUESDAY_EE_DOCTOR) return null
    return "Le mardi après-midi des semaines paires, EE1 et EE2 sont tenues par Val avec le Dr V."
  }
  if (doctorId === TUESDAY_EE_DOCTOR) {
    return "Le mardi après-midi des semaines paires, V est en EE1 + EE2 avec Val."
  }
  return null
}

function withValue(cell: CellData, value: string[]): CellData {
  return { ...cell, value, type: value.length ? "doctor" : "empty" }
}

/**
 * Pose V sur EE1 + EE2 le mardi après-midi des semaines paires et l'en retire
 * ailleurs ce même après-midi. Les autres médecins proposés sur EE sont retirés.
 */
export function applyTuesdayEeVRule(schedule: ScheduleData, weekKey: string, vAbsent: boolean): ScheduleData {
  if (!weekKey || !isEvenIsoWeek(weekKey) || vAbsent) return schedule
  let next = schedule

  for (const row of TUESDAY_EE_ROWS) {
    const cell = next[row]?.[DAY]
    if (!cell || cell.manualAssignment || cell.manuallyCleared) continue
    const forced = new Set(cell.forced ?? [])
    const value = (cell.value ?? []) as string[]
    const kept = value.filter(
      (d) => isNurse(d) || forced.has(d) || d === TUESDAY_EE_DOCTOR || !isListedDoctor(d),
    )
    if (!kept.includes(TUESDAY_EE_DOCTOR)) kept.push(TUESDAY_EE_DOCTOR)
    next = {
      ...next,
      [row]: {
        ...next[row],
        [DAY]: {
          ...withValue(cell, kept),
          status: cell.status === "pending" ? "pending" : "validated",
        },
      },
    }
  }

  for (const row of Object.keys(next)) {
    if (!row.startsWith("Apm - ") || isTuesdayEeRow(row)) continue
    const cell = next[row]?.[DAY]
    if (!cell || cell.manualAssignment) continue
    const value = (cell.value ?? []) as string[]
    if (!value.includes(TUESDAY_EE_DOCTOR) || (cell.forced ?? []).includes(TUESDAY_EE_DOCTOR)) continue
    next = {
      ...next,
      [row]: { ...next[row], [DAY]: withValue(cell, value.filter((d) => d !== TUESDAY_EE_DOCTOR)) },
    }
  }
  return next
}
