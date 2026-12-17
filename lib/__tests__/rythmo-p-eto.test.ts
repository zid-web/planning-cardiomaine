/**
 * Run: npx tsx lib/__tests__/rythmo-p-eto.test.ts
 * Rythmo de P le mardi : un ETO (H, Z, G, A) associé, cumulable avec ETT / Cs PSS (« /2 »).
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { applySlotBlockingStrips, canAssignDoctorToSlot, formatDoctorWithDoublon } from "@/lib/slot-blocking"
import { applyClinicalRotationRules } from "@/lib/clinical-rotation-diversity"
import { RYTHMO_ETO_PARTNERS } from "@/lib/rythmo-eto"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"

const c = (value: string[]) => ({ value, type: "doctor" as const, status: "validated" as const, manualAssignment: true })
const wk = "2027-W05" // mardi 02/02/2027, jeudi 04/02/2027
const TUE = "2027-02-02"

{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Rythmo"].MARDI = c(["P"])
  s["Matin - ETT salle 1"].MARDI = c(["A"])
  // A en ETT peut être associé au Rythmo de P (et inversement)
  assert.equal(canAssignDoctorToSlot("A", TUE, "Matin - Rythmo", "MARDI", s, []).allowed, true)
  s["Matin - Rythmo"].MARDI = c(["P", "A"])
  assert.equal(canAssignDoctorToSlot("A", TUE, "Matin - Cs PSS", "MARDI", s, []).allowed, false, "pas déjà ETT + Cs PSS")
  const o = applySlotBlockingStrips(s)
  assert.deepEqual(o["Matin - Rythmo"].MARDI.value, ["P", "A"])
  assert.deepEqual(o["Matin - ETT salle 1"].MARDI.value, ["A"])
  assert.equal(formatDoctorWithDoublon(o, "MARDI", "A", "Matin - ETT salle 1"), "A/2")
  assert.equal(formatDoctorWithDoublon(o, "MARDI", "A", "Matin - Rythmo"), "A (ETO)")
  assert.equal(formatDoctorWithDoublon(o, "MARDI", "P", "Matin - Rythmo"), "P")
  console.log("✅ ETO + ETT même matin : conservés, « A/2 » et « A (ETO) »")
}

{
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - Rythmo"].MARDI = c(["P", "G"])
  s["Apm - Cs PSS"].MARDI = c(["G"])
  const o = applySlotBlockingStrips(s)
  assert.deepEqual(o["Apm - Cs PSS"].MARDI.value, ["G"])
  assert.equal(formatDoctorWithDoublon(o, "MARDI", "G", "Apm - Cs PSS"), "G/2")
  // Autre tâche (Stress) : toujours incompatible
  assert.equal(canAssignDoctorToSlot("G", TUE, "Apm - Stress", "MARDI", s, []).allowed, false)
  console.log("✅ ETO + Cs PSS même après-midi : « G/2 », Stress refusé")
}

{
  // Uniquement le mardi : le jeudi, pas d'exception
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - Rythmo"].JEUDI = c(["P"])
  s["Apm - ETT salle 1"].JEUDI = c(["H"])
  assert.equal(canAssignDoctorToSlot("H", "2027-02-04", "Apm - Rythmo", "JEUDI", s, []).allowed, false)
  // Sans P (Rythmo de A), pas d'exception non plus
  const t: any = generateWeekSchedule(wk, [])
  t["Matin - Rythmo"].MARDI = c(["U"])
  t["Matin - ETT salle 1"].MARDI = c(["H"])
  assert.equal(canAssignDoctorToSlot("H", TUE, "Matin - Rythmo", "MARDI", t, []).allowed, false)
  console.log("✅ exception limitée au Rythmo de P le mardi")
}

{
  // Générer : un ETO est associé à P mardi matin et après-midi, de préférence le même
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Rythmo"].MARDI = c(["P"])
  s["Apm - Rythmo"].MARDI = c(["P"])
  const o: any = applyClinicalRotationRules(s, wk, [])
  const am = o["Matin - Rythmo"].MARDI.value.filter((d: string) => d !== "P")
  const pm = o["Apm - Rythmo"].MARDI.value.filter((d: string) => d !== "P")
  assert.equal(am.length, 1, "un ETO le matin")
  assert.equal(pm.length, 1, "un ETO l'après-midi")
  assert.ok((RYTHMO_ETO_PARTNERS as readonly string[]).includes(am[0]))
  assert.equal(am[0], pm[0], "même ETO matin et après-midi")
  // Idempotent
  const o2: any = applyClinicalRotationRules(o, wk, [])
  assert.deepEqual(o2["Matin - Rythmo"].MARDI.value, o["Matin - Rythmo"].MARDI.value)
  console.log(`✅ Générer : ${am[0]} associé à P (ETO) mardi`)
}

{
  // Contraintes structurelles complètes : l'ETO et sa Cs PSS / ETT restent en place
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Rythmo"].MARDI = c(["P", "A"])
  s["Matin - ETT salle 2"].MARDI = c(["A"])
  s["Apm - Rythmo"].MARDI = c(["P", "H"])
  s["Apm - Cs PSS"].MARDI = c(["H"])
  const o: any = applyStructuralConstraints(s, wk, [])
  assert.deepEqual(o["Matin - Rythmo"].MARDI.value, ["P", "A"])
  assert.deepEqual(o["Matin - ETT salle 2"].MARDI.value, ["A"])
  assert.deepEqual(o["Apm - Rythmo"].MARDI.value, ["P", "H"])
  assert.ok(o["Apm - Cs PSS"].MARDI.value.includes("H"))
  console.log("✅ contraintes structurelles : ETO + ETT / Cs PSS conservés")
}
