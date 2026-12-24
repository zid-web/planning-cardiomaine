import { applyEntreesPssRules } from "@/lib/entrees-pss"
import { restoreForcedAssignments } from "@/lib/forced-assignments"
import { applyWednesdayApmCoroRule } from "@/lib/coro-wednesday"
import { TUESDAY_EE_DOCTOR, applyTuesdayEeVRule } from "@/lib/tuesday-ee-v"
import { isDoctorUnavailable } from "@/lib/assignment-validation"
import { applyGardeMatinInternAndCsPss, applyGardePriorityOverClinics, applySGardePriorityOverEttPed, applyUGardePriorityOverCsTessee } from "@/lib/garde-matin-rules"
import { applyHolidayClosedClear } from "@/lib/holiday-closed"
import { INTERN_CODE } from "@/lib/slot-blocking"
import { DAYS } from "@/lib/constants"
import { isListedDoctor } from "@/lib/doctor-code"
import {
  ACTIVITY_MAINTENANCE_ROW_KEYS,
  isActivitySuspendedInWeek,
  isActivitySuspendedOnDate,
  type ActivityMaintenanceActivity,
} from "@/lib/activity-maintenance"
import { applyReeducCompta, releaseReeducCompta } from "@/lib/reeduc-compta"
import {
  applyFixedClinicalAssignments,
  applyNurseFixedAssignments,
  restoreValFixedAssignments,
  restoreNurseFixedAssignments,
  clearFixedAssigneesOnVacation,
  dateStrForWeekDay,
  isDoctorOnVacationForFixed,
  isOddIsoWeek,
  mondayOfIsoWeekKey,
} from "@/lib/fixed-assignments"
import {
  isAtlEligibleForCell,
  isCoroEligibleDoctor,
  isCoroEligibleForCell,
  isCsPssEligibleDoctor,
} from "@/lib/group-clinical-rules"
import {
  applyHabitualHalfDaysOff,
  applyNightGuardRecoveryOffs,
} from "@/lib/half-day-off"
import { getNctCalendar } from "@/lib/nct-calendar"
import { applyAtlNightCalendarToWeek, applyWeekendComboFromGardes } from "@/lib/atl-night-calendar"
import type { CellData, DoctorVacation, ScheduleData } from "@/lib/types"
import { applyClosedSlotsClear, applyTemporaryClosedClear } from "@/lib/closed-slots"
import { lfbDoctorForWeekNum } from "@/lib/week-generation-params"
import type { EquityCounts } from "@/lib/equity-tracking"
import { adjacentWeekdayNightGuard, applySlotBlockingStrips } from "@/lib/slot-blocking"
import { applyStressAndDRules } from "@/lib/stress-rules"
import { ensureNurseDoctorBinomeProposals, ensureValOnBothEeRooms, mirrorEeDoctorForSharedNurse } from "@/lib/nurse-rules"
import { applyWeekendWomRules, isRemplacantOnlyWeekendGarde } from "@/lib/weekend-wom-rules"
import { chNightWeekdaysForWeek, isChAstreinteWeek } from "@/lib/astreinte-cycle"
import {
  mergeVacancesIntoConges,
  populateCongesRowFromVacations,
  stripDoctorsOnLeaveFromOtherRows,
} from "@/lib/vacation-congés-mapper"

/**
 * Lignes / règles structurelles — toujours injectées dans le planning
 * (sans passer par « Générer »).
 */
export const STRUCTURAL_CONSTRAINT_NOTES = [
  "IRM = S (Lundi + Vendredi)",
  "FV = Garde Nuit Lundi + Coro Jeudi apm",
  "DAAS = Apm EE2 Lundi",
  "Rythmo = calendrier A/P/U selon semaine impaire/paire (voir rythmoFixedSlotsForWeek)",
  "Visite = rotation U → A → B",
  "½ journée off habituelles",
  "½ journée off récupération après Garde Nuit (pas Ven→Sam : Sam Matin = Ven Nuit)",
  "Congés depuis doctor_vacations + retrait absents",
  "NCT calendrier (W/M)",
  "LFB Jeudi rotation H/S/G (désignable avant Générer ; sautée si LFB suspendue)",
  "VISITE U/A/B + PSSL B(jeudi)/Z(mardi) désignables avant Générer",
  "Suspensions activity_maintenance : NCT S31–S36 ; PSSL/LFB S28–S36 (2026)",
  "CH = Astreinte ATL uniquement (nuit Lun–Ven selon roulement + ATL weekend semaines CH ; roulement inversé dès 2027-W01 ; échange manuel CH ↔ W/O/M conservé) — jamais Garde Matin/Midi/Nuit",
  "ATL Matin/Midi Lun–Ven = même médecin que Coro matin / Coro apm",
  "ATL Matin/Midi/Soir = M/O/W/CH ; FV = ATL Midi jeudi seulement (= Coro)",
  "Gardes Lun-Ven : Matin/Midi/Nuit au même médecin (cases vides only) ; jamais deux nuits consécutives",
  "IRM strictement réservée à S (case grisée si S absent)",
  "Vacations non bloquantes : Entrées PSS, Pré-op, Matin - Visite (autre tâche possible le même créneau)",
  "Weekend Garde : Sam Matin = Ven Nuit (+ associé Sam Midi/Nuit) ; Sam Midi=Nuit ; Dim Matin=Midi=Nuit",
  "Weekend ATL : Sam Matin=Midi=Nuit ; Dim Matin=Midi=Nuit (un médecin / jour)",
  "Nuits ATL W/O/M : pas de nuits consécutives Lun–Ven (weekend exempt ; CH exempt)",
  "Cases fermées : Stress Ven apm ; EE1 matin sauf jeudi ; Stress Mer apm = groupe écho (H, Z, G, B, S) + K ou remplaçant",
  "Blocages créneau : congés, ½-off, 1 tâche/matin|apm (sauf ATL+Coro, ETT 1+2, EE1+EE2), LFB hors garde J/J+1 ; doublon Cs=2× case, ETT/EE=2 salles",
] as const

const WEEKDAYS = ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"] as const
const WEEKEND = ["SAMEDI", "DIMANCHE"] as const
const ATL_ROWS = ["Astreintes ATL Matin", "Astreintes ATL Midi", "Astreintes ATL Nuit"] as const
const GARDE_PERIOD_ROWS = ["Garde Matin", "Garde Midi", "Garde Nuit"] as const

