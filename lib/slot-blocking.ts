/**
 * Règles d’assignation bloquantes (matin / après-midi / garde / ½-off / congés).
 * Exception : cumul Astreinte ATL Matin/Midi + Coro correspondant.
 * Doublon Cs : 2× le même médecin dans la **même** case → ².
 * Doublon ETT / EE : présent sur **les deux salles** du même créneau → ²
 *   (ETT salle 1+2, EE1+EE2).
 * Jamais Cs PSS + Cs Tessée le même matin/apm.
 * Interne **I** sur Garde Matin : le médecin associé peut aussi faire Cs / ETT / EE
 * le même matin (pas Coro / Rythmo / Rééducation). **S+I** peut aussi garder l’IRM.
 * **S** mercredi apm : ETT ped (salle 1) + Garde Midi / ATL Midi autorisés.
 * Une garde admin peut remplacer l’IRM fixe sur le même créneau.
 * Hors site : le créneau (matin / apm / journée) est porté par la **case**
 *   (`CellData.offSiteSlot`, voir `lib/off-site-slots.ts`) — un médecin hors
 *   site le matin reste donc assignable l’après-midi, et inversement.
 * Val en ETT : toujours **ETT salle 2**, jamais salle 1.
 * Cases fermées (`lib/closed-slots.ts`) : Stress Ven apm, EE1 matin sauf jeudi.
 */

import { isAbsenceRow, isAbsentOnPlanning } from "@/lib/absence-rows"
import { NCT_DOCTORS } from "@/lib/nct-calendar"
import { DAYS } from "@/lib/constants"
import { isListedDoctor } from "@/lib/doctor-code"
import { wednesdayApmCoroRefusal } from "@/lib/coro-wednesday"
import { TUESDAY_EE_DOCTOR, tuesdayEeVRefusal } from "@/lib/tuesday-ee-v"
import { DOC022_FIXED_CLINICAL_SLOTS, isAtlEligibleForCell, isCoroEligibleDoctor, isCoroEligibleForCell } from "@/lib/group-clinical-rules"
import { HALF_DAY_OFF_APM_ROW, HALF_DAY_OFF_MATIN_ROW, hasHabitualAfternoonOff } from "@/lib/half-day-off"
import {
  appendSpecialDoctorLabel,
  isEttPedWithGardeOrAtlMidi,
} from "@/lib/special-activity-labels"
import { closedSlotReason, isCellTemporarilyClosed, isSlotClosed, TEMPORARILY_CLOSED_REASON } from "@/lib/closed-slots"
import { stressWednesdayApmRefusal } from "@/lib/stress-rules"
import { isRythmoEtoHalfPair, rythmoEtoLabelSuffix } from "@/lib/rythmo-eto"
import { isReeducComptaCell, REEDUC_COMPTA_DOCTOR, REEDUC_COMPTA_REASON } from "@/lib/reeduc-compta"
import { isInPreOpEntreesPool, isPreOpOrEntreesRow, PRE_OP_ENTREES_POOL } from "@/lib/entrees-pss"
import { hasNctNextDay, isNctClosedOnDate } from "@/lib/nct-calendar"
import { holidayClosedReason, holidayNameForIsoDate, isHolidayClosedSlot } from "@/lib/holiday-closed"
import type { DoctorVacation, ScheduleData } from "@/lib/types"
import { isDoctorUnavailable } from "@/lib/assignment-validation"
import { isRoomUnderMaintenanceOnDate } from "@/lib/room-maintenance"
import {
  canNurseTakeRow,
  isNurse,
  isValidNursePartner,
  nurseRequiresBinome,
} from "@/lib/nurse-rules"
import { isOffSiteRow, offSiteSlotOfCell, OFF_SITE_ROW_PREFIX } from "@/lib/off-site-slots"

export type DayPeriod = "matin" | "apm" | "nuit" | "day" | "meta"

const GARDE_ROWS = ["Garde Matin", "Garde Midi", "Garde Nuit"] as const
const LFB_ROW = "Hors site - LFB"
const IRM_ROW = "Hors site - IRM"

/** Seul médecin autorisé sur l’IRM (consigne 26/08/2026). */
const NCT_ROW = "Hors site - NCT"
export const IRM_DOCTOR = "S"
export { IRM_ROW }
const ATL_ROWS = [
  "Astreintes ATL Matin",
  "Astreintes ATL Midi",
  "Astreintes ATL Nuit",
] as const

/**
 * Vacations **non bloquantes** (consigne utilisateur 26/08/2026) : elles
 * n'occupent pas le créneau, le médecin qui y figure reste assignable à une
 * autre tâche la même demi-journée.
 * - « Entrées PSS » et « Pré-op » : passages administratifs du matin, pas des
 *   vacations pleines.
 * - « Matin - Visite » (B / U / A) : la visite laisse la matinée disponible.
 *   Il n'existe pas de « Apm - Visite » (confirmé utilisateur 26/08/2026).
 * Les congés et les ½ journées off continuent de s'appliquer normalement —
 * seule l'exclusion mutuelle entre vacations est levée.
 */
export const NON_BLOCKING_ROWS: readonly string[] = [
  "Entrées PSS",
  "Pré-op",
  "Matin - Visite",
]

export function isNonBlockingRow(rowKey: string): boolean {
  return NON_BLOCKING_ROWS.includes(rowKey)
}

const VISITE_ROW = "Matin - Visite"
const CS_TESSEE_MATIN_ROW = "Matin - Cs Tessée"

/** Visite du matin + Cs Tessée du matin : cumul interdit (consigne 17/12/2026). */
export function isVisiteCsTesseePair(rowA: string, rowB: string): boolean {
  return (
    (rowA === VISITE_ROW && rowB === CS_TESSEE_MATIN_ROW) ||
    (rowA === CS_TESSEE_MATIN_ROW && rowB === VISITE_ROW)
  )
}

/** Seuls médecins pouvant occuper EE1 / EE2 sans Val ni Véro (consigne utilisateur). */
export const EE_SOLO_DOCTORS: readonly string[] = ["O", "V", "R", "DAAS", "U", "B"] // R : consigne 23/11/2026 ; U, B : 17/12/2026

/** Code de l’interne (associé à un médecin sur Garde Matin). */
export const INTERN_CODE = "I"

export function isGardeRow(rowKey: string): boolean {
  return (GARDE_ROWS as readonly string[]).includes(rowKey)
}

export function isWeekendDay(day: string): boolean {
  return day === "SAMEDI" || day === "DIMANCHE"
}

export function isAtlRow(rowKey: string): boolean {
  return (ATL_ROWS as readonly string[]).includes(rowKey)
}

/** Case garde qui contient déjà un remplaçant (texte libre). */
export function cellHasRemplacant(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
): boolean {
  const cell = schedule[rowKey]?.[day]
  if (!cell) return false
  if (cell.remplacant?.trim()) return true
  return (cell.value || []).some((v) => Boolean(v) && !isListedDoctor(v))
}

/** Doublon même cellule (2ᵉ clic) : Cs uniquement. */
export const SAME_CELL_DOUBLON_ROWS = new Set([
  "Matin - Cs PSS",
  "Matin - Cs Tessée",
  "Apm - Cs PSS",
  "Apm - Cs Tessée",
])

/** @deprecated alias — préférer SAME_CELL_DOUBLON_ROWS */
export const CS_SAME_CELL_DOUBLON_ROWS = SAME_CELL_DOUBLON_ROWS

export const ETT_DOUBLON_PAIRS: Record<"Matin" | "Apm", [string, string]> = {
  Matin: ["Matin - ETT salle 1", "Matin - ETT salle 2"],
  Apm: ["Apm - ETT salle 1", "Apm - ETT salle 2"],
}

/** Doublon EE = présent sur EE1 et EE2 le même créneau (comme ETT). */
export const EE_DOUBLON_PAIRS: Record<"Matin" | "Apm", [string, string]> = {
  Matin: ["Matin - EE1", "Matin - EE2"],
  Apm: ["Apm - EE1", "Apm - EE2"],
}

