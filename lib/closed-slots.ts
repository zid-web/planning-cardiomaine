/**
 * Cases de vacation **fermées** (grisées, jamais assignables) — indépendantes
 * des congés et des blocages de créneau.
 *
 * Point d’entrée unique `isSlotClosed(row, day)`, utilisé par :
 * - `canAssignDoctorToSlot` (refus d’assignation + message),
 * - `isCellBlocked` côté UI (case grisée),
 * - `applyClosedSlotsClear` (vidage structurel des cases fermées).
 *
 * Y sont regroupées les fermetures Stress (vendredi après-midi,
 * historique) et EE1 matin (consigne utilisateur 26/08/2026 : EE1 n’ouvre le
 * matin que le **jeudi**).
 *
 * S’y ajoutent les fermetures **structurelles** (`STRUCTURAL_CLOSED_SLOTS`) :
 * les jours où la vacation n’existe tout simplement pas (rééducation jeudi, LFB/PSSL/NCT hors jeudi, Scinti jeudi et vendredi,
 * IRM hors lundi/vendredi, Rythmo lundi et jeudi matin). Elles n’étaient
 * jusqu’ici déclarées que dans l’affichage (`isCellBlocked`) : le moteur les
 * ignorait, si bien qu’un résultat de solveur ou un import pouvait poser un
 * médecin sur une case grisée. La case restait vide à l’écran, mais son
 * occupant invisible bloquait ce médecin partout ailleurs sur le créneau.
 *
 * Ces fermetures sont **non destructives** : elles refusent les nouvelles
 * assignations, mais ne vident pas les cases déjà enregistrées
 * (`applyClosedSlotsClear` ne parcourt que `CLOSED_SLOTS`).
 */

import { DAYS } from "@/lib/constants"
import { isStressSlotClosed } from "@/lib/stress-rules"
import type { ScheduleData } from "@/lib/types"

export const EE1_MATIN_ROW = "Matin - EE1"

/**
 * EE1 matin fermée lundi, mardi, mercredi et vendredi — seul le **jeudi**
 * matin reste ouvert (consigne utilisateur 26/08/2026).
 */
export const EE1_MATIN_CLOSED_DAYS = ["LUNDI", "MARDI", "MERCREDI", "VENDREDI"] as const

/** Table déclarative des fermetures : ligne → jours fermés. */
export const CLOSED_SLOTS: Record<string, readonly string[]> = {
  [EE1_MATIN_ROW]: EE1_MATIN_CLOSED_DAYS,
}

/**
 * Jours où la vacation **n’a pas lieu**, par clé de ligne exacte.
 * Miroir de ce que l’affichage grisait déjà — désormais source unique.
 */
export const STRUCTURAL_CLOSED_SLOTS: Record<string, readonly string[]> = {
  // Mardi après-midi ouvert : « Z compta » (consigne 17/12/2026, lib/reeduc-compta.ts)
  "Apm - RÉEDUCATION": ["JEUDI"],
  "Matin - Rythmo": ["LUNDI", "JEUDI"],
  // « Hors site » : plus aucune fermeture structurelle (consigne utilisateur) — toutes ces
  // cases sont librement modifiables ou vides. Seule exception : « Hors site - NCT »,
  // ouverte uniquement les dates présentes dans le calendrier NCT (voir lib/nct-calendar.ts).
}

/**
 * Jours habituels des vacations hors site. Ne ferme **aucune** case (l'admin peut y
 * saisir ou vider librement) : sert uniquement à écarter les *propositions du solveur*
 * posées un jour où la vacation n'a pas lieu d'habitude.
 */
export const HORS_SITE_USUAL_DAYS: Record<string, readonly string[]> = {
  "Hors site - LFB": ["JEUDI"],
  "Hors site - PSSL": ["JEUDI"],
  "Hors site - Scinti": ["LUNDI", "MARDI", "MERCREDI"],
  "Hors site - IRM": ["LUNDI", "VENDREDI"],
}

export function isOutsideUsualHorsSiteDay(rowKey: string, day: string): boolean {
  const usual = HORS_SITE_USUAL_DAYS[rowKey]
  return Boolean(usual) && !usual.includes(day)
}

/** Lignes hors site grisées quand elles sont inoccupées hors de leurs jours d'affectation. */
const IDLE_GREY_ROWS = [
  "Hors site - LFB",
  "Hors site - PSSL",
  "Hors site - IRM",
  "Hors site - Scinti",
] as const

/**
 * Case hors site **inoccupée** un jour hors affectation (LFB/PSSL jeudi, IRM lundi et
 * vendredi, Scinti lundi à mercredi) : grisée à l'affichage, mais toujours modifiable — dès qu'un médecin y est saisi, elle
 * redevient normale. (NCT : grisée selon le calendrier NCT, voir `isNctClosedOnDate`.)
 */
