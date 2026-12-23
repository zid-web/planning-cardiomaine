/**
 * Run: npx tsx lib/__tests__/planning-insights.test.ts
 * Indicateurs du tableau de bord et des fiches médecins.
 */
import assert from "node:assert/strict"
import {
  addDaysIso,
  assignmentsOfDoctor,
  categoryOfRow,
  doctorSlots,
  loadByDoctor,
  monthRange,
  rollingMonths,
  uncoveredGuards,
} from "@/lib/planning-insights"
import type { FullSchedule, ScheduleData } from "@/lib/types"

const c = (...value: string[]) => ({ value, type: "doctor" as const, status: "validated" as const })

assert.equal(categoryOfRow("Garde Nuit"), "gardes")
assert.equal(categoryOfRow("Astreintes ATL Midi"), "astreintes")
assert.equal(categoryOfRow("Apm - Cs Tessée"), "consultations")
assert.equal(categoryOfRow("Matin - ETT salle 1"), "examens")
assert.equal(categoryOfRow("Congés"), null)
assert.equal(categoryOfRow("1/2 journée off Matin"), null)

// Semaine 53 de 2026 : à cheval sur deux années
const full: FullSchedule = {
  "2026-W53": {
    "Garde Nuit": { JEUDI: c("Z"), SAMEDI: c("Z", "Dupont") },
    "Matin - Cs PSS": { LUNDI: c("Z", "Z") },
    Congés: { MARDI: c("Z") },
  },
}
assert.deepEqual(monthRange(2026, 12), { from: "2026-12-01", to: "2026-12-31" })
assert.equal(addDaysIso("2026-12-31", 1), "2027-01-01")
const dec = loadByDoctor(full, "2026-12-01", "2026-12-31")
assert.deepEqual(dec.Z, { gardes: 1, astreintes: 0, consultations: 1, examens: 0, total: 2, weekend: 0 })
const jan = loadByDoctor(full, "2027-01-01", "2027-01-31")
assert.equal(jan.Z.gardes, 1)
assert.equal(jan.Z.weekend, 1)
assert.equal(jan.Dupont, undefined, "un remplaçant n'a pas de statistiques")
assert.deepEqual(assignmentsOfDoctor(full, "Z", "2027-01-01", "2027-01-31").map((a) => a.date), ["2027-01-02"])
assert.deepEqual(rollingMonths(2027, 1, 3), [{ year: 2026, month: 11 }, { year: 2026, month: 12 }, { year: 2027, month: 1 }])

const s: ScheduleData = {
  "Matin - Visite": { LUNDI: c("Z") },
  "Apm - Stress": { LUNDI: c("Z") },
  "1/2 journée off Matin": { MARDI: c("Z") },
}
assert.equal(doctorSlots(s, "Z", "LUNDI", null, []).matin, "libre", "la visite ne bloque pas la matinée")
assert.equal(doctorSlots(s, "Z", "LUNDI", null, []).apm, "occupe")
assert.equal(doctorSlots(s, "Z", "MARDI", null, []).matin, "repos")
const leave = [{ doctor_id: "Z", start_date: "2027-01-04", end_date: "2027-01-05" }] as never
assert.equal(doctorSlots(s, "Z", "LUNDI", "2027-01-04", leave).apm, "absent")

assert.equal(uncoveredGuards({ "Garde Matin": { LUNDI: c("I") }, "Garde Nuit": { LUNDI: c("Z") } }).length, 20)
console.log("✅ indicateurs : catégories, bornes de mois, week-ends, disponibilités, gardes à pourvoir")