/** @deprecated alias — préférer SAME_CELL_DOUBLON_ROWS */
export const DOUBLON_ELIGIBLE_ROWS = SAME_CELL_DOUBLON_ROWS

export function isDoublonEligibleRow(rowKey: string): boolean {
  return SAME_CELL_DOUBLON_ROWS.has(rowKey)
}

export function isEttRow(rowKey: string): boolean {
  return /ETT salle [12]/.test(rowKey)
}

export function isEeRow(rowKey: string): boolean {
  return rowKey === "Matin - EE1" || rowKey === "Matin - EE2" || rowKey === "Apm - EE1" || rowKey === "Apm - EE2"
}

function ettPairForRow(rowKey: string): [string, string] | null {
  if (rowKey.startsWith("Matin - ETT")) return ETT_DOUBLON_PAIRS.Matin
  if (rowKey.startsWith("Apm - ETT")) return ETT_DOUBLON_PAIRS.Apm
  return null
}

function eePairForRow(rowKey: string): [string, string] | null {
  if (rowKey === "Matin - EE1" || rowKey === "Matin - EE2") return EE_DOUBLON_PAIRS.Matin
  if (rowKey === "Apm - EE1" || rowKey === "Apm - EE2") return EE_DOUBLON_PAIRS.Apm
  return null
}

/** Paire de salles pour un doublon croisé (ETT ou EE), sinon null. */
export function roomDoublonPairForRow(rowKey: string): [string, string] | null {
  return ettPairForRow(rowKey) || eePairForRow(rowKey)
}

/** Autre salle d’une paire ETT/EE (pour doublon croisé), sinon null. */
export function sisterRoomForDoublon(rowKey: string): string | null {
  const pair = roomDoublonPairForRow(rowKey)
  if (!pair) return null
  if (pair[0] === rowKey) return pair[1]
  if (pair[1] === rowKey) return pair[0]
  return null
}

/** Cliniques matin autorisées avec Garde Matin + I. */
export function isInternCompatibleMorningClinical(rowKey: string): boolean {
  if (rowKey.startsWith("Matin - Cs")) return true
  if (rowKey.startsWith("Matin - ETT")) return true
  if (rowKey === "Matin - EE1" || rowKey === "Matin - EE2") return true
  return false
}

/** Activités explicitement interdites en cumul avec Garde Matin + I. */
export function isInternForbiddenClinical(rowKey: string): boolean {
  const r = rowKey.toLowerCase()
  return (
    r.includes("coro") ||
    r.includes("rythmo") ||
    r.includes("réeducation") ||
    r.includes("reeducation")
  )
}

/**
 * Interdits du cumul Garde Matin + I limités au **matin** (créneau de la garde) : l'après-midi,
 * le médecin de garde du matin peut faire Coro, Rythmo ou Rééducation (consigne 18/11/2026 —
 * W de garde mardi matin et en Coro mardi après-midi, S44).
 */
export function isInternForbiddenMorningClinical(rowKey: string): boolean {
  return isInternForbiddenClinical(rowKey) && !rowKey.startsWith("Apm")
}

/** Médecin présent sur Garde Matin avec l’interne I (ou I avec un médecin). */
export function isPairedWithInternOnGardeMatin(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
): boolean {
  const vals = schedule["Garde Matin"]?.[day]?.value || []
  if (!vals.includes(INTERN_CODE)) return false
  if (doctorId === INTERN_CODE) {
    return vals.some((d) => d && d !== INTERN_CODE && isListedDoctor(d))
  }
  return vals.includes(doctorId)
}

/**
 * Appariement effectif ou prospectif (ex. I déjà sur Garde Matin, on y ajoute le médecin
 * alors qu’il a déjà un Cs — ou l’inverse).
 */
export function wouldBePairedWithIntern(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
  targetRow: string,
): boolean {
  const vals = schedule["Garde Matin"]?.[day]?.value || []
  if (!vals.includes(INTERN_CODE)) return false
  if (doctorId === INTERN_CODE) {
    if (targetRow === "Garde Matin") {
      return vals.some((d) => d && d !== INTERN_CODE && isListedDoctor(d))
    }
    return isPairedWithInternOnGardeMatin(schedule, day, doctorId)
  }
  if (vals.includes(doctorId)) return true
  // I déjà présent : ajouter ce médecin sur Garde Matin = association
  if (targetRow === "Garde Matin") return true
  return false
}

/**
 * Classe une ligne planning dans une période de conflit.
 *
 * Pour les lignes **hors site**, le créneau (matin / après-midi / journée) est
 * porté par la case elle-même (`CellData.offSiteSlot`) et non plus par une
 * table figée : passer `schedule` permet de le lire. Sans `schedule`, on
 * retombe sur les valeurs par défaut (`lib/off-site-slots.ts`).
 */
export function periodOfRow(
  rowKey: string,
  day?: string,
  schedule?: ScheduleData,
): DayPeriod {
  if (
    rowKey === "Congés" ||
    rowKey === "Vacances" ||
    rowKey === "Congrès" ||
    rowKey === "Notes du jour" ||
    rowKey === HALF_DAY_OFF_MATIN_ROW ||
    rowKey === HALF_DAY_OFF_APM_ROW
  ) {
    return "meta"
  }
  if (rowKey === "Garde Nuit" || rowKey === "Astreintes ATL Nuit") return "nuit"
  if (rowKey === "Garde Matin" || rowKey === "Astreintes ATL Matin") return "matin"
  if (rowKey === "Garde Midi" || rowKey === "Astreintes ATL Midi") return "apm"
  if (rowKey.startsWith("Matin -")) return "matin"
  if (rowKey.startsWith("Apm -")) return "apm"
  if (rowKey === "Pré-op" || rowKey === "Entrées PSS") return "matin"
  // Hors site : créneau porté par la case (défaut par ligne/jour sinon)
  if (isOffSiteRow(rowKey)) {
    if (!day) return "day"
    return offSiteSlotOfCell(rowKey, day, schedule?.[rowKey]?.[day]) ?? "day"
  }
  return "meta"
}

/** Garde admin peut remplacer l’IRM fixe du même créneau. */
function gardeDisplacesIrm(targetRow: string, otherRow: string): boolean {
  return (
    GARDE_ROWS.includes(targetRow as (typeof GARDE_ROWS)[number]) &&
    otherRow === IRM_ROW
  )
}

function isAtlCoroPair(a: string, b: string): boolean {
  return (
    (a === "Matin - Coro" && b === "Astreintes ATL Matin") ||
    (a === "Astreintes ATL Matin" && b === "Matin - Coro") ||
    (a === "Apm - Coro" && b === "Astreintes ATL Midi") ||
    (a === "Astreintes ATL Midi" && b === "Apm - Coro")
  )
}

function isRoomDoublonPair(a: string, b: string): boolean {
  for (const pairs of [ETT_DOUBLON_PAIRS, EE_DOUBLON_PAIRS]) {
    for (const [x, y] of Object.values(pairs)) {
      if ((a === x && b === y) || (a === y && b === x)) return true
    }
  }
  return false
}

export type CompatibilityContext = {
  schedule: ScheduleData
  day: string
  doctorId: string
  /** Ligne en cours d’assignation (pour appariement prospectif avec I). */
  targetRow?: string
}

/**
 * Deux lignes peuvent coexister le même créneau pour le même médecin.
 * Avec `ctx` : exceptions Garde Matin + I (Cs/ETT/EE), S+I+IRM,
 * et S mercredi apm ETT ped + Garde Midi / ATL Midi.
 */
