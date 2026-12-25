/**
 * Garde Matin du lundi au vendredi (consigne 18/11/2026) :
 * - l'interne **I** est en doublon avec le médecin de Garde Matin (uniquement cette ligne) ;
 * - le médecin de Garde Matin est aussi affecté en **Matin - Cs PSS**, avec l'indice **(4)**
 *   (4 patients à voir en consultation), quel que soit le médecin (y compris U, B, S) —
 *   **lundi, mardi, mercredi et vendredi uniquement** : jamais le jeudi ni le week-end
 *   (consigne 12/2026), ni un jour férié.
 *
 * Le nombre de patients est porté par la case (`CellData.patientCounts`) et affiché à côté
 * des initiales. Cette Cs PSS n'est pas obligatoire : si l'admin retire le médecin de garde
 * de la case, il n'y est plus remis (`CellData.csPssDeclined`) tant qu'il reste de garde. Si le médecin de garde change, l'ancien est retiré de la Cs PSS (seulement
 * s'il y avait été ajouté par cette règle, c'est-à-dire avec son indice).
 */

import { isAbsentOnPlanning } from "@/lib/absence-rows"
import { isListedDoctor } from "@/lib/doctor-code"
import { areCompatibleSamePeriod, projectedWeekdayGardeForClinic } from "@/lib/slot-blocking"
import { dateStrForWeekDay, isDoctorOnVacationForFixed } from "@/lib/fixed-assignments"
import { holidayNameForWeekDay } from "@/lib/holiday-closed"
import type { CellData, DoctorVacation, ScheduleData } from "@/lib/types"

export const GARDE_MATIN_ROW = "Garde Matin"
export const GARDE_CS_PSS_ROW = "Matin - Cs PSS"
export const GARDE_CS_PSS_PATIENTS = 4
/** Jours où le médecin de Garde Matin est aussi en Cs PSS (4) — pas le jeudi, pas le week-end. */
export const GARDE_CS_PSS_DAYS: readonly string[] = ["LUNDI", "MARDI", "MERCREDI", "VENDREDI"]
const INTERN = "I"
const WEEKDAYS = ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"] as const

function internAway(schedule: ScheduleData, weekKey: string, day: string, vacations: DoctorVacation[]): boolean {
  if (isAbsentOnPlanning(schedule, day, INTERN)) return true
  const date = dateStrForWeekDay(weekKey, day)
  return Boolean(date && isDoctorOnVacationForFixed(INTERN, date, vacations))
}

const VISITE_ROW = "Matin - Visite"

export function applyGardeMatinInternAndCsPss(
  schedule: ScheduleData,
  weekKey: string,
  vacations: DoctorVacation[] = [],
): ScheduleData {
  if (!schedule[GARDE_MATIN_ROW]) return schedule
  let next = schedule
  const setCell = (row: string, day: string, cell: CellData) => {
    next = { ...next, [row]: { ...(next[row] ?? {}), [day]: cell } }
  }

  for (const day of WEEKDAYS) {
    const gm = next[GARDE_MATIN_ROW]?.[day]
    const gmValue = ((gm?.value ?? []) as string[]).filter(Boolean)
    // FV et CH (externes) ne font ni binôme avec I ni Cs PSS
    const garde = gmValue.find((d) => d !== INTERN && d !== "CH" && d !== "FV" && isListedDoctor(d)) ?? null

    // 1) I en doublon sur la Garde Matin
    if (gm && garde && !gmValue.includes(INTERN) && !internAway(next, weekKey, day, vacations)) {
      setCell(GARDE_MATIN_ROW, day, { ...gm, value: [...gmValue, INTERN], type: "doctor" })
    }

    // 2) Médecin de Garde Matin en Matin - Cs PSS avec (4)
    const cs = next[GARDE_CS_PSS_ROW]?.[day]
    if (!next[GARDE_CS_PSS_ROW]) continue
    let value = ((cs?.value ?? []) as string[]).slice()
    const counts: Record<string, number> = { ...(cs?.patientCounts ?? {}) }
    // L'admin a retiré le médecin de garde de la Cs PSS (noté au retrait, dans la grille) : on ne
    // le remet plus — cette Cs PSS n'est pas obligatoire (consigne 19/11/2026). Un nouveau médecin
    // de garde réactive la règle.
    let declined = cs?.csPssDeclined
    if (declined && declined !== garde) declined = undefined
    // L'admin a remis lui-même le médecin de garde dans la case : le retrait est annulé et
    // l'indice (4) revient.
    if (declined && garde && value.includes(garde)) declined = undefined
    if (declined && declined === garde) delete counts[garde]
    // Ancien médecin de garde (ajouté par la règle) : retiré
    for (const doc of Object.keys(counts)) {
      if (doc === garde) continue
      const i = value.indexOf(doc)
      if (i >= 0) value.splice(i, 1)
      delete counts[doc]
    }
    // Jour férié ou jeudi : pas de Cs PSS (4) — celle posée par la règle est retirée
    const holiday = holidayNameForWeekDay(weekKey, day)
    // Médecin de Visite cette semaine (U, B ou A) : la Visite prime, pas de Cs PSS (4)
    // pendant sa garde (consigne 17/12/2026).
    const onVisiteThisWeek = Boolean(garde) && WEEKDAYS.some((d) =>
      ((next[VISITE_ROW]?.[d]?.value ?? []) as string[]).includes(garde as string),
    )
    const ruleOff = Boolean(holiday) || !GARDE_CS_PSS_DAYS.includes(day) || onVisiteThisWeek
    if (ruleOff && garde && counts[garde]) {
      const i = value.indexOf(garde)
      if (i >= 0) value.splice(i, 1)
      delete counts[garde]
    }
    const canAdd = Boolean(garde) && !ruleOff && !cs?.manuallyCleared && declined !== garde
    if (canAdd && garde) {
      if (!value.includes(garde)) value = [...value, garde]
      counts[garde] = GARDE_CS_PSS_PATIENTS
    }
    const before = JSON.stringify([cs?.value ?? [], cs?.patientCounts ?? {}, cs?.csPssDeclined ?? null])
    const after = JSON.stringify([value, counts, declined ?? null])
    if (before === after) continue
    const wasEmpty = ((cs?.value ?? []) as string[]).length === 0
    setCell(GARDE_CS_PSS_ROW, day, {
      ...(cs ?? { status: "validated" }),
      value,
      type: value.length ? "doctor" : "empty",
      // Case vide remplie d'après une garde proposée → proposition ; sinon on garde le statut
      status: wasEmpty && gm?.status === "pending" ? "pending" : cs?.status ?? "validated",
      patientCounts: Object.keys(counts).length ? counts : undefined,
      csPssDeclined: declined,
    })
  }
  return next
}

