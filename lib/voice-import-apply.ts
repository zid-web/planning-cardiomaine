/**
 * Consigne vocale / PDF / CSV importés : les cases modifiées deviennent des **saisies de
 * l'admin** (consigne 21/12/2026 — chaque consigne doit être exécutée dans l'app et le solveur).
 *
 * - case remplie → `validated` + `manualAssignment` : prioritaire sur les remplissages
 *   automatiques et transmise au solveur comme affectation fixe (« Générer » la respecte) ;
 * - médecin ajouté qu'une règle refuserait (créneau déjà pris, congé…) → ajouté à `forced`
 *   pour que les règles automatiques ne le retirent pas, avec un avertissement explicite ;
 * - case fermée → jamais remplie : elle est grisée, le médecin y serait invisible et bloqué ;
 * - case vidée par la consigne → `manuallyCleared` : les règles ne la re-remplissent pas.
 */
import { DAYS } from "@/lib/constants"
import { noteRemovedDoctors } from "@/lib/cleared-cells"
import { closedSlotReason, isCellTemporarilyClosed, isSlotClosed, TEMPORARILY_CLOSED_REASON } from "@/lib/closed-slots"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import type { CellData, DoctorVacation, ScheduleData } from "@/lib/types"

export type ImportFinalizeResult = { schedule: ScheduleData; warnings: string[]; changedCells: number }

const sameList = (a: readonly string[] = [], b: readonly string[] = []) =>
  a.length === b.length && a.every((v, i) => v === b[i])

export function finalizeImportedCells(
  before: ScheduleData,
  after: ScheduleData,
  weekKey: string,
  vacations: DoctorVacation[] = [],
): ImportFinalizeResult {
  let next = after
  const warnings: string[] = []
  let changedCells = 0
  for (const [row, days] of Object.entries(after)) {
    if (row === "Notes du jour") continue
    for (const day of DAYS) {
      const cell = days?.[day]
      if (!cell) continue
      const prev = before[row]?.[day]
      const value = (cell.value ?? []) as string[]
      if (sameList(prev?.value as string[] | undefined, value)) continue
      const newcomers = value.filter((d) => !((prev?.value ?? []) as string[]).includes(d))
      if (newcomers.length && (isSlotClosed(row, day) || isCellTemporarilyClosed(before, row, day))) {
        next = { ...next, [row]: { ...next[row], [day]: prev ?? { value: [], type: "empty", status: "validated" } } }
        warnings.push(`${newcomers.join(", ")} → ${row} (${day.toLowerCase()}) non appliqué : ${closedSlotReason(row, day) ?? TEMPORARILY_CLOSED_REASON}`)
        continue
      }
      changedCells += 1
      let nextCell: CellData
      if (value.length === 0) {
        nextCell = { ...cell, type: "empty", status: "validated", manualAssignment: false, manuallyCleared: true, forced: undefined }
      } else {
        const added = value.filter((d) => !(prev?.value ?? []).includes(d))
        const forced = new Set((cell.forced ?? []).filter((d) => value.includes(d)))
        const dateStr = dateStrForWeekDay(weekKey, day)
        for (const doc of added) {
          if (!dateStr) continue
          // Évalué sans le médecin dans la case (sinon il entrerait en conflit avec lui-même)
          const probe: ScheduleData = {
            ...next,
            [row]: { ...next[row], [day]: { ...cell, value: value.filter((d) => d !== doc) } },
          }
          const check = canAssignDoctorToSlot(doc, dateStr, row, day, probe, vacations)
          if (!check.allowed) {
            forced.add(doc)
            warnings.push(`${doc} → ${row} (${day.toLowerCase()}) appliqué malgré : ${check.reason ?? "règle"}`)
          }
        }
        nextCell = {
          ...cell,
          type: "doctor",
          status: "validated",
          manualAssignment: true,
          manuallyCleared: false,
          forced: forced.size ? Array.from(forced) : undefined,
        }
      }
      next = { ...next, [row]: { ...next[row], [day]: noteRemovedDoctors(prev, nextCell) } }
    }
  }
  return { schedule: next, warnings, changedCells }
}