export function areCompatibleSamePeriod(
  rowA: string,
  rowB: string,
  ctx?: CompatibilityContext,
): boolean {
  if (rowA === rowB) return true
  // Visite du matin : ne se cumule pas avec la Cs Tessée (consigne 17/12/2026 — B proposée
  // en Cs Tessée le matin de sa visite). Les autres tâches du matin restent possibles.
  if (isVisiteCsTesseePair(rowA, rowB)) return false
  // Vacation non bloquante d'un côté : jamais de conflit de créneau.
  if (isNonBlockingRow(rowA) || isNonBlockingRow(rowB)) return true
  if (isAtlCoroPair(rowA, rowB)) return true
  if (isRoomDoublonPair(rowA, rowB)) return true

  // Mardi : ETO associé au Rythmo de P (H, Z, G, A) + ETT / Cs PSS de la même demi-journée (« /2 »)
  if (ctx && isRythmoEtoHalfPair(ctx.schedule, ctx.day, ctx.doctorId, rowA, rowB)) return true

  // S mercredi : ETT pédiatrique + garde/astreinte Midi
  if (
    ctx?.doctorId === "S" &&
    ctx.day === "MERCREDI" &&
    isEttPedWithGardeOrAtlMidi(rowA, rowB)
  ) {
    return true
  }

  if (ctx && wouldBePairedWithIntern(ctx.schedule, ctx.day, ctx.doctorId, ctx.targetRow || "Garde Matin")) {
    const hasGardeMatin = rowA === "Garde Matin" || rowB === "Garde Matin"
    const other = rowA === "Garde Matin" ? rowB : rowB === "Garde Matin" ? rowA : null

    if (hasGardeMatin && other) {
      if (isInternForbiddenClinical(other)) return false
      if (isInternCompatibleMorningClinical(other)) return true
      // S associé à I : peut garder l’IRM en plus de la Garde Matin
      if (ctx.doctorId === "S" && other === IRM_ROW) return true
    }
  }

  return false
}

function doctorOnRow(schedule: ScheduleData, rowKey: string, day: string, doctorId: string): boolean {
  return (schedule[rowKey]?.[day]?.value || []).includes(doctorId)
}

/** Nombre d’occurrences d’un médecin dans une cellule (doublon = 2). */
export function countDoctorInCell(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
  doctorId: string,
): number {
  return (schedule[rowKey]?.[day]?.value || []).filter((d) => d === doctorId).length
}

function previousDayName(day: string): string | null {
  const idx = DAYS.indexOf(day as (typeof DAYS)[number])
  if (idx <= 0) return null
  return DAYS[idx - 1]
}

function hasAnyGarde(schedule: ScheduleData, day: string, doctorId: string): boolean {
  return GARDE_ROWS.some((row) => doctorOnRow(schedule, row, day, doctorId))
}

/** LFB interdits le jour d’une garde et le lendemain. */
/**
 * Un hors site occupant `offSitePeriod` empêche-t-il la garde `gardeRow` le
 * **même jour** ?
 *
 * La règle était au niveau de la journée : être en LFB interdisait toute
 * garde, quelle qu'elle soit. Depuis que le créneau hors site est porté par la
 * case (`lib/off-site-slots.ts`), on ne bloque plus que ce qui se chevauche
 * réellement — un médecin en LFB **le matin** est rentré l'après-midi et reste
 * donc disponible pour la garde de nuit (consigne utilisateur 27/08/2026).
 *
 * Journée entière : comportement inchangé, toutes les gardes restent bloquées.
 */
export function offSiteBlocksGardeSameDay(
  offSitePeriod: DayPeriod,
  gardeRow: string,
): boolean {
  if (offSitePeriod === "day") return true
  if (gardeRow === "Garde Matin") return offSitePeriod === "matin"
  if (gardeRow === "Garde Midi") return offSitePeriod === "apm"
  // Garde Nuit : aucun chevauchement avec une demi-journée
  return false
}

/** Créneau hors site occupé par le médecin ce jour-là (LFB), ou null. */
function offSitePeriodForDoctor(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
): { row: string; period: DayPeriod } | null {
  for (const row of [LFB_ROW]) {
    if (!doctorOnRow(schedule, row, day, doctorId)) continue
    return { row, period: periodOfRow(row, day, schedule) }
  }
  return null
}

/**
 * Pose d'un LFB : refusée si une garde du **même jour** chevauche le
 * créneau visé, ou si le médecin sortait d'une garde la **veille** (repos
 * post-garde — indépendant du créneau, on ne part pas hors site au lendemain
 * d'une nuit).
 */
export function isLfbCdlBlockedByGarde(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
  offSitePeriod: DayPeriod = "day",
): { blocked: boolean; reason?: string } {
  const clashing = GARDE_ROWS.find(
    (gardeRow) =>
      doctorOnRow(schedule, gardeRow, day, doctorId) &&
      offSiteBlocksGardeSameDay(offSitePeriod, gardeRow),
  )
  if (clashing) {
    return {
      blocked: true,
      reason: `${doctorId} est sur « ${clashing} » ce jour — LFB impossibles sur ce créneau.`,
    }
  }
  const prev = previousDayName(day)
  if (prev && hasAnyGarde(schedule, prev, doctorId)) {
    return {
      blocked: true,
      reason: `${doctorId} a une garde la veille (${prev}) — LFB impossibles.`,
    }
  }
  return { blocked: false }
}

/**
 * L'IRM étant strictement réservée à S, la case n'a aucun candidat possible
 * quand S est en congés : elle est alors grisée (consigne 26/08/2026).
 * `dateStr` null → on ne peut pas trancher, la case reste ouverte.
 */
export function isIrmSlotClosed(
  rowKey: string,
  dateStr: string | null,
  vacations: DoctorVacation[],
): boolean {
  if (rowKey !== IRM_ROW) return false
  if (!dateStr) return false
  return isDoctorUnavailable(IRM_DOCTOR, dateStr, vacations)
}

export const ETT_TESSE_ROWS = ["Matin - ETT Tessé", "Apm - ETT Tessé"] as const
export const ETT_TESSE_NURSE = "Val"

export const CS_TESSE_ROWS = ["Matin - Cs Tessée", "Apm - Cs Tessée"] as const

/**
 * Praticiens qui ne font **jamais** de Cs Tessée (consigne utilisateur
 * 28/08/2026). Liste d'exclusion : tous les autres restent assignables.
 */
export const CS_TESSE_EXCLUDED = ["P", "A", "FV", "Véro", "D", "R", "DAAS"] as const

export function isEttTesseRow(rowKey: string): boolean {
  return (ETT_TESSE_ROWS as readonly string[]).includes(rowKey)
}

export function isCsTesseRow(rowKey: string): boolean {
  return (CS_TESSE_ROWS as readonly string[]).includes(rowKey)
}

/**
 * Ligne du même créneau où Val est déjà prise ce jour-là, ou `null`.
 * Réutilise la détection de conflit du moteur (`periodsConflict` +
 * `areCompatibleSamePeriod`), donc les exceptions valent ici aussi : une
 * vacation non bloquante (Entrées PSS, Pré-op, Visite) ne ferme pas l'ETT
 * Tessé, un hors site « journée » le ferme sur les deux demi-journées.
 */
export function ettTesseBlockingRowForVal(
  schedule: ScheduleData | undefined,
  rowKey: string,
  day: string,
): string | null {
  if (!schedule || !isEttTesseRow(rowKey)) return null
  // Val déjà posée sur la case : la vacation a bien lieu.
  if (doctorOnRow(schedule, rowKey, day, ETT_TESSE_NURSE)) return null

  const targetPeriod = periodOfRow(rowKey, day, schedule)
  if (targetPeriod === "meta") return null
  const compatCtx: CompatibilityContext = {
    schedule,
    day,
    doctorId: ETT_TESSE_NURSE,
    targetRow: rowKey,
  }
  for (const otherRow of Object.keys(schedule)) {
    if (otherRow === rowKey) continue
    const otherPeriod = periodOfRow(otherRow, day, schedule)
    if (otherPeriod === "meta") continue
    if (!doctorOnRow(schedule, otherRow, day, ETT_TESSE_NURSE)) continue
    if (!periodsConflict(targetPeriod, otherPeriod)) continue
    if (areCompatibleSamePeriod(rowKey, otherRow, compatCtx)) continue
    return otherRow
  }
  return null
}

/**
 * L'ETT Tessé n'est assuré que par Val : la case est grisée et inassignable
 * dès que Val ne peut pas la tenir (consigne utilisateur 28/08/2026), soit
 * parce qu'elle est prise ailleurs sur le créneau, soit parce qu'elle est
 * absente ce jour-là (congés ou ½ journée off du créneau).
 */
