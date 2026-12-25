/**
 * EE du **mardi après-midi, semaines paires** : Val tient EE1 **et** EE2 (miroir
 * `ensureValOnBothEeRooms`) et le **Dr V** y est proposé **par défaut** en binôme.
 *
 * Proposition systématique mais échangeable (consigne 25/12/2026) :
 * - tout autre médecin peut être saisi à sa place, et il est conservé ;
 * - V retiré d'une case à la main n'y revient pas ;
 * - V placé à la main sur une autre vacation de l'après-midi n'est pas reposé en EE ;
 * - V en congé / congrès → pas de proposition, binôme habituel.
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

function withValue(cell: CellData, value: string[]): CellData {
  return { ...cell, value, type: value.length ? "doctor" : "empty" }
}

/**
 * Propose V sur EE1 + EE2 le mardi après-midi des semaines paires, à la place d'un binôme
 * seulement proposé par « Générer ». Un médecin saisi ou validé n'est jamais retiré.
 */
export function applyTuesdayEeVRule(schedule: ScheduleData, weekKey: string, vAbsent: boolean): ScheduleData {
  if (!weekKey || !isEvenIsoWeek(weekKey) || vAbsent) return schedule
  // V choisi à la main (ou validé) sur une autre vacation de l'après-midi : il y reste
  const busyElsewhere = Object.keys(schedule).some((row) => {
    if (!row.startsWith("Apm - ") || isTuesdayEeRow(row)) return false
    const cell = schedule[row]?.[DAY]
    if (!cell?.value?.includes(TUESDAY_EE_DOCTOR)) return false
    return cell.status !== "pending" || Boolean(cell.manualAssignment) || Boolean(cell.forced?.includes(TUESDAY_EE_DOCTOR))
  })
  if (busyElsewhere) return schedule
  let next = schedule
  let placed = false

  for (const row of TUESDAY_EE_ROWS) {
    const cell = next[row]?.[DAY]
    if (!cell || cell.manualAssignment || cell.manuallyCleared) continue
    if (cell.removedDoctors?.includes(TUESDAY_EE_DOCTOR)) continue
    const value = (cell.value ?? []) as string[]
    const others = value.filter((d) => isListedDoctor(d) && !isNurse(d) && d !== TUESDAY_EE_DOCTOR)
    // Autre médecin validé ou forcé : échange conservé
    if (others.length && (cell.status !== "pending" || others.some((d) => cell.forced?.includes(d)))) continue
    placed = true
    if (value.includes(TUESDAY_EE_DOCTOR) && !others.length) continue
    const kept = value.filter((d) => !others.includes(d))
    if (!kept.includes(TUESDAY_EE_DOCTOR)) kept.push(TUESDAY_EE_DOCTOR)
    next = {
      ...next,
      [row]: {
        ...next[row],
        [DAY]: { ...withValue(cell, kept), status: cell.status === "pending" ? "pending" : "validated" },
      },
    }
  }
  if (!placed) return next

  // V en EE : ses propositions sur d'autres vacations de l'après-midi sont retirées
  for (const row of Object.keys(next)) {
    if (!row.startsWith("Apm - ") || isTuesdayEeRow(row)) continue
    const cell = next[row]?.[DAY]
    if (!cell?.value?.includes(TUESDAY_EE_DOCTOR)) continue
    next = {
      ...next,
      [row]: { ...next[row], [DAY]: withValue(cell, cell.value.filter((d) => d !== TUESDAY_EE_DOCTOR)) },
    }
  }
  return next
}
