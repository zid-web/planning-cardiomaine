import { isNurse } from "@/lib/nurse-rules"
import { DAYS } from "@/lib/constants"
import { isListedDoctor } from "@/lib/doctor-code"
import { isSolverProposalCell } from "@/lib/guard-api-mapping"
import type { ScheduleData } from "@/lib/types"

/**
 * Saisie manuelle prioritaire sur les propositions « Générer » (consigne 17/12/2026) :
 * quand l'admin ajoute un médecin dans une case et que cet ajout contredit une
 * proposition encore en attente (case violette), c'est la proposition qui saute —
 * la saisie n'est ni refusée ni « forcée ».
 */

export type ProposalCellRef = { row: string; day: string }

/** Lignes à un seul médecin (garde / astreinte) : un ajout manuel remplace le médecin proposé. */
export function isSingleDoctorRow(rowKey: string): boolean {
  return /^Garde (Matin|Midi|Nuit)$/.test(rowKey) || rowKey.startsWith("Astreintes ATL")
}

/** Retire `doctor` des cases proposées `cells` (seules les propositions en attente sont touchées). */
export function stripDoctorFromProposalCells(
  schedule: ScheduleData,
  doctor: string,
  cells: ProposalCellRef[],
): ScheduleData {
  let next = schedule
  for (const { row, day } of cells) {
    const cell = next[row]?.[day]
    if (!isSolverProposalCell(row, cell) || !cell) continue
    const kept = (cell.value || []).filter((d) => d !== doctor)
    const hasListed = kept.some((d) => d && isListedDoctor(d))
    const counts = cell.patientCounts
      ? Object.fromEntries(Object.entries(cell.patientCounts).filter(([d]) => d !== doctor))
      : undefined
    next = {
      ...next,
      [row]: {
        ...next[row],
        [day]: {
          ...cell,
          value: kept,
          type: kept.length ? "doctor" : "empty",
          // Plus aucun médecin proposé : la case n'est plus une proposition.
          status: hasListed ? cell.status : "validated",
          patientCounts: counts && Object.keys(counts).length ? counts : undefined,
          forced: cell.forced?.filter((d) => d !== doctor),
          manualAssignment: hasListed ? cell.manualAssignment : false,
        },
      },
    }
  }
  return next
}

/**
 * Propositions « Générer » qui empêchent d'ajouter `doctor` en (`row`, `day`).
 * `isAllowed(schedule)` rejoue la validation de la saisie sur un planning donné.
 *
 * - Saisie déjà valide → aucune proposition à retirer (`[]`).
 * - Saisie toujours refusée même sans les propositions du médecin → `null` (le refus
 *   vient d'une vraie règle ou d'une case validée : comportement habituel).
 * - Sinon : le plus petit ensemble de cases proposées (du médecin, dans la semaine)
 *   à retirer pour que la saisie passe.
 */
export function proposalsBlockingManualAdd(
  schedule: ScheduleData,
  doctor: string,
  row: string,
  day: string,
  isAllowed: (s: ScheduleData) => boolean,
): ProposalCellRef[] | null {
  if (isAllowed(schedule)) return []
  const candidates: ProposalCellRef[] = []
  // Même jour d'abord, puis le reste de la semaine (ex. nuits consécutives).
  const days = [day, ...DAYS.filter((d) => d !== day)]
  for (const d of days) {
    for (const [rowKey, r] of Object.entries(schedule)) {
      if (rowKey === row && d === day) continue
      const cell = r?.[d]
      if (isSolverProposalCell(rowKey, cell) && (cell?.value || []).includes(doctor)) {
        candidates.push({ row: rowKey, day: d })
      }
    }
  }
  if (!candidates.length) return null
  if (!isAllowed(stripDoctorFromProposalCells(schedule, doctor, candidates))) return null
  // Garder les propositions dont le retrait n'est pas nécessaire.
  let needed = candidates
  for (const c of candidates) {
    const without = needed.filter((x) => x !== c)
    if (isAllowed(stripDoctorFromProposalCells(schedule, doctor, without))) needed = without
  }
  return needed
}

/**
 * Case cible encore proposée sur une ligne à un seul médecin (garde / astreinte) :
 * les médecins proposés sont remplacés par la saisie (l'interne I et les remplaçants restent).
 */
export function replaceProposedDoctorsInTarget(
  schedule: ScheduleData,
  row: string,
  day: string,
  doctor: string,
): { schedule: ScheduleData; replaced: string[] } {
  const cell = schedule[row]?.[day]
  // Vacations tenues par un médecin : la saisie prend sa place (il sera reproposé ailleurs)
  const oneDoctorTask = / - (ETT|Stress|EE|Coro|RÉEDUCATION)/.test(row) || row === "Pré-op"
  if (!cell || !(isSingleDoctorRow(row) || (oneDoctorTask && !isNurse(doctor))) || !isSolverProposalCell(row, cell)) {
    return { schedule, replaced: [] }
  }
  const replaced = (cell.value || []).filter((d) => d !== doctor && d !== "I" && !isNurse(d) && isListedDoctor(d))
  if (!replaced.length) return { schedule, replaced }
  const kept = (cell.value || []).filter((d) => !replaced.includes(d))
  return {
    schedule: {
      ...schedule,
      [row]: { ...schedule[row], [day]: { ...cell, value: kept, type: kept.length ? "doctor" : "empty" } },
    },
    replaced,
  }
}