export function isEttTesseSlotClosed(
  schedule: ScheduleData | undefined,
  rowKey: string,
  day: string,
): boolean {
  if (!schedule || !isEttTesseRow(rowKey)) return false
  // Val déjà posée sur la case : la vacation a bien lieu.
  if (doctorOnRow(schedule, rowKey, day, ETT_TESSE_NURSE)) return false

  if (isAbsentOnPlanning(schedule, day, ETT_TESSE_NURSE)) return true
  const period = periodOfRow(rowKey, day, schedule)
  const halfDayOffRow = period === "matin" ? HALF_DAY_OFF_MATIN_ROW : HALF_DAY_OFF_APM_ROW
  if (doctorOnRow(schedule, halfDayOffRow, day, ETT_TESSE_NURSE)) return true

  return ettTesseBlockingRowForVal(schedule, rowKey, day) !== null
}

/**
 * Jour adjacent (Lun-Ven) où le médecin est déjà sur Garde Nuit, ou null.
 * Le week-end est exclu des deux côtés : Ven Nuit → Sam Matin est un
 * enchaînement voulu, pas une nuit consécutive.
 */
export function adjacentWeekdayNightGuard(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
): string | null {
  const idx = DAYS.indexOf(day as (typeof DAYS)[number])
  if (idx < 0) return null
  for (const neighbour of [DAYS[idx - 1], DAYS[idx + 1]]) {
    if (!neighbour || isWeekendDay(neighbour)) continue
    if (doctorOnRow(schedule, "Garde Nuit", neighbour, doctorId)) return neighbour
  }
  return null
}

function periodsConflict(target: DayPeriod, occupied: DayPeriod): boolean {
  if (target === "meta" || occupied === "meta") return false
  if (target === occupied) return true
  if (target === "day" && (occupied === "matin" || occupied === "apm" || occupied === "day")) {
    return true
  }
  if (occupied === "day" && (target === "matin" || target === "apm" || target === "day")) {
    return true
  }
  return false
}

const WEEKDAY_NAMES = ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"]
const PROJECTED_GARDE_CLINIC = /^(Matin|Apm) - (Cs Tessée|ETT|EE|Stress|RÉEDUCATION)/

/**
 * Garde (Matin / Midi) que le médecin tient — ou tiendra après le couplage des gardes
 * de semaine — sur le créneau de `rowKey` (Cs Tessée, ETT, EE, Stress, Rééducation).
 * Le couplage recopie le médecin de la première garde pourvue (Nuit, puis Midi, puis
 * Matin) dans les gardes vides du jour : B seul en Garde Nuit tiendra donc aussi la
 * Garde Matin et la Garde Midi. Une garde saisie à la main compte de la même façon.
 * Renvoie la ligne de garde concernée, ou null.
 */
export function projectedWeekdayGardeForClinic(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
  rowKey: string,
): "Garde Matin" | "Garde Midi" | null {
  if (!WEEKDAY_NAMES.includes(day)) return null
  const m = PROJECTED_GARDE_CLINIC.exec(rowKey)
  if (!m) return null
  const gardeRow = m[1] === "Matin" ? "Garde Matin" : "Garde Midi"
  const listed = (row: string) =>
    (schedule[row]?.[day]?.value || []).filter((d) => d && isListedDoctor(d) && d !== INTERN_CODE)
  const own = listed(gardeRow)
  if (own.length) return own.includes(doctorId) ? gardeRow : null
  const anchor = ["Garde Nuit", "Garde Midi", "Garde Matin"].map(listed).find((v) => v.length)
  if (!anchor || anchor.every((d) => d === "FV")) return null
  return anchor.includes(doctorId) ? gardeRow : null
}

/**
 * Vérifie toutes les règles bloquantes pour une assignation manuelle.
 */
/** Médecins éligibles à la garde de nuit du vendredi (miroir de `NIGHT_GUARD_DAY_RULES.VENDREDI.only`). */
export const FRIDAY_NIGHT_GUARD_POOL: readonly string[] = ["B", "G", "A", "P", "Z", "H", "S", "U"]

/** Contexte hors de la semaine affichée (ex. garde de nuit du dimanche précédent). */
export type AssignmentContext = {
  previousSundayGuardDoctor?: string | null
}