export function isIdleHorsSiteGrey(rowKey: string, day: string, hasAssignee: boolean): boolean {
  return (
    !hasAssignee &&
    (IDLE_GREY_ROWS as readonly string[]).includes(rowKey) &&
    isOutsideUsualHorsSiteDay(rowKey, day)
  )
}

/** Motif affiché pour une fermeture structurelle. */
const STRUCTURAL_CLOSED_REASONS: Record<string, string> = {
  "Apm - RÉEDUCATION": "Pas de rééducation le jeudi.",
  "Matin - Rythmo": "Rythmo non disponible le lundi matin et le jeudi matin.",
}

/** La vacation est-elle structurellement absente ce jour-là ? */
export function isStructurallyClosed(rowKey: string, day: string): boolean {
  return (STRUCTURAL_CLOSED_SLOTS[rowKey] || []).includes(day)
}

/** La case est-elle fermée (grisée / non assignable) ? */
export function isSlotClosed(rowKey: string, day: string): boolean {
  if (isStressSlotClosed(rowKey, day)) return true
  if (isStructurallyClosed(rowKey, day)) return true
  return (CLOSED_SLOTS[rowKey] || []).includes(day)
}

/** Motif de refus affiché quand la case est fermée. */
export function closedSlotReason(rowKey: string, day: string): string | null {
  if (isStressSlotClosed(rowKey, day)) {
    return "Pas de vacation Stress le vendredi après-midi."
  }
  if (isStructurallyClosed(rowKey, day)) {
    return STRUCTURAL_CLOSED_REASONS[rowKey] || `Vacation « ${rowKey} » fermée le ${day.toLowerCase()}.`
  }
  if ((CLOSED_SLOTS[rowKey] || []).includes(day)) {
    if (rowKey === EE1_MATIN_ROW) {
      return "EE1 n’ouvre le matin que le jeudi — utilisez EE2."
    }
    return `Vacation « ${rowKey} » fermée le ${day.toLowerCase()}.`
  }
  return null
}

/**
 * Vide les cases fermées de la table `CLOSED_SLOTS` (idempotent).
 * Volontairement limitée à `CLOSED_SLOTS` : les fermetures structurelles
 * refusent les nouvelles assignations sans effacer l’existant.
 */
export function applyClosedSlotsClear(schedule: ScheduleData): ScheduleData {
  let next = schedule
  for (const [rowKey, closedDays] of Object.entries(CLOSED_SLOTS)) {
    if (!next[rowKey]) continue
    for (const day of DAYS) {
      if (!closedDays.includes(day)) continue
      const cell = next[rowKey][day]
      if (!cell || (cell.value || []).length === 0) continue
      next = {
        ...next,
        [rowKey]: {
          ...next[rowKey],
          [day]: { ...cell, value: [], type: "empty" },
        },
      }
    }
  }
  return next
}

/** Case fermée temporairement par l'admin (`CellData.closed`). */
export function isCellTemporarilyClosed(schedule: ScheduleData | null | undefined, rowKey: string, day: string): boolean {
  return Boolean(schedule?.[rowKey]?.[day]?.closed)
}

export const TEMPORARILY_CLOSED_REASON = "Case fermée temporairement (rouvrir la case pour y affecter un médecin)."

/**
 * Vide les cases fermées temporairement (idempotent) : rien ne peut y être posé.
 * `source` : planning d'où lire les fermetures (par défaut `schedule`) — permet de
 * rétablir une fermeture qu'une règle aurait réécrite en recréant la case.
 */
export function applyTemporaryClosedClear(schedule: ScheduleData, source: ScheduleData = schedule): ScheduleData {
  let next = schedule
  for (const [rowKey, days] of Object.entries(source)) {
    if (!days) continue
    for (const [day, src] of Object.entries(days)) {
      if (!src?.closed || src.autoClosed) continue // fermeture auto : recalculée à chaque passage
      const cell = next[rowKey]?.[day] ?? src
      if (
        cell.closed &&
        cell.manuallyCleared &&
        (cell.value || []).length === 0 &&
        !cell.remplacant &&
        !cell.forced &&
        !cell.patientCounts
      ) continue
      next = {
        ...next,
        [rowKey]: {
          ...next[rowKey],
          [day]: {
            ...cell,
            value: [],
            type: "empty",
            closed: true,
            manuallyCleared: true,
            manualAssignment: false,
            remplacant: undefined,
            forced: undefined,
            patientCounts: undefined,
          },
        },
      }
    }
  }
  return next
}