/**
 * Roulement CH / WOM : voir `lib/astreinte-cycle.ts`.
 * - semaine CH  : CH = nuits Lun/Mar/Ven + weekend ATL complet ; W/O/M = nuits Mer/Jeu
 * - semaine WOM : CH = nuits Mer/Jeu ; W/O/M = nuits Lun/Mar/Ven + weekend ATL complet
 * Jusqu'à 2026 : semaine CH = n° ISO impair. À partir de 2027-W01 : inversé
 * (S1 2027 = semaine WOM).
 */
export { isOddIsoWeek, chNightWeekdaysForWeek }

function ensureDoctorInCell(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
  doctor: string,
): ScheduleData {
  if (!schedule[rowKey]?.[day]) return schedule
  const cell = schedule[rowKey][day]
  const values = cell.value || []
  // Déjà présent : ne pas toucher au status (sinon une proposition « Prop. »
  // pending sur ATL Nuit / week-end serait forcée en validated et perdrait le violet).
  if (values.includes(doctor)) return schedule
  return {
    ...schedule,
    [rowKey]: {
      ...schedule[rowKey],
      [day]: {
        ...cell,
        value: [...values, doctor],
        type: "doctor",
        // Injection structurelle : préserver pending (proposition Générer), sinon validated.
        status: cell.status === "pending" ? "pending" : "validated",
      },
    },
  }
}