export function canAssignDoctorToSlot(
  doctorId: string,
  dateStr: string,
  rowKey: string,
  day: string,
  schedule: ScheduleData,
  vacations: DoctorVacation[],
  ctx?: AssignmentContext,
): { allowed: boolean; reason?: string } {
  // Jour férié : toutes les activités fermées sauf Astreintes ATL / Gardes
  // (règle absolue, y compris pour un remplaçant en texte libre).
  const holiday = holidayNameForIsoDate(dateStr)
  if (isHolidayClosedSlot(rowKey, holiday)) {
    return { allowed: false, reason: holidayClosedReason(holiday as string) }
  }

  // Case fermée temporairement par l'admin : personne (remplaçant compris).
  if (isCellTemporarilyClosed(schedule, rowKey, day)) {
    return { allowed: false, reason: TEMPORARILY_CLOSED_REASON }
  }

  // NCT : pilotée uniquement par le calendrier NCT — fermée aux dates sans vacation ouverte.
  if (rowKey === "Hors site - NCT" && isNctClosedOnDate(dateStr)) {
    return { allowed: false, reason: "Pas de vacation NCT ce jour dans le calendrier NCT." }
  }

  // A ne fait jamais de Stress (consigne 25/12/2026).
  if (doctorId === "A" && rowKey.includes("Stress")) {
    return { allowed: false, reason: "A ne fait jamais de Stress." }
  }

  // O ne fait jamais d'ETT (consigne utilisateur).
  if (doctorId === "O" && rowKey.includes("ETT")) {
    return { allowed: false, reason: "O ne fait jamais d'ETT." }
  }

  // Rééducation du mardi après-midi : uniquement « Z compta » (remplaçant compris)
  if (isReeducComptaCell(rowKey, day) && doctorId !== REEDUC_COMPTA_DOCTOR) {
    return { allowed: false, reason: REEDUC_COMPTA_REASON }
  }

  // Remplaçant texte libre : pas de règles listées
  if (!isListedDoctor(doctorId)) {
    return { allowed: true }
  }

  // Pré-op et Entrées PSS : roulement limité (consigne 17/12/2026)
  if (isPreOpOrEntreesRow(rowKey) && !isInPreOpEntreesPool(doctorId)) {
    return {
      allowed: false,
      reason: `${doctorId} ne participe pas au roulement ${rowKey} (${PRE_OP_ENTREES_POOL.join(", ")}).`,
    }
  }

  // K est exclu d'office le Lundi et le Vendredi (règle fixe indisponibilité permanente)
  if (doctorId === "K" && (day === "LUNDI" || day === "VENDREDI")) {
    return {
      allowed: false,
      reason: "K n'est jamais présent le Lundi et le Vendredi (règle fixe).",
    }
  }

  // Jamais deux gardes de nuit consécutives en semaine (consigne 26/08/2026).
  // Le week-end est exempt : il a son propre enchaînement (Sam Matin = Ven Nuit).
  if (rowKey === "Garde Nuit" && !isWeekendDay(day)) {
    // Lundi : la nuit du dimanche précédent (semaine d'avant) compte aussi.
    if (day === "LUNDI" && ctx?.previousSundayGuardDoctor === doctorId) {
      return {
        allowed: false,
        reason: `${doctorId} est déjà de garde la nuit du dimanche précédent — jamais deux nuits consécutives.`,
      }
    }
    // Vendredi nuit : pool exclusif (O, W, M, U… jamais) — aligné `NIGHT_GUARD_DAY_RULES.VENDREDI`.
    if (day === "VENDREDI" && isListedDoctor(doctorId) && doctorId !== "FV" && !FRIDAY_NIGHT_GUARD_POOL.includes(doctorId)) {
      return {
        allowed: false,
        reason: `${doctorId} ne fait pas la garde de nuit du vendredi (réservée à ${FRIDAY_NIGHT_GUARD_POOL.join(", ")}).`,
      }
    }
    const conflict = adjacentWeekdayNightGuard(schedule, day, doctorId)
    if (conflict) {
      return {
        allowed: false,
        reason: `${doctorId} est déjà de garde la nuit du ${conflict.toLowerCase()} — jamais deux nuits consécutives.`,
      }
    }
  }

  // Stress mercredi après-midi : groupe écho uniquement (remplaçants admis plus haut)
  if (!isNurse(doctorId)) {
    const stressWed = stressWednesdayApmRefusal(rowKey, day, doctorId)
    if (stressWed) return { allowed: false, reason: stressWed }
  }

  // Mardi après-midi, semaines paires : EE1 + EE2 = Val + Dr V (V nulle part ailleurs).
  if (day === "MARDI" && rowKey.startsWith("Apm - ")) {
    const vAbsent =
      isDoctorUnavailable(TUESDAY_EE_DOCTOR, dateStr, vacations) ||
      isAbsentOnPlanning(schedule, day, TUESDAY_EE_DOCTOR)
    const tueEe = tuesdayEeVRefusal(doctorId, rowKey, day, dateStr, vAbsent)
    if (tueEe) return { allowed: false, reason: tueEe }
  }

  // Cases fermées : Stress Ven apm, EE1 matin hors jeudi, et les
  // fermetures structurelles (rééducation mardi/jeudi, Rythmo lundi/jeudi
  // matin, LFB/PSSL/NCT/Scinti/IRM hors de leurs jours).
  if (isSlotClosed(rowKey, day)) {
    return {
      allowed: false,
      reason: closedSlotReason(rowKey, day) || "Vacation fermée ce jour.",
    }
  }

  // Pas de Coro, Astreintes ATL ou Rythmo le lendemain d'une GARDE DE NUIT
  // (Pour M, O, W sur Coro/ATL, cette règle ne s'applique que lorsque les 3 sont présents ; elle tombe automatiquement si 1 ou 2 d'entre eux sont absents/en congés)
  const prevDay = previousDayName(day)
  if (prevDay && doctorOnRow(schedule, "Garde Nuit", prevDay, doctorId)) {
    const isRythmo = rowKey.includes("Rythmo")
    const isCoroOrAtl = rowKey.includes("Coro") || rowKey.includes("Astreintes ATL")

    if (isRythmo) {
      return {
        allowed: false,
        reason: `${doctorId} a fait une garde de nuit la veille (${prevDay}) — Rythmo interdit le lendemain.`,
      }
    }

    if (isCoroOrAtl) {
      if (["M", "O", "W"].includes(doctorId)) {
        const isVac = (doc: string, d: string) => {
          return isAbsentOnPlanning(schedule, d, doc)
        }
        const all3Present = ["M", "O", "W"].every((doc) => !isVac(doc, prevDay) && !isVac(doc, day))
        if (all3Present) {
          return {
            allowed: false,
            reason: `${doctorId} a fait une garde de nuit la veille (${prevDay}) et les 3 coronarographistes (M, O, W) sont présents — Coro/ATL interdit le lendemain.`,
          }
        }
      } else {
        return {
          allowed: false,
          reason: `${doctorId} a fait une garde de nuit la veille (${prevDay}) — Coro/ATL interdit le lendemain.`,
        }
      }
    }
  }

  // CH : astreintes ATL uniquement — jamais de garde
  if (doctorId === "CH") {
    if (isGardeRow(rowKey)) {
      return {
        allowed: false,
        reason: "CH n’est autorisé que pour les astreintes ATL — jamais de garde.",
      }
    }
    if (isAtlRow(rowKey) || rowKey === "Congés" || rowKey === "Vacances") {
      return { allowed: true }
    }
    return {
      allowed: false,
      reason: "CH n’est assignable que sur les lignes Astreintes ATL.",
    }
  }

  // ATL : M/O/W/CH ; FV uniquement Midi jeudi (= Coro)
  if (isAtlRow(rowKey)) {
    if (!isAtlEligibleForCell(doctorId, rowKey, day)) {
      return {
        allowed: false,
        reason:
          doctorId === "FV"
            ? "FV n’est en ATL que le jeudi après-midi (avec Coro)."
            : "Astreinte ATL réservée à M, O, W et CH (FV = Midi jeudi seulement).",
      }
    }
  }

  // Jamais d'astreinte de nuit la veille d'un NCT (consigne 23/11/2026)
  if (rowKey === "Astreintes ATL Nuit") {
    const nextDay = DAYS[DAYS.indexOf(day) + 1]
    const nextNct = nextDay ? ((schedule["Hors site - NCT"]?.[nextDay]?.value ?? []) as string[]) : []
    if (hasNctNextDay(doctorId, dateStr, nextNct)) {
      return { allowed: false, reason: `${doctorId} est au NCT le lendemain — pas d’astreinte de nuit la veille.` }
    }
  }

  // ETT Tessé : Val et personne d'autre (consigne utilisateur 28/08/2026 ;
  // remplace l'ancienne ouverture à S et B du 31/07/2026).
  if (isEttTesseRow(rowKey)) {
    if (doctorId !== ETT_TESSE_NURSE) {
      return {
        allowed: false,
        reason: `L’ETT Tessé n’est assuré que par ${ETT_TESSE_NURSE}.`,
      }
    }
    // Val prise ailleurs sur le créneau : la vacation n'a pas lieu.
    const valOn = ettTesseBlockingRowForVal(schedule, rowKey, day)
    if (valOn) {
      return {
        allowed: false,
        reason: `${ETT_TESSE_NURSE} est sur « ${valOn} » ce créneau — pas d’ETT Tessé sans elle.`,
      }
    }
  }

  // Cs Tessée : praticiens jamais concernés (consigne utilisateur 28/08/2026)
  if (isCsTesseRow(rowKey) && (CS_TESSE_EXCLUDED as readonly string[]).includes(doctorId)) {
    return {
      allowed: false,
      reason: `${doctorId} ne fait jamais de Cs Tessée.`,
    }
  }

  // NCT : pour le moment réservé à W et M (alternance du calendrier NCT).
  // Le sélecteur de la modale grise les autres médecins avec ce motif ; un
  // remplaçant texte libre reste possible (traité plus haut).
  if (rowKey === NCT_ROW && !(NCT_DOCTORS as readonly string[]).includes(doctorId)) {
    return {
      allowed: false,
      reason: `Le NCT est réservé à ${NCT_DOCTORS.join(" ou ")}.`,
    }
  }

  // IRM strictement réservé à S (consigne 26/08/2026) : la case est fermée
  // pour tout le monde, et grisée quand S est absent (voir isIrmSlotClosed).
  if (rowKey === IRM_ROW && doctorId !== IRM_DOCTOR) {
    return {
      allowed: false,
      reason: `L’IRM est strictement réservée à ${IRM_DOCTOR}.`,
    }
  }

  // Val en ETT : toujours salle 2, jamais salle 1 (consigne 26/08/2026).
  if (isNurse(doctorId) && !canNurseTakeRow(doctorId, rowKey)) {
    return {
      allowed: false,
      reason: `${doctorId} ne fait pas cette vacation (en ETT : toujours ETT salle 2).`,
    }
  }

  // Binôme infirmière/médecin (Val/Véro/Laura) sur Stress/EE (confirmé
  // utilisateur 31/07/2026) : le médecin déjà présent doit être un
  // partenaire valide pour l'infirmière qu'on ajoute (et vice versa).
  if (nurseRequiresBinome(rowKey)) {
    const currentListed = schedule[rowKey]?.[day]?.value || []
    if (isNurse(doctorId)) {
      const otherDoctor = currentListed.find((d) => !isNurse(d))
      if (otherDoctor && !isValidNursePartner(otherDoctor, rowKey, doctorId)) {
        return {
          allowed: false,
          reason: `${otherDoctor} n'est pas un partenaire valide pour ${doctorId} sur cette vacation.`,
        }
      }
    } else {
      const otherNurse = currentListed.find((d) => isNurse(d))
      if (otherNurse && !isValidNursePartner(doctorId, rowKey, otherNurse)) {
        return {
          allowed: false,
          reason: `${doctorId} n'est pas un partenaire valide pour ${otherNurse} sur cette vacation.`,
        }
      }
    }
  }

  // EE1 / EE2 : un médecin n'y est qu'en binôme avec Val ou Véro — seuls O, V, R, DAAS, U et B
  // peuvent occuper une salle EE seuls. Une infirmière présente sur les deux salles n'a
  // qu'un seul médecin partenaire (le même sur EE1 et EE2).
  if (/ - EE[12]$/.test(rowKey) && !isNurse(doctorId)) {
    const here = schedule[rowKey]?.[day]?.value || []
    const nursesHere = here.filter((d) => isNurse(d))
    // Exception : créneau EE fixe DOC022 (ex. T, EE1 mercredi après-midi) tenu seul par consigne.
    const isFixedEeSlot = DOC022_FIXED_CLINICAL_SLOTS.some(
      (f) => f.row === rowKey && f.day === day && f.doctor === doctorId,
    )
    if (nursesHere.length === 0 && !EE_SOLO_DOCTORS.includes(doctorId) && !isFixedEeSlot) {
      return {
        allowed: false,
        reason: `${doctorId} ne peut pas occuper EE seul : seuls O, V, R, DAAS, U et B le peuvent, les autres médecins sont en binôme avec Val ou Véro.`,
      }
    }
    if (nursesHere.length > 0) {
      const otherDoctor = here.find((d) => !isNurse(d) && d !== doctorId && isListedDoctor(d) && d !== "CH")
      if (otherDoctor) {
        return {
          allowed: false,
          reason: `${nursesHere[0]} n'a qu'un seul médecin en binôme sur EE (déjà ${otherDoctor}).`,
        }
      }
      const siblingRow = rowKey.endsWith("EE1") ? rowKey.replace("EE1", "EE2") : rowKey.replace("EE2", "EE1")
      const sibling = schedule[siblingRow]?.[day]?.value || []
      const sharedNurse = nursesHere.find((n) => sibling.includes(n))
      const siblingDoctor = sibling.find((d) => !isNurse(d) && isListedDoctor(d) && d !== "CH")
      if (sharedNurse && siblingDoctor && siblingDoctor !== doctorId) {
        return {
          allowed: false,
          reason: `${sharedNurse} occupe EE1 et EE2 : le même médecin (${siblingDoctor}) sur les deux salles.`,
        }
      }
    }
  }

  // Coro salle = M/O/W/FV (pas CH, pas R/V/T/G…)
  if (rowKey === "Matin - Coro" || rowKey === "Apm - Coro") {
    if (!isCoroEligibleDoctor(doctorId)) {
      return {
        allowed: false,
        reason: "Coro réservé aux coronarographistes (M, O, W, FV).",
      }
    }
    // FV n'a droit qu'à la Coro du jeudi après-midi — jamais le matin, ni
    // les autres jours (demande utilisateur : activité FV strictement
    // limitée à garde nuit lundi + coro/ATL jeudi apm).
    if (!isCoroEligibleForCell(doctorId, rowKey, day)) {
      return {
        allowed: false,
        reason: "FV n'est éligible qu'à la Coro du jeudi après-midi.",
      }
    }
    // Mercredi après-midi : M / W seulement si O est en congé (consigne 12/2026)
    const oAbsentWed =
      day === "MERCREDI" &&
      (isDoctorUnavailable("O", dateStr, vacations) || isAbsentOnPlanning(schedule, day, "O"))
    const wedRefusal = wednesdayApmCoroRefusal(doctorId, rowKey, day, oAbsentWed)
    if (wedRefusal) return { allowed: false, reason: wedRefusal }
    // Salle de coro en maintenance sur cette période (bug corrigé le
    // 31/07/2026) : la génération automatique respectait déjà cette
    // suspension, mais la saisie manuelle directe l'ignorait.
    const coroSlot = rowKey === "Matin - Coro" ? "matin" : "am"
    if (isRoomUnderMaintenanceOnDate(dateStr, coroSlot)) {
      return {
        allowed: false,
        reason: "Salle de coronarographie indisponible (maintenance) sur cette période.",
      }
    }
  }

  // Interne I : uniquement Garde Matin (associé à un médecin)
  if (doctorId === INTERN_CODE) {
    if (rowKey !== "Garde Matin") {
      return {
        allowed: false,
        reason: "L’interne I n’est assignable que sur Garde Matin (avec un médecin).",
      }
    }
    return { allowed: true }
  }

  if (isAbsenceRow(rowKey)) {
    return { allowed: true }
  }
  if (isDoctorUnavailable(doctorId, dateStr, vacations)) {
    return {
      allowed: false,
      reason: `${doctorId} est en congés ce jour — assignation impossible.`,
    }
  }
  if (doctorOnRow(schedule, "Congrès", day, doctorId)) {
    return { allowed: false, reason: `${doctorId} est en congrès ce jour — assignation impossible.` }
  }
  // Note: la ligne Congés est reconstruite depuis doctor_vacations ; on ne bloque
  // plus sur une case Congés orpheline (sinon S reste inutilisable après modification).

  // Garde week-end avec remplaçant : toujours autoriser l’association avec un médecin listé
  // (ignore ½-off et exclusion mutuelle de créneau pour cette case).
  if (isGardeRow(rowKey) && isWeekendDay(day) && cellHasRemplacant(schedule, rowKey, day)) {
    return { allowed: true }
  }

  // Coro / Rythmo / Rééducation interdits si déjà Garde Matin + I
  if (wouldBePairedWithIntern(schedule, day, doctorId, rowKey) && isInternForbiddenMorningClinical(rowKey)) {
    return {
      allowed: false,
      reason: `${doctorId} est en Garde Matin avec I — Coro / Rythmo interdits le matin.`,
    }
  }

  const targetPeriod = periodOfRow(rowKey, day, schedule)
  const compatCtx: CompatibilityContext = { schedule, day, doctorId, targetRow: rowKey }

  if (doctorOnRow(schedule, HALF_DAY_OFF_MATIN_ROW, day, doctorId)) {
    const isAstreinteOrGarde = rowKey.includes("Astreintes ATL") || rowKey.includes("Garde")
    if (!isAstreinteOrGarde && (targetPeriod === "matin" || targetPeriod === "day")) {
      return {
        allowed: false,
        reason: `${doctorId} est en ½ journée off Matin — pas d’activité le matin.`,
      }
    }
  }

  if (doctorOnRow(schedule, HALF_DAY_OFF_APM_ROW, day, doctorId)) {
    // Règle d'exception : M/W sur Coro Apm ou ATL Midi le mercredi, ou toute Astreinte/Garde
    const isAstreinteOrGarde = rowKey.includes("Astreintes ATL") || rowKey.includes("Garde")
    const isWednesdayCoroApmBypass =
      day === "MERCREDI" &&
      (doctorId === "M" || doctorId === "W") &&
      (rowKey === "Apm - Coro" || rowKey === "Astreintes ATL Midi")
    // Exception Z (demande utilisateur) : la ½ off apm affichée le lendemain
    // d'une garde de nuit reste un simple repère visuel modifiable pour Z —
    // elle ne bloque plus ses affectations, contrairement aux autres
    // médecins. Ne s'applique PAS à l'off habituel du mercredi de Z (un
    // vrai jour de repos, pas une récupération de garde) : on ne bypass que
    // lorsque ce n'est pas déjà son off habituel ce jour-là.
    const isZRecoveryBypass = doctorId === "Z" && !hasHabitualAfternoonOff("Z", day)

    if (
      !isAstreinteOrGarde &&
      !isWednesdayCoroApmBypass &&
      !isZRecoveryBypass &&
      (targetPeriod === "apm" || targetPeriod === "day")
    ) {
      return {
        allowed: false,
        reason: `${doctorId} est en ½ journée off Après-midi — pas d’activité l’après-midi.`,
      }
    }
  }

  if (rowKey === HALF_DAY_OFF_MATIN_ROW || rowKey === HALF_DAY_OFF_APM_ROW) {
    return { allowed: true }
  }

  if (
    (rowKey.includes("Astreintes ATL Midi") || (rowKey.includes("Coro") && (rowKey.includes("Apm") || rowKey.includes("Midi")))) &&
    ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"].includes(day) &&
    dateStr
  ) {
    const d = new Date(dateStr)
    if (!Number.isNaN(d.getTime())) {
      const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4))
      const dayJan4 = jan4.getUTCDay() || 7
      const mon1 = new Date(jan4.getTime() - (dayJan4 - 1) * 86400000)
      const weekNum = Math.floor((d.getTime() - mon1.getTime()) / (7 * 86400000)) + 1
      if (weekNum >= 31 && weekNum <= 34) {
        return {
          allowed: false,
          reason: "Astreinte ATL Midi et Coro AM fermées de S31 à S34 inclus.",
        }
      }
    }
  }

  if (rowKey === LFB_ROW) {
    const gardeBlock = isLfbCdlBlockedByGarde(
      schedule,
      day,
      doctorId,
      periodOfRow(rowKey, day, schedule),
    )
    if (gardeBlock.blocked) return { allowed: false, reason: gardeBlock.reason }
  }

  if (GARDE_ROWS.includes(rowKey as (typeof GARDE_ROWS)[number])) {
    const offSite = offSitePeriodForDoctor(schedule, day, doctorId)
    if (offSite && offSiteBlocksGardeSameDay(offSite.period, rowKey)) {
      return {
        allowed: false,
        reason: `${doctorId} est en ${offSite.row.replace(OFF_SITE_ROW_PREFIX, "")} sur ce créneau — garde impossible (passez le hors site sur l’autre demi-journée, ou retirez-le).`,
      }
    }
    const nextDay = DAYS[DAYS.indexOf(day as (typeof DAYS)[number]) + 1]
    if (
      nextDay &&
      doctorOnRow(schedule, LFB_ROW, nextDay, doctorId)
    ) {
      return {
        allowed: false,
        reason: `${doctorId} est en LFB le lendemain (${nextDay}) — garde impossible.`,
      }
    }
  }

  // Exclusion mutuelle (sauf paires ATL+Coro, ETT, Garde Matin+I, S+I+IRM, garde↔IRM)
  if (targetPeriod !== "meta") {
    for (const otherRow of Object.keys(schedule)) {
      if (otherRow === rowKey) continue
      if (periodOfRow(otherRow, day, schedule) === "meta") continue
      if (!doctorOnRow(schedule, otherRow, day, doctorId)) continue
      // Vacation fermée ce jour : un reste invisible n'occupe pas le médecin
      if (isSlotClosed(otherRow, day)) continue
      if (!periodsConflict(targetPeriod, periodOfRow(otherRow, day, schedule))) continue
      if (areCompatibleSamePeriod(rowKey, otherRow, compatCtx)) continue
      // Admin assigne une garde : l’IRM fixe cède le créneau (strips le retireront)
      if (gardeDisplacesIrm(rowKey, otherRow)) continue
      return {
        allowed: false,
        reason: `${doctorId} est déjà sur « ${otherRow} » — pas deux tâches sur le même créneau (sauf ATL+Coro, ETT/EE 1+2, ou Garde Matin+I).`,
      }
    }
  }

  // Médecin de garde ce jour (garde saisie ou recopiée par le couplage Nuit → Matin / Midi) :
  // pas de Cs Tessée / ETT / EE / Stress / Rééducation sur le créneau de sa garde.
  const projectedGarde = projectedWeekdayGardeForClinic(schedule, day, doctorId, rowKey)
  if (projectedGarde && !doctorOnRow(schedule, projectedGarde, day, doctorId)) {
    if (!areCompatibleSamePeriod(rowKey, projectedGarde, { ...compatCtx, targetRow: projectedGarde })) {
      return {
        allowed: false,
        reason: `${doctorId} est de garde ce jour — il tiendra aussi la « ${projectedGarde} » : pas de « ${rowKey} » sur ce créneau.`,
      }
    }
  }

  return { allowed: true }
}

