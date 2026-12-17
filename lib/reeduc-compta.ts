/**
 * Rééducation du mardi après-midi = « Z compta » (consigne 17/12/2026).
 *
 * - La case est ouverte tous les mardis après-midi et n'accepte que Z, affichée « Z compta ».
 *   Tout autre médecin (remplaçant compris) y est refusé.
 * - Quand Z est absente (congé) ou prise ailleurs ce mardi après-midi, la case se **ferme
 *   automatiquement** (affichée « Fermée ») et se rouvre d'elle-même dès que Z est libre.
 * - Une fermeture ou un vidage faits à la main par l'admin sont respectés.
 */
import { dateStrForWeekDay, isDoctorAbsentForFixed } from "@/lib/fixed-assignments"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import type { CellData, DoctorVacation, ScheduleData } from "@/lib/types"

export const REEDUC_COMPTA_ROW = "Apm - RÉEDUCATION"
export const REEDUC_COMPTA_DAY = "MARDI"
export const REEDUC_COMPTA_DOCTOR = "Z"
export const REEDUC_COMPTA_REASON = "Rééducation du mardi après-midi : réservée à « Z compta »."

export function isReeducComptaCell(rowKey: string, day: string): boolean {
  return rowKey === REEDUC_COMPTA_ROW && day === REEDUC_COMPTA_DAY
}

function setCell(schedule: ScheduleData, cell: CellData): ScheduleData {
  return {
    ...schedule,
    [REEDUC_COMPTA_ROW]: { ...schedule[REEDUC_COMPTA_ROW], [REEDUC_COMPTA_DAY]: cell },
  }
}

const isAdminClosed = (cell?: CellData) => Boolean(cell?.closed && !cell?.autoClosed)

/**
 * Début de chaîne : Z est retirée de la case le temps des règles, pour que sa compta ne
 * bloque jamais une autre tâche de Z ce mardi après-midi (elle est reposée en fin de chaîne).
 */
export function releaseReeducCompta(schedule: ScheduleData): ScheduleData {
  const cell = schedule[REEDUC_COMPTA_ROW]?.[REEDUC_COMPTA_DAY]
  if (!cell || !(cell.value?.length)) return schedule
  return setCell(schedule, { ...cell, value: [], type: "empty" })
}

/** Fin de chaîne : « Z compta » si Z est libre, sinon case fermée automatiquement. */
export function applyReeducCompta(
  schedule: ScheduleData,
  weekKey: string,
  vacations: DoctorVacation[] = [],
  source: ScheduleData = schedule,
): ScheduleData {
  if (!schedule[REEDUC_COMPTA_ROW]) return schedule
  const cell = schedule[REEDUC_COMPTA_ROW][REEDUC_COMPTA_DAY]
  const src = source[REEDUC_COMPTA_ROW]?.[REEDUC_COMPTA_DAY]
  if (isAdminClosed(src) || isAdminClosed(cell)) return schedule
  // Z retirée à la main par l'admin : la case reste vide (ouverte)
  if (src?.manuallyCleared && !src.autoClosed && !(src.value ?? []).includes(REEDUC_COMPTA_DOCTOR)) {
    return setCell(schedule, { ...(cell ?? src), value: [], type: "empty", closed: undefined, autoClosed: undefined })
  }

  const dateStr = dateStrForWeekDay(weekKey, REEDUC_COMPTA_DAY)
  const probeCell: CellData = { ...(cell ?? { status: "validated" }), value: [], type: "empty", closed: undefined, autoClosed: undefined } as CellData
  const probe = setCell(schedule, probeCell)
  const zFree =
    !!dateStr &&
    !isDoctorAbsentForFixed(schedule, REEDUC_COMPTA_DOCTOR, REEDUC_COMPTA_DAY, dateStr, vacations) &&
    canAssignDoctorToSlot(REEDUC_COMPTA_DOCTOR, dateStr, REEDUC_COMPTA_ROW, REEDUC_COMPTA_DAY, probe, vacations).allowed

  return setCell(
    schedule,
    zFree
      ? { ...probeCell, value: [REEDUC_COMPTA_DOCTOR], type: "doctor", status: "validated", remplacant: undefined, forced: undefined }
      : { ...probeCell, status: "validated", closed: true, autoClosed: true, remplacant: undefined, forced: undefined },
  )
}