function removeDoctorFromCell(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
  doctor: string,
): ScheduleData {
  if (!schedule[rowKey]?.[day]) return schedule
  const cell = schedule[rowKey][day]
  const values = cell.value || []
  if (!values.includes(doctor)) return schedule
  const filtered = values.filter((d) => d !== doctor)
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

/** Case saisie par un admin : le roulement CH ne la réécrit pas. */
function isAdminOwnedCell(cell: CellData | undefined): boolean {
  if (!cell) return false
  if (cell.manuallyCleared) return true
  return Boolean(cell.manualAssignment) && (cell.value?.length ?? 0) > 0
}

/**
 * Case du roulement CH (nuit Lun–Ven ou ATL week-end) : CH y est ajouté s'il
 * manque, sauf si l'admin a saisi ou vidé la case (ex. W à la place de CH
 * après un échange) — elle reste alors intacte.
 */
function placeChOnCycleCell(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
): ScheduleData {
  if (isAdminOwnedCell(schedule[rowKey]?.[day])) return schedule
  return ensureDoctorInCell(schedule, rowKey, day, "CH")
}

/**
 * Case hors roulement CH : CH n'y est retiré que s'il ne vient pas d'une
 * saisie admin (échange CH ↔ W/O/M conservé).
 */
function removeChOffCycle(schedule: ScheduleData, rowKey: string, day: string): ScheduleData {
  if (isAdminOwnedCell(schedule[rowKey]?.[day])) return schedule
  return removeDoctorFromCell(schedule, rowKey, day, "CH")
}

/**
 * CH : uniquement Astreinte ATL **Nuit** Lun–Ven (selon roulement),
 * et Astreinte ATL Matin+Midi+Nuit Sam/Dim les semaines CH.
 * Retire CH des ATL Matin/Midi en semaine et **de toutes les lignes Garde**
 * (Matin/Midi/Nuit, y compris week-end) — règles absolues.
 *
 * Le roulement (nuits / week-end) est **souple** : une case modifiée par
 * l'admin (`manualAssignment`, `manuallyCleared`) n'est jamais réécrite, ce
 * qui permet un échange ponctuel (ex. W fait le mercredi de CH, CH fait le
 * lundi de W).
 */
export function applyChAstreinteConstraints(
  schedule: ScheduleData,
  weekKey: string,
): ScheduleData {
  let next = schedule
  const chNights = chNightWeekdaysForWeek(weekKey)
  const chWeekend = isChAstreinteWeek(weekKey)

  for (const day of WEEKDAYS) {
    // Jamais Matin/Midi en semaine pour CH
    next = removeDoctorFromCell(next, "Astreintes ATL Matin", day, "CH")
    next = removeDoctorFromCell(next, "Astreintes ATL Midi", day, "CH")
    next = chNights.has(day)
      ? placeChOnCycleCell(next, "Astreintes ATL Nuit", day)
      : removeChOffCycle(next, "Astreintes ATL Nuit", day)
  }

  for (const day of WEEKEND) {
    for (const row of ATL_ROWS) {
      next = chWeekend ? placeChOnCycleCell(next, row, day) : removeChOffCycle(next, row, day)
    }
  }

  // CH n'est jamais sur une ligne Garde (semaine + week-end)
  for (const day of DAYS) {
    for (const period of ["Matin", "Midi", "Nuit"] as const) {
      next = removeDoctorFromCell(next, `Garde ${period}`, day, "CH")
    }
  }

  return next
}

/**
 * Règle structurelle absolue M/O/W : le médecin qui assure l'ATL Nuit Vendredi
 * **et/ou** l'ATL weekend (Samedi/Dimanche, toutes périodes) est **toujours**
 * exclu des Astreintes ATL Nuit **Lundi** et **Mardi** de la même semaine,
 * même si la case est en statut validé.
 *
 * Comportement identique aux contraintes CH (toujours appliquées) :
 * - Si la case Lun/Mar ATL Nuit ne contient QUE le médecin weekend → vidée.
 * - Si la case contient le médecin weekend + d'autres → le médecin weekend
 *   est retiré, les autres restent.
 * - Si la case contient UNIQUEMENT des médecins qui NE font PAS le weekend
 *   → la case est préservée intégralement (saisie admin).
 *
 * S'applique après `applyChAstreinteConstraints` et `applyWeekendWomRules`
 * pour pouvoir lire les cases Ven/Sam/Dim déjà remplies.
 */
function isDoctorPresentAllWeek(
  doctorId: string,
  schedule: ScheduleData,
  vacations: DoctorVacation[] = [],
  weekKey?: string,
): boolean {
  for (const day of DAYS) {
    const conges = schedule["Congés"]?.[day]?.value || []
    if (conges.includes(doctorId)) return false
    const legacy = schedule["Vacances"]?.[day]?.value || []
    if (legacy.includes(doctorId)) return false
    if (weekKey) {
      const dateStr = dateStrForWeekDay(weekKey, day)
      if (dateStr && isDoctorOnVacationForFixed(doctorId, dateStr, vacations)) {
        return false
      }
    }
  }
  return true
}

/**
  * Règle M/O/W : le médecin qui assure l'ATL Nuit Vendredi et/ou l'ATL weekend
  * est exclu des Astreintes ATL Nuit Lundi et Mardi de la même semaine.
  *
  * CRITIQUE : Cette règle n'est valable QUE SI M, O et W sont TOUS LES 3 PRÉSENTS
  * pendant la semaine (aucune absence / congés sur l'un des 3).
  */
export function applyMOWWeekendExcludesMonTueNights(
  schedule: ScheduleData,
  vacations: DoctorVacation[] = [],
  weekKey?: string,
): ScheduleData {
  const MOW = ["M", "O", "W"] as const

  // La règle n'est appliquée QUE si M, O et W sont tous les 3 présents toute la semaine
  const all3Present = MOW.every((doc) => isDoctorPresentAllWeek(doc, schedule, vacations, weekKey))
  if (!all3Present) return schedule

  // Détecte les médecins M/O/W présents dans l'ATL Ven Nuit ou ATL Sam/Dim (toutes lignes)
  const weekendDoctors = new Set<string>()

  // Ven Nuit ATL
  for (const doc of (schedule["Astreintes ATL Nuit"]?.["VENDREDI"]?.value || []) as string[]) {
    if ((MOW as readonly string[]).includes(doc)) weekendDoctors.add(doc)
  }

  // Sam + Dim : toutes lignes ATL (Matin, Midi, Nuit)
  for (const day of WEEKEND) {
    for (const row of ATL_ROWS) {
      for (const doc of (schedule[row]?.[day]?.value || []) as string[]) {
        if ((MOW as readonly string[]).includes(doc)) weekendDoctors.add(doc)
      }
    }
  }

  if (weekendDoctors.size === 0) return schedule

  let next = schedule
  for (const day of ["LUNDI", "MARDI"] as const) {
    const cell = next["Astreintes ATL Nuit"]?.[day]
    if (!cell) continue

    // Si l'administrateur a validé/saisi la case (statut 'validated' avec médecin),
    // on préserve la saisie manuelle (ex: O d'astreinte ATL Nuit le Lundi 03/08 et Mardi 04/08)
    if (cell.status === "validated" && cell.value && cell.value.length > 0) {
      continue
    }

    for (const doc of [...weekendDoctors]) {
      next = removeDoctorFromCell(next, "Astreintes ATL Nuit", day, doc)
    }
  }

  return next
}

/**
 * ATL Matin/Midi/Soir = M, O, W, CH ; **FV uniquement ATL Midi jeudi**.
 * Retire les propositions/saisies listées hors pool (ex. R, V, T, G, FV hors jeudi Midi).
 * Les remplaçants texte libre sont conservés.
 * Coro salle : M/O/W/FV (pas CH).
 */
export function applyAtlCoronarographisteEligibility(schedule: ScheduleData): ScheduleData {
  let next = schedule
  for (const day of DAYS) {
    for (const row of ATL_ROWS) {
      const cell = next[row]?.[day]
      if (!cell) continue
      const values = Array.isArray(cell.value) ? cell.value : []
      if (!values.length) continue
      const filtered = values.filter(
        (d) => !isListedDoctor(d) || isAtlEligibleForCell(d, row, day),
      )
      if (filtered.length !== values.length) {
        next = setCellDoctors(
          next,
          row,
          day,
          filtered,
          (cell.status || "validated") as "validated" | "pending",
        )
      }
    }
    for (const row of ["Matin - Coro", "Apm - Coro"] as const) {
      const cell = next[row]?.[day]
      if (!cell) continue
      const values = Array.isArray(cell.value) ? cell.value : []
      if (!values.length) continue
      const filtered = values.filter((d) => !isListedDoctor(d) || isCoroEligibleForCell(d, row, day))
      if (filtered.length !== values.length) {
        next = setCellDoctors(
          next,
          row,
          day,
          filtered,
          (cell.status || "validated") as "validated" | "pending",
        )
      }
    }
    // Cs PSS : U/B/S en sont exclus (demande utilisateur — exclusivement Cs
    // Tessée pour eux). Même mécanique de nettoyage que Coro/ATL ci-dessus,
    // mais une saisie de l'admin (case manuelle) est respectée (consigne 12/2026).
    for (const row of ["Matin - Cs PSS", "Apm - Cs PSS"] as const) {
      const cell = next[row]?.[day]
      if (!cell || cell.manualAssignment) continue
      const values = Array.isArray(cell.value) ? cell.value : []
      if (!values.length) continue
      const filtered = values.filter((d) => !isListedDoctor(d) || isCsPssEligibleDoctor(d))
      if (filtered.length !== values.length) {
        next = setCellDoctors(
          next,
          row,
          day,
          filtered,
          (cell.status || "validated") as "validated" | "pending",
        )
      }
    }
  }
  return next
}

function setValidatedDoctors(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
  doctors: string[],
): ScheduleData {
  return setCellDoctors(schedule, rowKey, day, doctors, "validated")
}

function setCellDoctors(
  schedule: ScheduleData,
  rowKey: string,
  day: string,
  doctors: string[],
  status: "validated" | "pending",
): ScheduleData {
  if (!schedule[rowKey]?.[day]) return schedule
  const cell = schedule[rowKey][day]
  const unique = [...new Set(doctors.filter(Boolean))]
  const same =
    (cell.value || []).length === unique.length &&
    unique.every((d, i) => cell.value?.[i] === d) &&
    (cell.status || "validated") === status
  if (same) return schedule
  return {
    ...schedule,
    [rowKey]: {
      ...schedule[rowKey],
      [day]: {
        ...cell,
        value: unique,
        type: unique.length ? "doctor" : "empty",
        status,
      },
    },
  }
}

/**
 * Lun–Ven : Coro matin/apm et ATL Matin/Midi sont **la même affectation**
 * pour M/O/W. **FV** : uniquement jeudi Apm Coro ↔ ATL Midi (jamais Matin/Nuit
 * ni les autres AM). Hors ce créneau, FV en Coro n’écrit pas l’ATL.
 */
export function applyAtlFollowsCoroConstraints(schedule: ScheduleData): ScheduleData {
  let next = schedule
  for (const day of WEEKDAYS) {
    next = syncAtlCoroPair(next, day, "Matin - Coro", "Astreintes ATL Matin")
    next = syncAtlCoroPair(next, day, "Apm - Coro", "Astreintes ATL Midi")
  }
  return next
}

/** Paires Coro ↔ ATL (Lun–Ven uniquement). */
export const CORO_ATL_TWINS: Record<string, string> = {
  "Matin - Coro": "Astreintes ATL Matin",
  "Astreintes ATL Matin": "Matin - Coro",
  "Apm - Coro": "Astreintes ATL Midi",
  "Astreintes ATL Midi": "Apm - Coro",
}

export function twinCoroAtlRow(rowKey: string, day: string): string | null {
  if (day === "SAMEDI" || day === "DIMANCHE") return null
  return CORO_ATL_TWINS[rowKey] || null
}

function syncAtlCoroPair(
  schedule: ScheduleData,
  day: string,
  coroRow: string,
  atlRow: string,
): ScheduleData {
  const coro = schedule[coroRow]?.[day]
  const atl = schedule[atlRow]?.[day]
  if (!coro && !atl) return schedule

  const coroVals = coro?.value || []
  const atlVals = atl?.value || []

  const keepFreeText = (v: string) => Boolean(v) && !isListedDoctor(v)
  const coroEligible = (v: string) => keepFreeText(v) || isCoroEligibleForCell(v, coroRow, day)
  const atlEligible = (v: string) => keepFreeText(v) || isAtlEligibleForCell(v, atlRow, day)

  // --- Coro ---
  let coroOut: string[]
  let coroStatus: "validated" | "pending"
  if (coroVals.length > 0) {
    coroOut = [...coroVals]
    coroStatus = (coro?.status || "validated") as "validated" | "pending"
  } else {
    const fromAtl = atlVals.filter(coroEligible)
    if (fromAtl.length > 0) {
      coroOut = fromAtl
      coroStatus = (atl?.status || "validated") as "validated" | "pending"
    } else {
      coroOut = []
      coroStatus = "validated"
    }
  }

  // --- ATL : pool M/O/W/CH + FV uniquement ATL Midi jeudi ---
  let atlOut: string[]
  let atlStatus: "validated" | "pending"
  const fromCoroForAtl = coroVals.filter(atlEligible)
  if (fromCoroForAtl.length > 0) {
    atlOut = fromCoroForAtl
    atlStatus = (coro?.status || "validated") as "validated" | "pending"
  } else if (coroVals.length > 0) {
    // Coro rempli uniquement par non-ATL pour ce créneau → ne pas écraser ATL
    atlOut = atlVals.filter(atlEligible)
    atlStatus = (atl?.status || "validated") as "validated" | "pending"
  } else if (atlVals.length > 0) {
    atlOut = atlVals.filter(atlEligible)
    atlStatus = (atl?.status || "validated") as "validated" | "pending"
  } else {
    atlOut = []
    atlStatus = "validated"
  }

  let next = schedule
  if (schedule[coroRow]?.[day]) {
    next = setCellDoctors(next, coroRow, day, coroOut, coroStatus)
  }
  if (schedule[atlRow]?.[day]) {
    next = setCellDoctors(next, atlRow, day, atlOut, atlStatus)
  }
  return next
}

function listedInCell(schedule: ScheduleData, row: string, day: string): string[] {
  return (schedule[row]?.[day]?.value || []).filter((d) => isListedDoctor(d))
}

function remplacantsInCell(schedule: ScheduleData, row: string, day: string): string[] {
  return (schedule[row]?.[day]?.value || []).filter((d) => d && !isListedDoctor(d))
}

function cellPendingStatus(
  schedule: ScheduleData,
  rows: readonly string[],
  day: string,
): "validated" | "pending" {
  for (const row of rows) {
    if (schedule[row]?.[day]?.status === "pending") return "pending"
  }
  return "validated"
}

/**
 * Propage le pool de médecins listés d’une case source vers les cases **vides**
 * du même jour. `priorityRows` : première ligne non vide gagne.
 * Ne **jamais** écraser une case qui a déjà un médecin listé (override admin).
 * Remplaçants texte libre conservés sur chaque case.
 */
function fillEmptyFromPriorityListedDoctors(
  schedule: ScheduleData,
  rows: readonly string[],
  day: string,
  priorityRows: readonly string[],
  canPlace?: (row: string, doctor: string) => boolean,
): ScheduleData {
  let chosen: string[] | null = null
  for (const row of priorityRows) {
    const listed = listedInCell(schedule, row, day)
    if (listed.length > 0) {
      chosen = listed
      break
    }
  }
  if (chosen === null) return schedule

  const status = cellPendingStatus(schedule, rows, day)
  let next = schedule
  for (const row of rows) {
    if (!next[row]?.[day]) continue
    if (listedInCell(next, row, day).length > 0) continue
    // Case explicitement vidée par l'admin : ne jamais la re-remplir
    // (confirmé utilisateur 31/07/2026).
    if (next[row]![day]!.manuallyCleared) continue
    // Garde de week-end tenue par un remplaçant seul : pas d'associé automatique
    if (isRemplacantOnlyWeekendGarde(next, row, day)) continue
    // Le couplage ne doit pas recréer une incohérence (ex. deux nuits de garde consécutives)
    const placeable = canPlace ? chosen.filter((d) => canPlace(row, d)) : chosen
    if (placeable.length === 0) continue
    const remplacants = remplacantsInCell(next, row, day)
    next = setCellDoctors(next, row, day, [...placeable, ...remplacants], status)
  }
  return next
}

/**
 * Gardes de semaine (couplage **souple**) — consigne utilisateur 26/08/2026 :
 * Lun-Ven, Garde Matin / Midi / Nuit reviennent le plus souvent au **même**
 * médecin. On ne remplit que les cases **vides**, en partant de la Garde Nuit
 * (celle que le roulement attribue), donc toute exception saisie à la main est
 * conservée telle quelle. L'interne I, posé à côté d'un médecin sur Garde
 * Matin, n'est jamais propagé : il n'est pas un médecin listé.
 *
 * **FV est exclu du couplage** : médecin externe, il ne fait que la Garde Nuit
 * du lundi et la Coro du jeudi après-midi. Propager sa garde de nuit vers
 * Matin/Midi lui inventerait des vacations qu'il n'assure pas, et occuperait
 * des cases que l'admin doit pouvoir remplir librement.
 */
const GARDE_COUPLING_EXCLUDED = ["FV"] as const

export function applyWeekdayGardeCoupling(
  schedule: ScheduleData,
  previousSundayGuardDoctor?: string | null,
): ScheduleData {
  let next = schedule
  for (const day of WEEKDAYS) {
    const anchor = ["Garde Nuit", "Garde Midi", "Garde Matin"].find((row) => {
      const listed = listedInCell(next, row, day)
      return listed.length > 0
    })
    if (!anchor) continue
    // Ancre portée uniquement par un médecin exclu (FV le lundi) : ne rien propager.
    const listed = listedInCell(next, anchor, day)
    if (listed.every((d) => (GARDE_COUPLING_EXCLUDED as readonly string[]).includes(d))) {
      continue
    }
    // Jamais deux nuits consécutives : le couplage ne recopie pas un médecin sur la Garde Nuit
    // si lui-même est déjà de garde la nuit voisine (veille / lendemain, ou dimanche précédent).
    const canPlace = (row: string, doctor: string) => {
      if (row !== "Garde Nuit") return true
      if (adjacentWeekdayNightGuard(next, day, doctor)) return false
      if (day === "LUNDI" && previousSundayGuardDoctor === doctor) return false
      return true
    }
    next = fillEmptyFromPriorityListedDoctors(next, GARDE_PERIOD_ROWS, day, [anchor], canPlace)
  }
  return next
}

/**
 * Weekend Garde + ATL (couplage **souple**) :
 * - Remplit les cases **vides** pour aligner Sam/Dim ATL Matin/Midi/Nuit,
 *   Sam Garde Midi↔Nuit, Dim Garde Matin/Midi/Nuit,
 *   Sam Matin dérivé de Ven Garde Nuit + Sam Midi.
 * - Si Sam Matin a **un seul** médecin listé, propage vers Midi/Nuit vides.
 * - Ne réécrit **jamais** une case déjà pourvue d’un médecin listé.
 */
export function applyWeekendGardeAtlCoupling(schedule: ScheduleData): ScheduleData {
  let next = schedule

  // ATL weekend : propager vers cases vides seulement
  for (const day of WEEKEND) {
    next = fillEmptyFromPriorityListedDoctors(next, ATL_ROWS, day, [
      "Astreintes ATL Nuit",
      "Astreintes ATL Midi",
      "Astreintes ATL Matin",
    ])
  }

  // Sam Garde Midi ↔ Nuit (cases vides seulement)
  next = fillEmptyFromPriorityListedDoctors(
    next,
    ["Garde Midi", "Garde Nuit"],
    "SAMEDI",
    ["Garde Midi", "Garde Nuit"],
  )

  // Dim Garde Matin / Midi / Nuit (cases vides seulement)
  next = fillEmptyFromPriorityListedDoctors(next, GARDE_PERIOD_ROWS, "DIMANCHE", [
    "Garde Nuit",
    "Garde Midi",
    "Garde Matin",
  ])

  // Sam Garde Matin = Ven Nuit + associé Sam Midi — uniquement si Matin est vide
  const friNight = listedInCell(next, "Garde Nuit", "VENDREDI")
  const satWeekendDoc = listedInCell(next, "Garde Midi", "SAMEDI")
  const samMatinListed = [...new Set([...friNight, ...satWeekendDoc])]
  const samMatinExisting = listedInCell(next, "Garde Matin", "SAMEDI")
  if (
    samMatinListed.length > 0 &&
    next["Garde Matin"]?.SAMEDI &&
    samMatinExisting.length === 0 &&
    !next["Garde Matin"]!.SAMEDI!.manuallyCleared &&
    // Remplaçant seul sur la garde du samedi : il la fait seul, aucun médecin associé
    // (le médecin de la nuit du vendredi n'est pas ajouté — 21/11/2026, P + NGOUO)
    !isRemplacantOnlyWeekendGarde(next, "Garde Matin", "SAMEDI")
  ) {
    const remplacants = remplacantsInCell(next, "Garde Matin", "SAMEDI")
    const status =
      next["Garde Nuit"]?.VENDREDI?.status === "pending" ||
      next["Garde Midi"]?.SAMEDI?.status === "pending" ||
      next["Garde Matin"]?.SAMEDI?.status === "pending"
        ? "pending"
        : "validated"
    next = setCellDoctors(
      next,
      "Garde Matin",
      "SAMEDI",
      [...samMatinListed, ...remplacants],
      status,
    )
  }

  // Un seul médecin sur Sam Matin → propager vers Midi/Nuit vides (pas si Matin = Ven+associé)
  const matinOnly = listedInCell(next, "Garde Matin", "SAMEDI")
  if (matinOnly.length === 1) {
    next = fillEmptyFromPriorityListedDoctors(next, GARDE_PERIOD_ROWS, "SAMEDI", [
      "Garde Matin",
      "Garde Midi",
      "Garde Nuit",
    ])
  }

  return next
}

/** NCT calendrier pour la semaine courante (ignore les dates en suspension). */
export function applyNctCalendarConstraints(
  schedule: ScheduleData,
  weekKey: string,
): ScheduleData {
  if (!schedule["Hors site - NCT"]) return schedule
  const monday = mondayOfIsoWeekKey(weekKey)
  if (!monday) return schedule

  const nctList = getNctCalendar()

  const dayToDate: Record<string, string> = {}
  for (const day of DAYS) {
    const iso = dateStrForWeekDay(weekKey, day)
    if (iso) dayToDate[day] = iso
  }

  let next = schedule
  // Si NCT suspendue toute la semaine : vider la ligne
  if (isActivitySuspendedInWeek(weekKey, "NCT")) {
    for (const day of DAYS) {
      if (next["Hors site - NCT"]?.[day]) {
        next = setValidatedDoctors(next, "Hors site - NCT", day, [])
      }
    }
    return next
  }

  // Calendrier = seule source de la ligne NCT : une date sans vacation ouverte
  // (ou suspendue) n'a pas de NCT — la case est vidée (et grisée à l'affichage).
  for (const day of DAYS) {
    const iso = dayToDate[day]
    if (!iso || !next["Hors site - NCT"]?.[day]) continue
    const open = nctList.some((e) => e.date === iso) && !isActivitySuspendedOnDate(iso, "NCT")
    if (!open && (next["Hors site - NCT"][day].value || []).length > 0) {
      next = setValidatedDoctors(next, "Hors site - NCT", day, [])
    }
  }

  for (const nct of nctList) {
    if (isActivitySuspendedOnDate(nct.date, "NCT")) continue
    const dayName = Object.keys(dayToDate).find((d) => dayToDate[d] === nct.date)
    if (!dayName) continue
    next = setValidatedDoctors(next, "Hors site - NCT", dayName, [nct.user])
  }
  return next
}

/**
 * LFB Jeudi : rotation H → S → G (aligné solveur) en secours si la case est vide.
 * `lfbDoctorOverride` : désignation admin avant Générer (prioritaire).
 * Ne pas écraser une proposition solveur / saisie déjà présente (pending ou non).
 * Suspendue via `activity_maintenance` → case vide.
 */
export function applyLfbThursdayRotation(
  schedule: ScheduleData,
  weekKey: string,
  lfbDoctorOverride?: string | null,
): ScheduleData {
  if (!schedule["Hors site - LFB"]) return schedule
  if (isActivitySuspendedInWeek(weekKey, "LFB")) {
    return setValidatedDoctors(schedule, "Hors site - LFB", "JEUDI", [])
  }
  const weekNum = Number.parseInt(weekKey.split("-W")[1] || "1", 10)
  const fromOverride =
    lfbDoctorOverride === "H" || lfbDoctorOverride === "S" || lfbDoctorOverride === "G"
      ? lfbDoctorOverride
      : null
  const lfbUser =
    fromOverride || lfbDoctorForWeekNum(weekNum)
  const cell = schedule["Hors site - LFB"].JEUDI
  if ((cell?.value || []).length > 0) return schedule
  // Case vidée par l'admin : jamais re-remplie (toutes les cases hors site restent libres)
  if (cell?.manuallyCleared) return schedule
  return setValidatedDoctors(schedule, "Hors site - LFB", "JEUDI", [lfbUser])
}

/**
 * Vide les lignes hors site / NCT suspendues sur la semaine (PSSL, LFB, NCT).
 */
export function applyActivityMaintenanceClear(
  schedule: ScheduleData,
  weekKey: string,
): ScheduleData {
  let next = schedule
  const acts: ActivityMaintenanceActivity[] = ["PSSL", "LFB", "NCT"]
  for (const act of acts) {
    if (!isActivitySuspendedInWeek(weekKey, act)) continue
    const row = ACTIVITY_MAINTENANCE_ROW_KEYS[act]
    if (!next[row]) continue
    for (const day of DAYS) {
      if (!next[row]?.[day]) continue
      const vals = next[row][day].value || []
      if (vals.length === 0) continue
      next = setValidatedDoctors(next, row, day, [])
    }
  }
  return next
}

/**
 * L'interne **I** n'est assignable que sur « Garde Matin » (associé à un
 * médecin). Toute autre case où il apparaît — typiquement une proposition du
 * solveur externe, qui reçoit I dans la liste des médecins — est vidée de I
 * (idempotent ; l'éventuel médecin associé est conservé). À appliquer avant les
 * couplages de gardes, qui recopieraient sinon I d'une case à l'autre.
 */
export function stripInternFromOtherRows(schedule: ScheduleData): ScheduleData {
  let next = schedule
  for (const [rowKey, row] of Object.entries(schedule)) {
    if (!row || rowKey === "Garde Matin" || rowKey === "Notes du jour") continue
    for (const day of DAYS) {
      const cell = row[day]
      if (!cell || !(cell.value || []).includes(INTERN_CODE)) continue
      const kept = cell.value.filter((d) => d !== INTERN_CODE)
      next = {
        ...next,
        [rowKey]: {
          ...next[rowKey],
          [day]: { ...cell, value: kept, type: kept.length ? cell.type : "empty" },
        },
      }
    }
  }
  return next
}

/** Semaine ISO en cours ou à venir (jamais l'historique). */
function isCurrentOrFutureWeek(weekKey: string, now: Date = new Date()): boolean {
  const monday = mondayOfIsoWeekKey(weekKey)
  if (!monday) return false
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const currentMonday = today - ((new Date(today).getUTCDay() + 6) % 7) * 86400000
  return monday.getTime() >= currentMonday
}

export type ApplyStructuralConstraintsOptions = {
  /** Si false, ne restaure pas le planning fixe de Val sur une semaine déjà chargée (défaut true). */
  restoreValFixed?: boolean
  previousSundayGuardDoctor?: string | null
  /** Si false, ne touche pas aux ½-off habituelles (défaut true). */
  applyHabitualHalfDays?: boolean
  /** Si false, ne dérive pas la récupération garde nuit (défaut true). */
  applyNightRecovery?: boolean
  /**
   * Si false, ne reconstruit pas la ligne Congés depuis `doctor_vacations`
   * (préserve Congés existants — utile avant le chargement async des congés).
   * Défaut true.
   */
  vacationsReady?: boolean
  /** Désignation admin Visite (A/B/U) — sinon rotation weekNum % 3. */
  visiteDoctor?: string | null
  /** Désignation admin LFB jeudi (H/S/G) — sinon rotation weekNum % 3. */
  lfbDoctor?: string | null
  /**
   * Équité glissante 6 mois (M/O/W) pour choisir mono/combo week-end ATL.
   * Optionnel — rotation déterministe si absent.
   */
  weekendEquity?: Record<string, EquityCounts>
  /**
   * true = semaine jamais chargée avant (squelette tout juste créé par
   * `generateWeekSchedule`, aucune donnée sauvegardée) ; false = données
   * déjà sauvegardées/éditées par un admin. Défaut true (rétrocompatible).
   *
   * Quand false, les mécanismes de remplissage par défaut sur case VIDE
   * (créneaux fixes DOC022/IRM/FV/DAAS/Rythmo/Visite, couplage Garde/ATL
   * weekend, mono/combo weekend WOM) sont désactivés — une case vide reste
   * vide, elle n'est plus jamais réinterprétée comme "à remplir". Seule la
   * récupération après garde de nuit (`applyNightRecovery`, section 6)
   * continue de s'appliquer dans tous les cas (confirmé utilisateur
   * 31/07/2026 : règle absolue, seule exception à la libre modification).
   */
  isFreshWeek?: boolean
}

/**
 * Injecte toutes les contraintes structurelles métier dans un planning semaine.
 * Idempotent. Les cellules structurelles sont en statut **validated**.
 *
 * Ne remplit PAS les propositions équité (gardes/astreintes/Coro libres) —
 * cela reste le rôle de « Générer » (pending).
 */
export function applyStructuralConstraints(
  schedule: ScheduleData,
  weekKey: string,
  vacations: DoctorVacation[] = [],
  opts: ApplyStructuralConstraintsOptions = {},
): ScheduleData {
  if (!schedule || !weekKey) return schedule

  // Clone profond : applyFixedClinicalAssignments mute les cellules en place
  let next: ScheduleData = structuredClone(schedule)
  const vacationsReady = opts.vacationsReady !== false
  const isFreshWeek = opts.isFreshWeek !== false

  // 0) Jour férié : activités fermées (sauf ATL / Gardes) — règle absolue,
  // appliquée ici pour ne rien propager, puis une dernière fois en fin de chaîne.
  next = applyHolidayClosedClear(next, weekKey)

  // 0ter) Interne I : Garde Matin uniquement (jamais Garde Nuit / Midi / autres lignes).
  next = stripInternFromOtherRows(next)

  // 0bis) Congés d’abord — les règles fixes (Rythmo P/U/A, IRM, …) sautent si absent
  next = mergeVacancesIntoConges(next)
  if (vacationsReady) {
    next = populateCongesRowFromVacations(next, vacations, weekKey)
  }

  // 1) Assignations cliniques fixes (IRM / FV / DAAS / Rythmo / Visite) -
  // uniquement sur une semaine jamais chargée (confirmé utilisateur
  // 31/07/2026 : une case vidée par un admin ne doit plus jamais être
  // réinjectée automatiquement).
  if (isFreshWeek) {
    next = applyFixedClinicalAssignments(next, weekKey, vacations, {
      vacationsReady,
      visiteDoctor: opts.visiteDoctor,
    })
  }

  // 1ter-bis) Semaine déjà chargée (semaines enregistrées avant, ou dont Val a
  // été perdue) : Val retrouve son planning fixe dans les cases vides, pour la
  // semaine en cours et les suivantes (l'historique n'est jamais retouché).
  if (!isFreshWeek && opts.restoreValFixed !== false && isCurrentOrFutureWeek(weekKey)) {
    next = restoreValFixedAssignments(next, weekKey, vacations)
  }

  // 1quater) Rééducation du mardi après-midi = « Z compta » (consigne 17/12/2026) : Z en est
  // retirée le temps des règles (sa compta ne bloque jamais une autre tâche), puis reposée en
  // fin de chaîne — ou case fermée automatiquement si Z est absente / prise ailleurs.
  const reeducCompta = isFreshWeek || isCurrentOrFutureWeek(weekKey)
  if (reeducCompta) next = releaseReeducCompta(next)

  // 1bis) Stress fermé Ven Apm + D jeudi (1er = Stress apm ; sinon EE1+EE2)
  next = applyStressAndDRules(next, weekKey, vacations, { vacationsReady })

  // 1ter) Planning fixe Val/Véro (infirmières) - APRÈS D pour pouvoir
  // s'ajouter à côté de lui le jeudi sans être écrasées (confirmé
  // utilisateur 31/07/2026) - uniquement sur une semaine fraîche, même
  // principe qu'en 1.
  if (isFreshWeek) {
    next = applyNurseFixedAssignments(next, weekKey, vacations)
  } else if (opts.restoreValFixed !== false && isCurrentOrFutureWeek(weekKey)) {
    // Semaine déjà enregistrée : Val et Véro reposées à côté du médecin de leurs tâches fixes
    // (consigne 17/12/2026 — ex. D seul le jeudi après-midi, sans Véro).
    next = restoreNurseFixedAssignments(next, weekKey, vacations)
  }

  // 2) CH astreintes (nuit semaine + ATL weekend selon roulement)
  next = applyChAstreinteConstraints(next, weekKey)

  // 2a) Calendrier ATL Nuit : ses entrées priment sur le roulement (saisie manuelle protégée)
  next = applyAtlNightCalendarToWeek(next, weekKey)

  // 2bis) ATL/Coro : uniquement coronarographistes (filtre Prop. solveur hors pool)
  next = applyAtlCoronarographisteEligibility(next)

  // 3) ATL Matin/Midi Lun–Ven = miroir Coro (après strip CH Matin/Midi)
  next = applyAtlFollowsCoroConstraints(next)

  // 3a) Week-end WOM (semaines paires) : mono / combo M-O-W + Ven↔Sam ATL nuit
  // - uniquement sur une semaine fraîche (même principe qu'en 1).
  if (isFreshWeek) {
    next = applyWeekendWomRules(next, weekKey, {
      equity: opts.weekendEquity,
      vacations,
    })
  }

  // 3bis) Weekend : couplage Garde + ATL (Sam/Dim) — soft fill, uniquement
  // sur une semaine fraîche (même principe).
  if (isFreshWeek) {
    next = applyWeekendGardeAtlCoupling(next)
  }

  // 3ter) Équité M/O/W : médecin en ATL Ven nuit ou weekend → exclu ATL Nuit Lun/Mar (si tous les 3 présents)
  next = applyMOWWeekendExcludesMonTueNights(next, vacations, weekKey)

  // 4) NCT calendrier + LFB
  next = applyNctCalendarConstraints(next, weekKey)
  next = applyLfbThursdayRotation(next, weekKey, opts.lfbDoctor)

  // 4bis) Suspensions activity_maintenance (PSSL/LFB/NCT) — vider les cases
  next = applyActivityMaintenanceClear(next, weekKey)

  // 5) Demi-journées libres habituelles
  if (opts.applyHabitualHalfDays !== false) {
    next = applyHabitualHalfDaysOff(next)
  }

  // 6) Récupération ½ off après Garde Nuit (y compris dimanche précédent → lundi)
  if (opts.applyNightRecovery !== false) {
    next = applyNightGuardRecoveryOffs(next, {
      previousSundayGuardDoctor: opts.previousSundayGuardDoctor,
    })
  }

  // 7) Retrait des absents des autres lignes (Congés déjà à jour)
  next = stripDoctorsOnLeaveFromOtherRows(next, vacations, weekKey)

  // 8) Sécurité : retirer initiales fixes si congés (idempotent avec 1)
  if (vacations.length > 0) {
    next = clearFixedAssigneesOnVacation(next, weekKey, vacations)
  }

  // 8bis) Cases fermées (Stress Ven apm, EE1 matin sauf jeudi)
  next = applyClosedSlotsClear(next)

  // 9) Strips bloquants (½-off, exclusion créneau, LFB vs garde)
  next = applySlotBlockingStrips(next)

  // 9bis) Re-filtre ATL/Coro après strips
  next = applyAtlCoronarographisteEligibility(next)

  // 9ter) Re-applique équité M/O/W weekend → Lun/Mar nuit (si tous les 3 présents)
  next = applyMOWWeekendExcludesMonTueNights(next, vacations, weekKey)

  // 10) Re-miroir Coro→ATL après strips (si Coro a perdu un médecin)
  next = applyAtlFollowsCoroConstraints(next)

  // 10bis) Re-applique WOM (cases vides après strips ; ne replace pas les absents)
  next = applyWeekendWomRules(next, weekKey, {
    equity: opts.weekendEquity,
    vacations,
  })

  // 11) Re-couplage weekend après strips
  next = applyWeekendGardeAtlCoupling(next)

  // 11bis) Couplage gardes de semaine (Matin/Midi/Nuit = même médecin)
  next = applyWeekdayGardeCoupling(next, opts.previousSundayGuardDoctor)
  // 11bis-0) Le couplage vient d'ajouter le médecin de garde sur Garde Matin / Midi
  // (ex. solveur : B en Garde Nuit seulement) : ses Cs / ETT / EE / Stress / Rééducation
  // du même créneau sautent aussi — le nettoyage du point 10 était passé avant.
  next = applyGardePriorityOverClinics(next)

  // 11bis-c) Garde Matin lun-ven : I en doublon ; médecin de garde en Matin - Cs PSS (4) lun/mar/mer/ven (pas le jeudi)
  next = applyGardeMatinInternAndCsPss(next, weekKey, vacations)
  // 11bis-d) U de garde lundi/mardi : pas de Cs Tessée ce jour-là (la garde passe en priorité)
  next = applyUGardePriorityOverCsTessee(next)
  // 11bis-e) S de garde mercredi midi : son ETT pédiatrique saute (la garde passe en priorité)
  next = applySGardePriorityOverEttPed(next)
  // 11bis-f) Coro mercredi après-midi : M / W seulement si O est en congé (sinon retirés des propositions)
  {
    const wedIso = dateStrForWeekDay(weekKey, "MERCREDI")
    const oAbsentWed =
      Boolean(wedIso && isDoctorUnavailable("O", wedIso, vacations)) ||
      ((next["Congés"]?.MERCREDI?.value ?? []) as string[]).includes("O")
    next = applyWednesdayApmCoroRule(next, oAbsentWed)
  }
  // 11bis-g) Mardi après-midi, semaines paires : EE1 + EE2 = Val + Dr V
  {
    const tueIso = dateStrForWeekDay(weekKey, "MARDI")
    const vAbsentTue =
      Boolean(tueIso && isDoctorUnavailable(TUESDAY_EE_DOCTOR, tueIso, vacations)) ||
      ((next["Congés"]?.MARDI?.value ?? []) as string[]).includes(TUESDAY_EE_DOCTOR)
    next = applyTuesdayEeVRule(next, weekKey, vAbsentTue)
  }

  // 11bis-a) Calendrier ATL Nuit ré-appliqué après les strips / couplages week-end
  next = applyAtlNightCalendarToWeek(next, weekKey)

  // 11bis-b) Week-end combo automatique dès qu'un M/W/O est de garde samedi et/ou dimanche
  // (semaines W/O/M) ; les saisies admin et les entrées manuelles du calendrier priment.
  next = applyWeekendComboFromGardes(next, weekKey, vacations)

  // 11ter) Entrées PSS : lun/mar = médecin de garde d'après-midi + 1 autre ; mer-ven = garde seul
  next = applyEntreesPssRules(next)

  // 12) Binômes infirmière-médecin (D+Véro le jeudi matin + couplage médecin systématique pour Véro/Val sur Stress/EE)
  if (weekKey) {
    next = ensureNurseDoctorBinomeProposals(next, weekKey, vacations)
    // Val sur EE = les deux salles, avec le même médecin. Après le couplage
    // binôme, pour que le médecin recopié soit celui réellement retenu.
    next = ensureValOnBothEeRooms(next)
    next = mirrorEeDoctorForSharedNurse(next)
  }

  // 12bis) Affectations forcées par l'admin : les règles ci-dessus ne les retirent pas
  // (sauf congé / jour férié, gérés dans restoreForcedAssignments)
  next = restoreForcedAssignments(schedule, next, weekKey, vacations)

  // 12ter) « Z compta » en Rééducation mardi apm, ou fermeture automatique (voir 1quater)
  if (reeducCompta) next = applyReeducCompta(next, weekKey, vacations, schedule)

  // 13) Jour férié : plus rien hors ATL / Gardes, quoi qu'ait (re)posé la chaîne.
  // Interne I : jamais hors Garde Matin, quoi qu'ait (re)posé la chaîne.
  // Cases fermées temporairement par l'admin : toujours vides.
  return applyTemporaryClosedClear(stripInternFromOtherRows(applyHolidayClosedClear(next, weekKey)), schedule)
}

/**
 * Compare deux plannings semaine (valeurs + status) pour savoir s’il faut persister.
 */
export function schedulesDiffer(a: ScheduleData | undefined, b: ScheduleData | undefined): boolean {
  if (a === b) return false
  if (!a || !b) return true
  const keys = new Set([...Object.keys(a), ...Object.keys(b)])
  for (const rowKey of keys) {
    for (const day of DAYS) {
      const ca = a[rowKey]?.[day]
      const cb = b[rowKey]?.[day]
      // Congés : seul l'ordre d'affichage peut changer, inutile de réenregistrer la semaine
      const list = (v: string[] | undefined) => (rowKey === "Congés" ? [...(v || [])].sort() : v || []).join("|")
      const va = list(ca?.value)
      const vb = list(cb?.value)
      if (va !== vb) return true
      if ((ca?.status || "validated") !== (cb?.status || "validated")) return true
    }
  }
  return false
}