/** Doublon Cs (2× même case) ou ETT/EE (les deux salles) → exposant ². */
export function isDoctorDoublonInCell(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
  rowKey: string,
): boolean {
  if (!isListedDoctor(doctorId)) return false

  if (isDoublonEligibleRow(rowKey)) {
    return countDoctorInCell(schedule, rowKey, day, doctorId) >= 2
  }

  const pair = roomDoublonPairForRow(rowKey)
  if (pair) {
    const [a, b] = pair
    return doctorOnRow(schedule, a, day, doctorId) && doctorOnRow(schedule, b, day, doctorId)
  }

  return false
}

export function formatDoctorWithDoublon(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
  rowKey: string,
): string {
  const base = isDoctorDoublonInCell(schedule, day, doctorId, rowKey)
    ? `${doctorId}²`
    : doctorId
  const eto = rythmoEtoLabelSuffix(schedule, rowKey, day, doctorId)
  const labelled = eto === "half" ? `${base}/2` : eto === "eto" ? `${base} (ETO)` : appendSpecialDoctorLabel(base, rowKey, day, doctorId)
  // Nombre de patients (ex. médecin de Garde Matin en Cs PSS : « B (4) »)
  const patients = schedule[rowKey]?.[day]?.patientCounts?.[doctorId]
  return patients ? `${labelled} (${patients})` : labelled
}

