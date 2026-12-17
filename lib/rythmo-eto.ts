/**
 * Rythmo de P le **mardi** (matin et après-midi) : P est toujours associé à un médecin ETO
 * (H, Z, G ou A) — consigne 17/12/2026. Pendant cette tâche, le médecin associé peut être
 * affecté en même temps en ETT (salle 1 / 2) ou en Cs PSS de la même demi-journée ; il y est
 * alors affiché « /2 » (ex. « A/2 »), et « (ETO) » dans la case Rythmo.
 */
import type { ScheduleData } from "@/lib/types"

export const RYTHMO_P_DOCTOR = "P"
export const RYTHMO_ETO_DAY = "MARDI"
export const RYTHMO_ETO_PARTNERS = ["H", "Z", "G", "A"] as const
export const RYTHMO_ETO_ROWS = ["Matin - Rythmo", "Apm - Rythmo"] as const

const COMPANION_RE = /^(Matin|Apm) - (ETT salle [12]|Cs PSS)$/

const prefixOf = (row: string) => (row.startsWith("Apm") ? "Apm" : "Matin")

export function isRythmoEtoPartnerDoctor(doctorId: string): boolean {
  return (RYTHMO_ETO_PARTNERS as readonly string[]).includes(doctorId)
}

/** Case Rythmo du mardi tenue par P (où un médecin ETO doit être associé). */
export function isRythmoPEtoCell(schedule: ScheduleData | null | undefined, row: string, day: string): boolean {
  if (day !== RYTHMO_ETO_DAY || !(RYTHMO_ETO_ROWS as readonly string[]).includes(row)) return false
  return (schedule?.[row]?.[day]?.value || []).includes(RYTHMO_P_DOCTOR)
}

/** Médecin(s) ETO déjà associé(s) à P dans la case Rythmo. */
export function rythmoEtoPartnersInCell(schedule: ScheduleData, row: string, day: string): string[] {
  if (!isRythmoPEtoCell(schedule, row, day)) return []
  return (schedule[row]?.[day]?.value || []).filter((d) => d !== RYTHMO_P_DOCTOR && isRythmoEtoPartnerDoctor(d))
}

/** ETT salle 1 / 2 ou Cs PSS : tâches cumulables avec l'ETO du Rythmo de P. */
export function isRythmoEtoCompanionRow(row: string): boolean {
  return COMPANION_RE.test(row)
}

/**
 * Exception de créneau : `doctorId` (H, Z, G, A) peut tenir le Rythmo de P (ETO) et une ETT /
 * Cs PSS de la même demi-journée du mardi.
 */
export function isRythmoEtoHalfPair(
  schedule: ScheduleData,
  day: string,
  doctorId: string,
  rowA: string,
  rowB: string,
): boolean {
  if (day !== RYTHMO_ETO_DAY || !isRythmoEtoPartnerDoctor(doctorId)) return false
  const rythmo = (RYTHMO_ETO_ROWS as readonly string[]).includes(rowA) ? rowA : (RYTHMO_ETO_ROWS as readonly string[]).includes(rowB) ? rowB : null
  if (!rythmo) return false
  const other = rythmo === rowA ? rowB : rowA
  if (!isRythmoEtoCompanionRow(other) || prefixOf(other) !== prefixOf(rythmo)) return false
  return isRythmoPEtoCell(schedule, rythmo, day)
}

/** Suffixe d'affichage : « (ETO) » dans la case Rythmo, « /2 » sur l'ETT / Cs PSS cumulée. */
export function rythmoEtoLabelSuffix(schedule: ScheduleData, row: string, day: string, doctorId: string): "eto" | "half" | null {
  if (day !== RYTHMO_ETO_DAY || !isRythmoEtoPartnerDoctor(doctorId)) return null
  if ((RYTHMO_ETO_ROWS as readonly string[]).includes(row)) {
    return rythmoEtoPartnersInCell(schedule, row, day).includes(doctorId) ? "eto" : null
  }
  if (!isRythmoEtoCompanionRow(row)) return null
  const rythmo = `${prefixOf(row)} - Rythmo`
  return rythmoEtoPartnersInCell(schedule, rythmo, day).includes(doctorId) ? "half" : null
}

/**
 * Associe un médecin ETO à P sur le Rythmo du mardi quand il n'y en a pas (case non vidée à la
 * main). Préférence : un médecin déjà en ETT / Cs PSS sur la même demi-journée (cumul « /2 »),
 * puis roulement H → Z → G → A selon la semaine. `canPlace` applique les règles de la saisie.
 */
export function assignRythmoEtoPartners(
  schedule: ScheduleData,
  weekKey: string,
  canPlace: (s: ScheduleData, doctor: string, row: string, day: string) => boolean,
): ScheduleData {
  let next = schedule
  const day = RYTHMO_ETO_DAY
  const weekNum = Number.parseInt(weekKey.split("-W")[1] || "1", 10)
  const k = ((weekNum % RYTHMO_ETO_PARTNERS.length) + RYTHMO_ETO_PARTNERS.length) % RYTHMO_ETO_PARTNERS.length
  const rotation = [...RYTHMO_ETO_PARTNERS.slice(k), ...RYTHMO_ETO_PARTNERS.slice(0, k)]
  for (const row of RYTHMO_ETO_ROWS) {
    const cell = next[row]?.[day]
    if (!cell || cell.closed || !isRythmoPEtoCell(next, row, day)) continue
    if (rythmoEtoPartnersInCell(next, row, day).length > 0) continue
    const prefix = prefixOf(row)
    const onCompanion = (d: string) =>
      [`${prefix} - ETT salle 1`, `${prefix} - ETT salle 2`, `${prefix} - Cs PSS`].some((r) =>
        (next[r]?.[day]?.value || []).includes(d),
      )
    // Même médecin ETO le matin et l'après-midi si possible
    const otherRow = row === "Matin - Rythmo" ? "Apm - Rythmo" : "Matin - Rythmo"
    const sameAsOther = rythmoEtoPartnersInCell(next, otherRow, day)
    const ordered = [...new Set([...sameAsOther, ...rotation.filter(onCompanion), ...rotation])]
    const partner = ordered.find((d) => canPlace(next, d, row, day))
    if (!partner) continue
    next = { ...next, [row]: { ...next[row], [day]: { ...cell, value: [...(cell.value || []), partner], type: "doctor" } } }
  }
  return next
}
