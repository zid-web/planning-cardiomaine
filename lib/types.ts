/** Créneau d'une vacation hors site : matin, après-midi ou journée entière. */
export type OffSiteSlot = "matin" | "apm" | "day"

export type CellData = {
  value: string[]
  type?: "doctor" | "shift" | "location" | "procedure" | "empty"
  status: "validated" | "pending"
  /** Nom libre d’un remplaçant (admin), affiché en plus des initiales dans `value`. */
  remplacant?: string
  /**
   * True si un admin a explicitement vidé cette case (dernier médecin retiré
   * manuellement). Empêche les mécanismes de remplissage automatique
   * (créneaux fixes, couplages ATL/Garde weekend, etc.) de la re-remplir -
   * distingue "jamais rempli" (peut recevoir un défaut) de "vidé
   * volontairement" (doit rester vide). Confirmé utilisateur 31/07/2026.
   */
  manuallyCleared?: boolean
  /** Médecins retirés de cette case par un admin : « Générer » ne les y repropose pas. */
  removedDoctors?: string[]
  /** Proposition posée sur une case vidée à la main : effacée, la case redevient « vidée ». */
  clearedBefore?: boolean
  /**
   * Case **fermée temporairement** par un admin (modale « Modifier l'affectation ») :
   * affichée « Fermée » d'une couleur distincte, jamais assignable ni proposée par le
   * solveur, jusqu'à sa réouverture.
   */
  closed?: boolean
  /** Fermeture automatique (ex. Rééducation mardi apm quand Z est absente / prise ailleurs). */
  autoClosed?: boolean
  /**
   * Infirmière(s) (Val, Véro) retirée(s) à la main de cette case : son planning fixe ne la
   * remet plus à côté du médecin (voir `restoreNurseFixedAssignments`).
   */
  nurseRemoved?: string[]
  /**
   * True si le contenu de la case a été posé par un admin (modale
   * d'affectation). Les remplissages structurels « souples » (ex. roulement
   * CH / W-O-M des astreintes ATL) ne réécrivent jamais une telle case :
   * un échange CH ↔ W/O/M saisi à la main est conservé.
   */
  manualAssignment?: boolean
  /**
   * Nombre de patients par médecin dans la case, affiché à côté des initiales — ex. le
   * médecin de Garde Matin en Matin - Cs PSS : { B: 4 } → « B (4) ».
   */
  patientCounts?: Record<string, number>
  /** Médecins affectés en forçant une règle (admin) : les règles automatiques ne les retirent pas. */
  forced?: string[]
  /** Médecin de Garde Matin dont l'admin a retiré la Cs PSS (4) : elle n'est plus remise. */
  csPssDeclined?: string
  /**
   * Lignes « Hors site - … » uniquement : créneau réellement occupé.
   * Absent = valeur par défaut de la ligne/jour (voir `lib/off-site-slots.ts`).
   * Détermine la disponibilité du médecin sur l'autre demi-journée.
   */
  offSiteSlot?: OffSiteSlot
  request?: {
    requester: string
    status: "pending" | "validated"
    timestamp: number
  }
}

export type ScheduleData = {
  [key: string]: {
    [key: string]: CellData
  }
}

export type FullSchedule = {
  [weekKey: string]: ScheduleData
}

export type GuardProposal = {
  date: string
  day: string
  user: string
  type: "Garde Matin" | "Garde Midi" | "Garde Nuit"
  isProposal: true
  weekKey: string
}

/**
 * doctor_id can be either:
 * - UUID (for internal doctors with Supabase profiles)
 * - TEXT CODE like "FV" (for external doctors without accounts)
 * This allows vacations to be recorded for both authenticated and external doctors
 */
export type DoctorVacation = {
  id: string
  doctor_id: string // UUID or TEXT code (e.g., "FV", "Z", "A")
  start_date: string // YYYY-MM-DD
  end_date: string // YYYY-MM-DD
  reason?: string
  created_at: string
  updated_at: string
}
