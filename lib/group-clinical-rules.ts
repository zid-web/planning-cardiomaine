/**
 * Consignes groupe Cardiomaine extraites du PDF DOC022 (fonctionnement / répartition).
 * Source scannée → OCR agent Cursor (2026-07-28).
 *
 * Sert de base machine-readable pour :
 * - contraintes structurelles front (`applyDoc022FixedClinicalSlots`)
 * - payload / patch `rules_config` solveur (`toSolverClinicalRulesPayload`)
 * - documentation agents (`docs/CONSIGNES-GROUPE-DOC022.md`)
 */

export type HalfSlot = "matin" | "am"

/** Identité métier (code planning → nom DOC022). */
export const DOC022_DOCTOR_NAMES: Record<string, string> = {
  A: "Amirault",
  H: "Bachelet",
  W: "Ben Amara",
  B: "Braun",
  O: "Bros",
  T: "Cloitre",
  Z: "Denizet",
  K: "Dericbourg",
  U: "Kabalu",
  V: "Lefebvre",
  P: "Poret",
  R: "Rousseau",
  G: "Terrien",
  S: "Saint André",
  M: "Zid",
  FV: "FV (externe garde/coro)",
  DAAS: "DAAS (EE2 externe)",
  D: "D (echo PSS stress externe)",
  CH: "Centre Hospitalier",
  I: "Interne",
  Val: "Val",
}

/**
 * Éligibilité tâches cliniques (qui peut faire quoi).
 * Aligné DOC022 ; utilisé pour guider historical_patterns / proposals.
 */
export const DOC022_CLINICAL_ELIGIBILITY = {
  /** Écho simple / ETT */
  echo: ["A", "H", "W", "B", "Z", "K", "P", "R", "G", "S", "M", "V"], // O ne fait jamais d'ETT
  /** Épreuve d’effort */
  ee: ["A", "H", "W", "B", "O", "T", "Z", "K", "U", "V", "G", "S", "M", "R"],
  /** Echo de stress / EDS — A et W non éligibles ; D = externe jeudi (règle fixe) */
  stress: ["H", "B", "Z", "K", "G", "S", "D"],
  /** ETO */
  eto: ["H", "Z", "G"],
  /** CORO / angioplastie (salle) — pas CH */
  coro: ["W", "M", "O", "FV"],
  /**
   * Astreintes ATL Matin / Midi / Soir (Nuit) = M, O, W + CH structurel.
   * **FV** : uniquement ATL Midi **jeudi** (= miroir Apm Coro jeudi) — jamais
   * Matin, Nuit, ni les autres après-midi. Voir `isAtlEligibleForCell`.
   */
  atl: ["M", "O", "W", "CH"],
  /** Rythmologie */
  rythmo: ["A", "U", "P"],
  /** Rééducation — R éligible (DOC022 + rules_config mercredi) */
  reeduc: ["Z", "B", "S", "G", "H", "K", "R"],
  /** Contrôle pace-maker */
  controle_pm: ["A", "U", "P"],
  /** IRM cœur */
  irm: ["S"],
  /** Scintigraphie */
  scinti: ["T", "R"],
  /** Cs cabinet Tessé (préférence) */
  cs_tesse: ["B", "S", "V", "U"],
  /**
   * Cs PSS (cabinet PSS) — H, Z, G, A, K + M, O, W, P (hors Coro/Astreintes/
   * Rythmo). U, B et S en sont EXCLUS (demande utilisateur) : ils sont
   * exclusivement en Cs Tessée, jamais en Cs PSS.
   */
  cs_pss: ["H", "Z", "G", "A", "K", "M", "O", "W", "P"],
} as const

/**
 * ½ journées libres habituelles (après-midi sauf mention).
 * Doit rester aligné `HABITUAL_HALF_DAYS_OFF` / rules_config half_days_off.
 */
