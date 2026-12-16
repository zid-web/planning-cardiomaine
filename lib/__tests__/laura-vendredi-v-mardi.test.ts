/**
 * Run: npx tsx lib/__tests__/laura-vendredi-v-mardi.test.ts
 * Consigne 12/2026 :
 * - Laura au Stress tous les vendredis matin (paires et impaires) ;
 * - semaines paires, mardi après-midi : Val en EE1 + EE2 avec le Dr V.
 */
import assert from "node:assert/strict"
import { lauraFixedSlotsForWeek, veroFixedSlotsForWeek } from "@/lib/nurse-rules"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import type { DoctorVacation } from "@/lib/types"

// Laura : vendredi matin Stress, toutes semaines
for (const wk of ["2027-W03", "2027-W04"]) {
  assert.deepEqual(lauraFixedSlotsForWeek(wk), [{ row: "Matin - Stress", day: "VENDREDI", slot: "matin" }])
}
assert.ok(!veroFixedSlotsForWeek("2027-W04", false).some((s) => s.row === "Matin - Stress" && s.day === "VENDREDI"))

for (const wk of ["2027-W03", "2027-W04"]) {
  const s = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [])
  const fri = s["Matin - Stress"].VENDREDI.value
  assert.ok(fri.includes("Laura"), `${wk} : Laura au Stress vendredi matin (${fri})`)
  assert.ok(!fri.includes("Véro"), `${wk} : Véro pas au Stress vendredi matin (${fri})`)
}

// Semaine paire (2027-W04, mardi 2027-01-26) : EE1 + EE2 = Val + V
const even = "2027-W04"
const s = applyStructuralConstraints(generateWeekSchedule(even, []), even, [])
for (const row of ["Apm - EE1", "Apm - EE2"]) {
  const v = s[row].MARDI.value
  assert.ok(v.includes("Val") && v.includes("V"), `${row} mardi : Val + V (${v})`)
  assert.equal(v.filter((d) => d !== "Val").length, 1, `${row} : un seul médecin (${v})`)
}
for (const [row, days] of Object.entries(s)) {
  if (!row.startsWith("Apm - ") || row.endsWith("EE1") || row.endsWith("EE2")) continue
  assert.ok(!(days.MARDI?.value || []).includes("V"), `V nulle part ailleurs mardi am (${row})`)
}
// Autres médecins refusés sur EE mardi am ; V refusé ailleurs
assert.equal(canAssignDoctorToSlot("Z", "2027-01-26", "Apm - EE1", "MARDI", s, []).allowed, false)
assert.equal(canAssignDoctorToSlot("V", "2027-01-26", "Apm - Cs Tessée", "MARDI", s, []).allowed, false)
assert.equal(canAssignDoctorToSlot("V", "2027-01-26", "Apm - EE2", "MARDI", s, []).allowed, true)

// Semaine impaire : pas de V imposé
const odd = applyStructuralConstraints(generateWeekSchedule("2027-W03", []), "2027-W03", [])
assert.ok(!odd["Apm - EE1"].MARDI.value.includes("V"), "impaire : pas de V imposé")

// V en congé : règle levée
const vac: DoctorVacation[] = [{ doctor_id: "V", start_date: "2027-01-25", end_date: "2027-01-29" } as DoctorVacation]
const off = applyStructuralConstraints(generateWeekSchedule(even, []), even, vac)
assert.ok(!off["Apm - EE1"].MARDI.value.includes("V"), "V en congé : non posé")


// Saisie manuelle respectée
const man = generateWeekSchedule(even, [])
man["Apm - EE1"].MARDI = { value: ["Val", "Z"], type: "doctor", status: "validated", manualAssignment: true }
const manOut = applyStructuralConstraints(man, even, [])
assert.ok(manOut["Apm - EE1"].MARDI.value.includes("Z") && !manOut["Apm - EE1"].MARDI.value.includes("V"))

console.log("✅ laura-vendredi-v-mardi tests passed")