/**
 * U de garde (matin, midi ou nuit) un jour de semaine → retiré de la Cs Tessée
 * (matin + après-midi) ce jour-là : la garde passe en priorité (consignes 18/11/2026,
 * étendue à tous les jours de semaine en 12/2026). Même règle que la génération
 * (`enforceUCsTesseeGuardRule`), appliquée ici en permanence, saisies comprises.
 * Aussi appelée dès la saisie d'une garde dans l'interface.
 */
export function applyUGardePriorityOverCsTessee(schedule: ScheduleData): ScheduleData {
  let next = schedule
  for (const day of ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"] as const) {
    const onGuard = ["Garde Matin", "Garde Midi", "Garde Nuit"].some((r) =>
      ((next[r]?.[day]?.value ?? []) as string[]).includes("U"),
    )
    if (!onGuard) continue
    for (const row of ["Matin - Cs Tessée", "Apm - Cs Tessée"]) {
      const cell = next[row]?.[day]
      const value = (cell?.value ?? []) as string[]
      if (!cell || !value.includes("U")) continue
      const kept = value.filter((d) => d !== "U")
      next = { ...next, [row]: { ...next[row], [day]: { ...cell, value: kept, type: kept.length ? "doctor" : "empty" } } }
    }
  }
  return next
}

/**
 * S : ETT pédiatrique du mercredi après-midi (Apm - ETT salle 1) **annulée quand S est de
 * garde le mercredi midi** — la garde passe en priorité (consigne 18/11/2026). Seul S est
 * retiré de la case (un remplaçant éventuel reste).
 */
export function applySGardePriorityOverEttPed(schedule: ScheduleData): ScheduleData {
  const day = "MERCREDI"
  const row = "Apm - ETT salle 1"
  if (!((schedule["Garde Midi"]?.[day]?.value ?? []) as string[]).includes("S")) return schedule
  const cell = schedule[row]?.[day]
  const value = (cell?.value ?? []) as string[]
  if (!cell || !value.includes("S")) return schedule
  const kept = value.filter((d) => d !== "S")
  return { ...schedule, [row]: { ...schedule[row], [day]: { ...cell, value: kept, type: kept.length ? "doctor" : "empty" } } }
}

/**
 * Un médecin de garde (Garde Matin / Midi, lun-ven) ne tient pas en même temps une
 * Cs Tessée, une ETT, une EE, un Stress ou la Rééducation du même créneau
 * (consigne 12/2026 : B proposé en Cs Tessée alors qu'il était de garde).
 * Exceptions habituelles conservées (Garde Matin + I, S mercredi ETT ped…).
 * Une case saisie à la main ou forcée par l'admin est respectée.
 * À appliquer après le couplage des gardes de semaine.
 */
export function applyGardePriorityOverClinics(schedule: ScheduleData): ScheduleData {
  let next = schedule
  for (const day of ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"] as const) {
    for (const row of Object.keys(next)) {
      const cell = next[row]?.[day]
      if (!cell || cell.manualAssignment) continue
      const value = (cell.value ?? []) as string[]
      const forced = new Set(cell.forced ?? [])
      const kept = value.filter((d) => {
        if (forced.has(d) || !isListedDoctor(d)) return true
        const garde = projectedWeekdayGardeForClinic(next, day, d, row)
        if (!garde) return true
        return areCompatibleSamePeriod(row, garde, { schedule: next, day, doctorId: d, targetRow: row })
      })
      if (kept.length === value.length) continue
      const counts = cell.patientCounts
        ? Object.fromEntries(Object.entries(cell.patientCounts).filter(([d]) => kept.includes(d)))
        : undefined
      next = {
        ...next,
        [row]: {
          ...next[row],
          [day]: {
            ...cell,
            value: kept,
            type: kept.length ? "doctor" : "empty",
            patientCounts: counts && Object.keys(counts).length ? counts : undefined,
          },
        },
      }
    }
  }
  return next
}