export const DOC022_HALF_DAYS_OFF: Array<{ day: string; slot: HalfSlot; doctors: string[] }> = [
  { day: "LUNDI", slot: "matin", doctors: ["R", "K"] },
  { day: "LUNDI", slot: "am", doctors: ["K"] },
  { day: "MARDI", slot: "am", doctors: ["S"] },
  { day: "MERCREDI", slot: "am", doctors: ["M", "W", "G", "Z", "H", "B"] },
  { day: "JEUDI", slot: "am", doctors: ["U", "P"] },
  { day: "VENDREDI", slot: "matin", doctors: ["K"] },
  { day: "VENDREDI", slot: "am", doctors: ["O", "A", "K", "R", "T"] },
]

/**
 * Créneaux structurels DOC022 à injecter (hors IRM/FV/DAAS/Rythmo/Visite déjà gérés).
 * row_key = ligne planning UI.
 */
export type Doc022FixedSlot = {
  row: string
  day: string
  doctor: string
  note: string
}

export const DOC022_FIXED_CLINICAL_SLOTS: Doc022FixedSlot[] = [
  // Echo 1 réservé Poret lundi matin
  {
    row: "Matin - ETT salle 1",
    day: "LUNDI",
    doctor: "P",
    note: "DOC022 ECHO1 réservé Dr Poret 9h30–11h30",
  },
  // Echo enfants Saint André mercredi apm
  {
    row: "Apm - ETT salle 1",
    day: "MERCREDI",
    doctor: "S",
    note: "DOC022 ECHO1 écho enfants (ETT ped) Dr Saint André 14h–16h30",
  },
  // EE2 matin : plus aucun créneau fixe (DAAS reste apm lundi). Les
  // réservations DOC022 « Dr Lefebvre » (lundi) et « Dr Bros » (vendredi) sont
  // remplacées par des préférences souples H / O — consigne utilisateur
  // 26/08/2026, voir lib/vacation-preferences.ts.
  // EE1 mercredi après-midi : toujours T (consigne utilisateur 26/08/2026)
  {
    row: "Apm - EE1",
    day: "MERCREDI",
    doctor: "T",
    note: "EE1 mercredi après-midi réservé Dr Cloitre (consigne groupe 26/08/2026)",
  },
  // Scinti CCS
  {
    row: "Hors site - Scinti",
    day: "LUNDI",
    doctor: "T",
    note: "DOC022 Scinti CCS Dr Cloitre lundi matin",
  },
  {
    row: "Hors site - Scinti",
    day: "MERCREDI",
    doctor: "T",
    note: "DOC022 Scinti CCS Dr Cloitre mercredi matin",
  },
  {
    row: "Hors site - Scinti",
    day: "MARDI",
    doctor: "R",
    note: "DOC022 Scinti Dr Rousseau mardi matin",
  },
]

/** Hors site / sites externes (fréquence soft — pas forcés chaque semaine). */
export const DOC022_EXTERNAL_SITES = {
  "Hors site - IRM": {
    doctors: ["S"],
    fixed: [
      { day: "LUNDI", slot: "matin" },
      { day: "VENDREDI", slot: "am" },
    ],
  },
  "Hors site - Scinti": {
    doctors: ["T", "R"],
    preferred: [
      { day: "LUNDI", doctor: "T", slot: "matin" },
      { day: "MERCREDI", doctor: "T", slot: "matin" },
      { day: "MARDI", doctor: "R", slot: "matin" },
    ],
  },
  /** La Ferté Bernard — ~1 jeudi / mois (H, U, G, S) */
  la_ferte_bernard: { doctors: ["H", "U", "G", "S"], cadence: "1_jeudi_par_mois" },
  /** Pôle santé Sarthe Loir — ~2 jeudis / mois (B, Z) */
  pole_sante_sarthe_loir: { doctors: ["B", "Z"], cadence: "2_jeudis_par_mois" },
  /** CH Château-du-Loir — mardi matin (O, parfois V) */
  chateau_du_loir: { doctors: ["O", "V"], cadence: "mardi_matin" },
  /** NCT+ — 1 jeudi / mois ou calendrier fixe (M, W) */
  nct_plus: { doctors: ["M", "W"], cadence: "calendrier_nct" },
} as const