/**
 * Applique le créneau hors site d'une case sur le reste de la journée : retire
 * les médecins de cette case des vacations désormais incompatibles.
 *
 * Sert au sélecteur Matin / Après-midi / Journée : basculer sur « Journée »
 * **impose** la restriction (les tâches de l'autre demi-journée sont retirées),
 * basculer sur « Matin » ou « Après-midi » la **lève** (rien à retirer, la
 * demi-journée libérée redevient simplement assignable).
 *
 * Gardes, astreintes, congés et ½ journées off ne sont **jamais** touchés :
 * ce sont des engagements plus forts qu'une vacation hors site, et les retirer
 * en silence serait dangereux. Ils sont signalés à l'appelant via `conflicts`.
 */
export function applyOffSiteSlotRestriction(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
): {
  next: ScheduleData
  removed: Array<{ row: string; doctor: string }>
  conflicts: Array<{ row: string; doctor: string }>
} {
  const removed: Array<{ row: string; doctor: string }> = []
  const conflicts: Array<{ row: string; doctor: string }> = []
  if (!isOffSiteRow(rowKey)) return { next: schedule, removed, conflicts }

  const period = periodOfRow(rowKey, day, schedule)
  if (period === "meta") return { next: schedule, removed, conflicts }

  let next = schedule
  const doctors = (schedule[rowKey]?.[day]?.value || []).filter(isListedDoctor)

  for (const doctorId of doctors) {
    for (const otherRow of Object.keys(next)) {
      if (otherRow === rowKey) continue
      if (!doctorOnRow(next, otherRow, day, doctorId)) continue
      const otherPeriod = periodOfRow(otherRow, day, next)
      if (otherPeriod === "meta") continue
      if (!periodsConflict(period, otherPeriod)) continue
      if (areCompatibleSamePeriod(rowKey, otherRow, { schedule: next, day, doctorId })) continue

      if (isGardeRow(otherRow) || isAtlRow(otherRow)) {
        conflicts.push({ row: otherRow, doctor: doctorId })
        continue
      }
      next = stripDoctorFromRow(next, otherRow, day, doctorId)
      removed.push({ row: otherRow, doctor: doctorId })
    }
  }

  return { next, removed, conflicts }
}

export function stripDoctorFromRow(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
  doctorId: string,
): ScheduleData {
  if (!schedule[rowKey]?.[day]) return schedule
  const cell = schedule[rowKey][day]
  const values = cell.value || []
  if (!values.includes(doctorId)) return schedule
  const filtered = values.filter((d) => d !== doctorId)
  return {
    ...schedule,
    [rowKey]: {
      ...schedule[rowKey],
      [day]: {
        ...cell,
        value: filtered,
        type: filtered.length ? "doctor" : "empty",
      },
    },
  }
}

