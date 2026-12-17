/**
 * Run: npx tsx lib/__tests__/visite-cs-tessee.test.ts
 * Visite du matin : pas de Cs Tessée le même matin (consigne 17/12/2026).
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { applySlotBlockingStrips, canAssignDoctorToSlot } from "@/lib/slot-blocking"

const c = (value: string[]) => ({ value, type: "doctor" as const, status: "pending" as const })
const wk = "2027-W04" // mardi 26/01/2027

{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Visite"].MARDI = c(["B"])
  assert.equal(canAssignDoctorToSlot("B", "2027-01-26", "Matin - Cs Tessée", "MARDI", s, []).allowed, false)
  // L'après-midi et les autres tâches du matin restent possibles
  assert.equal(canAssignDoctorToSlot("B", "2027-01-26", "Apm - Cs Tessée", "MARDI", s, []).allowed, true)
  assert.equal(canAssignDoctorToSlot("B", "2027-01-26", "Matin - Cs PSS", "MARDI", s, []).allowed, true)
  console.log("✅ Visite → Cs Tessée matin refusée")
}

{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Visite"].MARDI = c(["B"])
  s["Matin - Cs Tessée"].MARDI = c(["B", "G"])
  const o = applySlotBlockingStrips(s)
  assert.deepEqual(o["Matin - Visite"].MARDI.value, ["B"], "la Visite reste")
  assert.deepEqual(o["Matin - Cs Tessée"].MARDI.value, ["G"], "B retirée de la Cs Tessée")
  console.log("✅ proposition Visite + Cs Tessée nettoyée")
}

{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Visite"].MARDI = c(["B"])
  s["Matin - Cs Tessée"].MARDI = { ...c(["B"]), manualAssignment: true }
  const o = applySlotBlockingStrips(s)
  assert.deepEqual(o["Matin - Cs Tessée"].MARDI.value, ["B"], "saisie manuelle respectée")
  assert.deepEqual(o["Matin - Visite"].MARDI.value, ["B"])
  console.log("✅ saisie manuelle respectée")
}

// Même règle pour les trois médecins de la Visite : U, B, A
for (const doc of ["U", "B", "A"]) {
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Visite"].JEUDI = c([doc])
  assert.equal(canAssignDoctorToSlot(doc, "2027-01-28", "Matin - Cs Tessée", "JEUDI", s, []).allowed, false, doc)
  s["Matin - Cs Tessée"].JEUDI = c([doc])
  const o = applySlotBlockingStrips(s)
  assert.deepEqual(o["Matin - Cs Tessée"].JEUDI.value, [], `${doc} retiré de la Cs Tessée`)
  assert.deepEqual(o["Matin - Visite"].JEUDI.value, [doc])
}
console.log("✅ U, B, A")