/** Codes ATL autorisés (pool général — sans l’exception FV jeudi Midi). */
export const DOC022_ATL_ALLOWED: readonly string[] = DOC022_CLINICAL_ELIGIBILITY.atl

/** Ligne + jour où FV est en ATL (= Coro jeudi apm). */
export const FV_ATL_ROW = "Astreintes ATL Midi"
export const FV_ATL_DAY = "JEUDI"

export function isAtlEligibleDoctor(doctorId: string): boolean {
  return (DOC022_ATL_ALLOWED as readonly string[]).includes(doctorId)
}

/**
 * Éligibilité ATL par case : pool M/O/W/CH, plus FV uniquement sur
 * Astreintes ATL Midi + JEUDI (miroir Apm - Coro jeudi).
 */
export function isAtlEligibleForCell(
  doctorId: string,
  rowKey: string,
  day: string,
): boolean {
  if (doctorId === "FV") {
    return rowKey === FV_ATL_ROW && day === FV_ATL_DAY
  }
  return isAtlEligibleDoctor(doctorId)
}

export function isCoroEligibleDoctor(doctorId: string): boolean {
  return (DOC022_CLINICAL_ELIGIBILITY.coro as readonly string[]).includes(doctorId)
}

export function isCsPssEligibleDoctor(doctorId: string): boolean {
  return (DOC022_CLINICAL_ELIGIBILITY.cs_pss as readonly string[]).includes(doctorId)
}

/**
 * Éligibilité Coro par case (miroir de `isAtlEligibleForCell`) : FV n'est
 * éligible qu'au jeudi après-midi (demande utilisateur — activité FV
 * strictement limitée à garde nuit lundi + coro/ATL jeudi apm). Les autres
 * coronarographistes (M, O, W) restent éligibles matin/après-midi tous jours.
 */
export function isCoroEligibleForCell(doctorId: string, rowKey: string, day: string): boolean {
  if (doctorId === "FV") {
    return rowKey === "Apm - Coro" && day === "JEUDI"
  }
  return isCoroEligibleDoctor(doctorId)
}

import { isDoctorOnVacationForFixed, dateStrForWeekDay } from "./fixed-assignments"
import type { DoctorVacation } from "./types"

/**
 * Payload additionnel pour `rules_override` / merge rules_config solveur.
 * Le backend ignore les clés inconnues tant qu’elles ne sont pas dans
 * `rules_config.json` (sauf si `merge_rules` accepte les nouvelles clés — patch).
 *
 * Filtre dynamiquement les créneaux fixes dont le médecin titulaire est en congé
 * afin d'éviter de forcer le solveur à des affectations impossibles (infeasibility).
 */
export function toSolverClinicalRulesPayload(
  weekKey?: string,
  vacations: DoctorVacation[] = [],
) {
  const filteredSlots = DOC022_FIXED_CLINICAL_SLOTS.filter((slot) => {
    if (!weekKey) return true
    const dateStr = dateStrForWeekDay(weekKey, slot.day)
    if (!dateStr) return true
    // Si le médecin est en congé ce jour-là, on ne soumet pas ce créneau fixe au solveur
    const onVacation = isDoctorOnVacationForFixed(slot.doctor, dateStr, vacations)
    return !onVacation
  })

  return {
    doc022_fixed_slots: filteredSlots.map((s) => ({
      row_key: s.row,
      day_name: s.day,
      doctor: s.doctor,
      note: s.note,
    })),
    half_days_off: DOC022_HALF_DAYS_OFF,
    reeduc_allowed: [...DOC022_CLINICAL_ELIGIBILITY.reeduc],
    coro_allowed: [...DOC022_CLINICAL_ELIGIBILITY.coro],
    astreinte_allowed: [...DOC022_CLINICAL_ELIGIBILITY.atl],
    rythmo_allowed: [...DOC022_CLINICAL_ELIGIBILITY.rythmo],
    nct_allowed: ["M", "W"],
  }
}