/**
 * Applique les strips bloquants (½-off, exclusion créneau, LFB vs garde).
 * Ne touche pas Congés / Notes. Idempotent.
 * Préserve Garde Matin + I + cliniques autorisées (+ IRM pour S+I).
 * Garde sans I remplace l’IRM sur le même créneau.
 */
export function applySlotBlockingStrips(schedule: ScheduleData): ScheduleData {
  let next = schedule

  for (const day of DAYS) {
    for (const doctorId of collectDoctorsOnDay(next, day)) {
      if (!isListedDoctor(doctorId) || doctorId === "CH" || doctorId === INTERN_CODE) continue

      if (doctorOnRow(next, HALF_DAY_OFF_MATIN_ROW, day, doctorId)) {
        for (const row of Object.keys(next)) {
          const p = periodOfRow(row, day, next)
          if (p === "matin" || p === "day") {
            const isAstreinteOrGarde = row.includes("Astreintes ATL") || isGardeRow(row)
            if (isAstreinteOrGarde) continue
            next = stripDoctorFromRow(next, row, day, doctorId)
          }
        }
      }

      if (doctorOnRow(next, HALF_DAY_OFF_APM_ROW, day, doctorId)) {
        // Exception Z (demande utilisateur) : ne pas retirer Z des autres
        // cases l'après-midi quand cette ½ off vient de la récupération
        // post-garde (pas son off habituel du mercredi) — voir la même
        // exception dans isSlotAllowed ci-dessus.
        const isZRecoveryBypass = doctorId === "Z" && !hasHabitualAfternoonOff("Z", day)
        if (!isZRecoveryBypass) {
          for (const row of Object.keys(next)) {
            const p = periodOfRow(row, day, next)
            if (p === "apm" || p === "day") {
              const isAstreinteOrGarde = row.includes("Astreintes ATL") || isGardeRow(row)
              if (isAstreinteOrGarde) continue
              next = stripDoctorFromRow(next, row, day, doctorId)
            }
          }
        }
      }

      if (isAbsentOnPlanning(next, day, doctorId)) {
        for (const row of Object.keys(next)) {
          if (isAbsenceRow(row) || row === "Notes du jour") continue
          next = stripDoctorFromRow(next, row, day, doctorId)
        }
      }

      for (const offSiteRow of [LFB_ROW]) {
        if (!doctorOnRow(next, offSiteRow, day, doctorId)) continue
        const period = periodOfRow(offSiteRow, day, next)
        if (isLfbCdlBlockedByGarde(next, day, doctorId, period).blocked) {
          next = stripDoctorFromRow(next, offSiteRow, day, doctorId)
        }
      }

      // Strip Coro / Rythmo du matin si Garde Matin + I (l'après-midi reste possible)
      if (isPairedWithInternOnGardeMatin(next, day, doctorId)) {
        for (const row of Object.keys(next)) {
          if (isInternForbiddenMorningClinical(row)) {
            next = stripDoctorFromRow(next, row, day, doctorId)
          }
        }
      }

      // Visite du matin : la Cs Tessée du matin saute (sauf saisie manuelle / forcée).
      if (doctorOnRow(next, VISITE_ROW, day, doctorId) && doctorOnRow(next, CS_TESSEE_MATIN_ROW, day, doctorId)) {
        const cs = next[CS_TESSEE_MATIN_ROW]?.[day]
        if (!cs?.manualAssignment && !(cs?.forced ?? []).includes(doctorId)) {
          next = stripDoctorFromRow(next, CS_TESSEE_MATIN_ROW, day, doctorId)
        }
      }

      next = resolvePeriodConflicts(next, day, doctorId, "matin")
      next = resolvePeriodConflicts(next, day, doctorId, "apm")
      next = resolvePeriodConflicts(next, day, doctorId, "nuit")
      next = resolvePeriodConflicts(next, day, doctorId, "day")

      // Hors-site « day » incompatible avec matin/apm (et inversement)
      // Un hors site en demi-journée est déjà classé matin/apm par periodOfRow.
      const onDay = Object.keys(next).some(
        (row) => periodOfRow(row, day, next) === "day" && doctorOnRow(next, row, day, doctorId),
      )
      // Vacations non bloquantes (Pré-op, Entrées PSS, Visite) : compatibles avec un hors site
      // journée — jamais retirées pour ce motif (ex. G en LFB le jeudi et au Pré-op).
      const onMatinApm = Object.keys(next).some((row) => {
        const p = periodOfRow(row, day, next)
        return (p === "matin" || p === "apm") && !isNonBlockingRow(row) && doctorOnRow(next, row, day, doctorId)
      })
      if (onDay && onMatinApm) {
        // S+I+IRM : ne pas stripper l’IRM (même si classé day sur un autre jour)
        const preserveIrm =
          doctorId === "S" &&
          isPairedWithInternOnGardeMatin(next, day, doctorId) &&
          doctorOnRow(next, IRM_ROW, day, doctorId)

        // Priorité aux gardes / ATL / Coro (matin-apm) sur LFB…
        const hasHighMatinApm = Object.keys(next).some((row) => {
          const p = periodOfRow(row, day, next)
          if (p !== "matin" && p !== "apm") return false
          if (!doctorOnRow(next, row, day, doctorId)) return false
          return conflictPriority(row) >= 75
        })
        if (hasHighMatinApm) {
          for (const row of Object.keys(next)) {
            if (periodOfRow(row, day, next) !== "day") continue
            if (preserveIrm && row === IRM_ROW) continue
            next = stripDoctorFromRow(next, row, day, doctorId)
          }
        } else {
          for (const row of Object.keys(next)) {
            const p = periodOfRow(row, day, next)
            if ((p === "matin" || p === "apm") && !isNonBlockingRow(row)) {
              next = stripDoctorFromRow(next, row, day, doctorId)
            }
          }
        }
      }
    }
  }

  return next
}

function collectDoctorsOnDay(schedule: ScheduleData, day: string): string[] {
  const set = new Set<string>()
  for (const row of Object.keys(schedule)) {
    for (const d of schedule[row]?.[day]?.value || []) {
      if (d) set.add(d)
    }
  }
  return [...set]
}

function conflictPriority(rowKey: string): number {
  if (rowKey.startsWith("Garde ")) return 100
  if (rowKey.startsWith("Astreintes ATL")) return 80
  if (rowKey.includes("Coro")) return 75
  if (rowKey === HALF_DAY_OFF_MATIN_ROW || rowKey === HALF_DAY_OFF_APM_ROW) return 90
  if (rowKey === "Congés") return 95
  return 10
}

function resolvePeriodConflicts(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
  period: DayPeriod,
): ScheduleData {
  if (period === "meta") return schedule
  const occupied = Object.keys(schedule).filter(
    (row) => periodOfRow(row, day, schedule) === period && doctorOnRow(schedule, row, day, doctorId),
  )
  if (occupied.length <= 1) return schedule

  const ctx: CompatibilityContext = { schedule, day, doctorId }
  const sorted = [...occupied].sort((a, b) => conflictPriority(b) - conflictPriority(a))
  const keep = new Set<string>()
  keep.add(sorted[0])
  for (const row of sorted.slice(1)) {
    // Visite + Cs Tessée : traité à part (la Cs Tessée saute, jamais la Visite).
    const ok = [...keep].every((k) => isVisiteCsTesseePair(k, row) || areCompatibleSamePeriod(k, row, ctx))
    if (ok) keep.add(row)
  }

  let next = schedule
  for (const row of occupied) {
    if (!keep.has(row)) {
      // Garde sans I remplace IRM ; S+I conserve IRM
      if (
        row === IRM_ROW &&
        doctorId === "S" &&
        isPairedWithInternOnGardeMatin(next, day, doctorId)
      ) {
        keep.add(row)
        continue
      }
      // Garde week-end + remplaçant : ne pas retirer le médecin associé
      if (isGardeRow(row) && isWeekendDay(day) && cellHasRemplacant(next, row, day)) {
        keep.add(row)
        continue
      }
      next = stripDoctorFromRow(next, row, day, doctorId)
    }
  }
  return next
}
