/**
 * Cases vidées à la main (`manuallyCleared`) et « Générer » (consigne 25/12/2026) :
 * - les règles automatiques ne les re-remplissent toujours pas à l'ouverture du planning ;
 * - « Générer » peut y **proposer** un médecin (violet, à valider), sauf celui que l'admin en a
 *   retiré (`removedDoctors`), qui reviendrait sinon aussitôt (S en LFB, 18/02/2027) ;
 * - si personne ne convient, ou si la proposition est effacée, la case redevient « vidée ».
 * Les cases fermées, les congés et les ½ journées off ne sont pas concernés.
 */
import { DAYS } from "@/lib/constants"
import { isListedDoctor } from "@/lib/doctor-code"
import { HALF_DAY_OFF_APM_ROW, HALF_DAY_OFF_MATIN_ROW } from "@/lib/half-day-off"
import type { CellData, ScheduleData } from "@/lib/types"

const NEVER_PROPOSED = new Set<string>([
  HALF_DAY_OFF_MATIN_ROW, HALF_DAY_OFF_APM_ROW, "Congés", "Vacances", "Congrès", "Notes du jour",
])

/** Case vidée à la main où « Générer » peut proposer un médecin. */
export function isProposableClearedCell(row: string, cell: CellData | undefined): boolean {
  return Boolean(cell?.manuallyCleared) && !cell?.closed && !(cell?.value ?? []).length && !NEVER_PROPOSED.has(row)
}

/** Modification faite par l'admin : retient qui a été retiré, oublie qui a été remis. */
export function noteRemovedDoctors(prev: CellData | undefined, next: CellData): CellData {
  const now = next.value ?? []
  const removed = [...new Set([...(prev?.removedDoctors ?? []), ...(prev?.value ?? []).filter(isListedDoctor)])]
    .filter((d) => !now.includes(d))
  if (!removed.length && !next.removedDoctors) return next
  return { ...next, removedDoctors: removed.length ? removed : undefined }
}

function mapClearedCells(
  source: ScheduleData,
  target: ScheduleData,
  patch: (cell: CellData, src: CellData) => CellData,
): ScheduleData {
  let next = target
  for (const [row, days] of Object.entries(source)) {
    for (const day of DAYS) {
      const src = days?.[day]
      const cell = next[row]?.[day]
      if (!src || !cell || !isProposableClearedCell(row, src)) continue
      const patched = patch(cell, src)
      if (patched !== cell) next = { ...next, [row]: { ...next[row], [day]: patched } }
    }
  }
  return next
}

/** Avant les passes de proposition : les cases vidées redeviennent proposables. */
export function openClearedCells(schedule: ScheduleData): ScheduleData {
  return mapClearedCells(schedule, schedule, (cell) => ({ ...cell, manuallyCleared: false }))
}

/** Après « Générer » : retire un médecin écarté par l'admin ; sans proposition, la case reste vidée. */
export function settleClearedCells(before: ScheduleData | undefined, after: ScheduleData): ScheduleData {
  if (!before) return after
  return mapClearedCells(before, after, (cell, src) => {
    const removed = src.removedDoctors ?? []
    const value = (cell.value ?? []).filter((d) => !removed.includes(d))
    if (!value.length) {
      return { ...cell, value, type: "empty", status: "validated", manuallyCleared: true, manualAssignment: false, clearedBefore: undefined, removedDoctors: src.removedDoctors }
    }
    return { ...cell, value, manuallyCleared: false, clearedBefore: true, removedDoctors: src.removedDoctors }
  })
}
