/**
 * Déplacement ou échange de médecins dans la grille (glisser-déposer, menu « Déplacer »).
 * Mêmes règles que la saisie manuelle (`canAssignDoctor`) : un déplacement interdit est refusé
 * avec son motif, et l'admin peut le forcer sauf en cas de congé.
 */
import { noteRemovedDoctors } from "@/lib/cleared-cells"
import { canAssignDoctor } from "@/lib/assignment-validation"
import { twinCoroAtlRow } from "@/lib/apply-structural-constraints"
import { isListedDoctor } from "@/lib/doctor-code"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import { isOnLeave } from "@/lib/forced-assignments"
import { syncRecoveryOffsAfterNightGuardChange } from "@/lib/half-day-off"
import type { CellData, DoctorVacation, ScheduleData } from "@/lib/types"

export type CellRef = { row: string; day: string }
export type CellChange = CellRef & { prevCell: CellData; nextCell: CellData }
export type MoveRequest = { doctor: string; from: CellRef; to: CellRef }

export type MovePlan =
  | { ok: true; schedule: ScheduleData; changes: CellChange[]; swappedWith: string | null; forcedReason?: string }
  | { ok: false; reason: string; canForce: boolean }

const EMPTY: CellData = { value: [], type: "empty", status: "validated" }

/** Un seul médecin attendu : déposer sur une case occupée échange les deux médecins. */
const isSingleDoctorRow = (row: string) =>
  row.startsWith("Garde ") || row.startsWith("Astreintes ATL") || row === "Hors site - NCT"

/** Lignes gérées ailleurs (fenêtre Congés, notes) : ni source ni cible. */
export const isMovableRow = (row: string) => row !== "Congés" && row !== "Vacances" && row !== "Notes du jour"

/** Retrait d'un médecin par l'admin : les règles automatiques ne le remettent pas. */
export function removeDoctorFromCellData(cell: CellData, doctor: string, status: CellData["status"]): CellData {
  const value = (cell.value || []).filter((d) => d !== doctor)
  const forced = cell.forced?.filter((d) => d !== doctor)
  // Médecin de Garde Matin retiré de sa Cs PSS (4) : noté pour que la règle ne le remette pas
  const declinedCs = Boolean(cell.patientCounts?.[doctor])
  const counts = Object.fromEntries(Object.entries(cell.patientCounts ?? {}).filter(([d]) => d !== doctor))
  const remplacant = cell.remplacant && doctor === cell.remplacant ? undefined : cell.remplacant
  const empty = value.length === 0 && !remplacant
  return {
    ...cell,
    value,
    ...(declinedCs
      ? { csPssDeclined: doctor, patientCounts: Object.keys(counts).length ? counts : undefined }
      : {}),
    forced: forced?.length ? forced : undefined,
    // Val / Véro retirée à la main : son planning fixe ne la remet plus ici
    ...(doctor === "Val" || doctor === "Véro"
      ? { nurseRemoved: [...new Set([...(cell.nurseRemoved ?? []), doctor])] }
      : {}),
    remplacant,
    type: empty ? "empty" : "doctor",
    // Case vidée à la main : aucune règle ne la re-remplit
    manuallyCleared: empty ? true : cell.manuallyCleared,
    status,
  }
}

function addDoctor(cell: CellData, doctor: string, status: CellData["status"], forced: boolean): CellData {
  const nurses = cell.nurseRemoved?.filter((n) => n !== doctor)
  return {
    ...cell,
    value: [...(cell.value || []).filter((d) => d !== doctor), doctor],
    type: "doctor",
    status,
    manualAssignment: true,
    manuallyCleared: false,
    nurseRemoved: nurses?.length ? nurses : undefined,
    request: undefined,
    ...(forced ? { forced: [...new Set([...(cell.forced ?? []), doctor])] } : {}),
  }
}

