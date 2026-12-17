/**
 * Run: npx tsx lib/__tests__/case-fermee.test.ts
 * Case fermée temporairement par l'admin : jamais assignable, toujours vide, jamais proposée.
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { applyTemporaryClosedClear } from "@/lib/closed-slots"
import { buildSolverRulesPayload } from "@/lib/solver-rules"
import { mergeSolverWeekIntoExisting } from "@/lib/guard-api-mapping"

const wk = "2027-W05" // mardi 02/02/2027
const closed = { value: [] as string[], type: "empty" as const, status: "validated" as const, closed: true, manuallyCleared: true }

{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - ETT salle 1"].MARDI = closed
  const r = canAssignDoctorToSlot("H", "2027-02-02", "Matin - ETT salle 1", "MARDI", s, [])
  assert.equal(r.allowed, false)
  assert.match(r.reason || "", /fermée temporairement/)
  assert.equal(canAssignDoctorToSlot("Dr Martin", "2027-02-02", "Matin - ETT salle 1", "MARDI", s, []).allowed, false, "remplaçant refusé aussi")
  assert.equal(canAssignDoctorToSlot("H", "2027-02-02", "Matin - ETT salle 2", "MARDI", s, []).allowed, true, "l'autre salle reste ouverte")
  console.log("✅ case fermée : affectation refusée")
}

{
  // Une règle qui recrée la case ne lève pas la fermeture
  const src: any = generateWeekSchedule(wk, [])
  src["Matin - Cs PSS"].MARDI = closed
  const rewritten: any = structuredClone(src)
  rewritten["Matin - Cs PSS"].MARDI = { value: ["Z"], type: "doctor", status: "validated", patientCounts: { Z: 4 } }
  const o: any = applyTemporaryClosedClear(rewritten, src)
  assert.deepEqual(o["Matin - Cs PSS"].MARDI.value, [])
  assert.equal(o["Matin - Cs PSS"].MARDI.closed, true)
  console.log("✅ fermeture rétablie après réécriture")
}

{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Cs PSS"].MARDI = closed
  s["Garde Matin"].MARDI = { value: ["Z"], type: "doctor", status: "validated", manualAssignment: true }
  const out: any = applyStructuralConstraints(s, wk, [])
  assert.deepEqual(out["Matin - Cs PSS"].MARDI.value, [], "Cs PSS (4) de garde non posée sur une case fermée")
  assert.equal(out["Matin - Cs PSS"].MARDI.closed, true)
  console.log("✅ contraintes structurelles : case fermée vide")
}

{
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - Stress"].MARDI = closed
  const payload: any = buildSolverRulesPayload(wk, { schedule: s })
  const list = JSON.stringify(payload)
  assert.ok(list.includes("fermée temporairement"), "le solveur reçoit la fermeture")
  const gen: any = generateWeekSchedule(wk, [])
  gen["Apm - Stress"].MARDI = { value: ["K"], type: "doctor", status: "pending" }
  const merged: any = mergeSolverWeekIntoExisting(s, gen)
  assert.deepEqual(merged["Apm - Stress"].MARDI.value, [], "aucune proposition sur la case fermée")
  console.log("✅ solveur : case fermée ni envoyée ni proposée")
}