/** Écrit une case, son jumeau Coro/ATL et les ½ repos de garde qui en dépendent. */
export function writeCell(schedule: ScheduleData, { row, day }: CellRef, cell: CellData): ScheduleData {
  const next = noteRemovedDoctors(schedule[row]?.[day], { ...cell, manualAssignment: cell.value.length > 0 })
  let out: ScheduleData = { ...schedule, [row]: { ...(schedule[row] || {}), [day]: next } }
  const twin = twinCoroAtlRow(row, day)
  if (twin && out[twin]) out = { ...out, [twin]: { ...out[twin], [day]: { ...next } } }
  // Dimanche : le repos tombe la semaine suivante, traité à l'enregistrement
  if (row === "Garde Nuit" && day !== "DIMANCHE") out = syncRecoveryOffsAfterNightGuardChange(out, day)
  return out
}

export function planMove(
  schedule: ScheduleData,
  weekKey: string,
  vacations: DoctorVacation[],
  { doctor, from, to }: MoveRequest,
  opts: { status?: CellData["status"]; force?: boolean; previousSundayGuardDoctor?: string | null } = {},
): MovePlan {
  const status = opts.status ?? "validated"
  const refuse = (reason: string): MovePlan => ({ ok: false, reason, canForce: false })
  if (from.row === to.row && from.day === to.day) return refuse("C'est la même case")
  if (!isMovableRow(from.row) || !isMovableRow(to.row)) return refuse("Les congés se gèrent dans la fenêtre Congés")
  if (!isListedDoctor(doctor)) return refuse("Un remplaçant se modifie dans la fenêtre de la case")
  if (from.day === to.day && twinCoroAtlRow(from.row, from.day) === to.row) {
    return refuse("Coro et astreinte ATL vont ensemble : le médecin y est déjà")
  }
  const fromCell = schedule[from.row]?.[from.day] ?? EMPTY
  const toCell = schedule[to.row]?.[to.day] ?? EMPTY
  if (!(fromCell.value || []).includes(doctor)) return refuse(`${doctor} n'est plus dans la case de départ`)
  if ((toCell.value || []).includes(doctor)) return refuse(`${doctor} est déjà dans cette case`)
  if (toCell.closed) return refuse("Case fermée temporairement : rouvrez-la d'abord")

  let swappedWith: string | null = null
  if (isSingleDoctorRow(to.row)) {
    const occupants = (toCell.value || []).filter((d) => d !== "I")
    if (occupants.length) {
      if (occupants.length > 1 || toCell.remplacant || !isListedDoctor(occupants[0]) || !isSingleDoctorRow(from.row)) {
        return refuse(`Case déjà occupée par ${occupants.join(", ")} : modifiez-la dans sa fenêtre`)
      }
      swappedWith = occupants[0]
    }
  }

  const strippedFrom = removeDoctorFromCellData(fromCell, doctor, status)
  const strippedTo = swappedWith ? removeDoctorFromCellData(toCell, swappedWith, status) : toCell
  let work = writeCell(schedule, from, strippedFrom)
  if (swappedWith) work = writeCell(work, to, strippedTo)

  let forcedReason: string | undefined
  const place = (who: string, ref: CellRef, base: CellData): MovePlan | null => {
    const date = dateStrForWeekDay(weekKey, ref.day)
    if (!date) return refuse("Date introuvable")
    const check = canAssignDoctor(who, date, ref.row, vacations, {
      schedule: work,
      day: ref.day,
      previousSundayGuardDoctor: opts.previousSundayGuardDoctor,
    })
    if (!check.allowed) {
      const canForce = !isOnLeave(schedule, who, ref.day, date, vacations)
      const reason = `${who} : ${check.reason || "affectation impossible"}`
      if (!opts.force || !canForce) return { ok: false, reason, canForce }
      forcedReason = forcedReason ?? reason
    }
    work = writeCell(work, ref, addDoctor(base, who, status, !check.allowed))
    return null
  }
  const failed = place(doctor, to, strippedTo) ?? (swappedWith ? place(swappedWith, from, strippedFrom) : null)
  if (failed) return failed

  return {
    ok: true,
    schedule: work,
    swappedWith,
    forcedReason,
    changes: [
      { ...from, prevCell: fromCell, nextCell: work[from.row][from.day] },
      { ...to, prevCell: toCell, nextCell: work[to.row][to.day] },
    ],
  }
}
