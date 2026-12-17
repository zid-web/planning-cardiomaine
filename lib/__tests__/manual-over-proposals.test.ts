/**
 * Run: npx tsx lib/__tests__/manual-over-proposals.test.ts
 * Saisie manuelle prioritaire sur les propositions « Générer » (consigne 17/12/2026).
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import {
  proposalsBlockingManualAdd,
  replaceProposedDoctorsInTarget,
  stripDoctorFromProposalCells,
} from "@/lib/manual-over-proposals"

const wk = "2027-W04" // mardi 26/01/2027
const prop = (value: string[]) => ({ value, type: "doctor" as const, status: "pending" as const })
const ok = (value: string[]) => ({ value, type: "doctor" as const, status: "validated" as const })
const check = (doc: string, row: string) => (s: any) =>
  canAssignDoctorToSlot(doc, "2027-01-26", row, "MARDI", s, []).allowed

// 1) G proposé en Cs Tessée matin ; l'admin met G en Cs PSS matin → la proposition Cs Tessée saute
{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Cs Tessée"].MARDI = prop(["G", "H"])
  s["Matin - Stress"].MARDI = prop(["G"])
  const row = "Matin - Cs PSS"
  assert.equal(check("G", row)(s), false, "conflit avant")
  const blocking = proposalsBlockingManualAdd(s, "G", row, "MARDI", check("G", row))
  assert.ok(blocking && blocking.length >= 1)
  const o = stripDoctorFromProposalCells(s, "G", blocking!)
  assert.equal(check("G", row)(o), true, "saisie acceptée après retrait")
  assert.ok(!o["Matin - Cs Tessée"].MARDI.value.includes("G"))
  assert.ok(o["Matin - Cs Tessée"].MARDI.value.includes("H"), "les autres médecins proposés restent")
  console.log("✅ proposition en conflit retirée")
}

// 2) Conflit avec une case validée (saisie) : rien n'est retiré, le refus habituel s'applique
{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Cs Tessée"].MARDI = ok(["G"])
  const row = "Matin - Cs PSS"
  assert.equal(proposalsBlockingManualAdd(s, "G", row, "MARDI", check("G", row)), null)
  console.log("✅ case validée jamais retirée")
}

// 3) Saisie déjà compatible : aucune proposition retirée
{
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - Cs Tessée"].MARDI = prop(["G"])
  const row = "Matin - Cs Tessée"
  assert.deepEqual(proposalsBlockingManualAdd(s, "G", row, "MARDI", check("G", row)), [])
  console.log("✅ pas de retrait inutile")
}

// 4) Garde proposée : l'admin y met un autre médecin → le médecin proposé est remplacé (I reste)
{
  const s: any = generateWeekSchedule(wk, [])
  s["Garde Matin"].MARDI = prop(["B", "I"])
  const { schedule: o, replaced } = replaceProposedDoctorsInTarget(s, "Garde Matin", "MARDI", "G")
  assert.deepEqual(replaced, ["B"])
  assert.deepEqual(o["Garde Matin"].MARDI.value, ["I"])
  // Garde validée : jamais remplacée
  s["Garde Matin"].MARDI = ok(["B", "I"])
  assert.deepEqual(replaceProposedDoctorsInTarget(s, "Garde Matin", "MARDI", "G").replaced, [])
  console.log("✅ garde proposée remplacée par la saisie")
}

// 5) Case vidée de son seul médecin proposé : n'est plus une proposition
{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Stress"].MARDI = prop(["G"])
  const o = stripDoctorFromProposalCells(s, "G", [{ row: "Matin - Stress", day: "MARDI" }])
  assert.deepEqual(o["Matin - Stress"].MARDI.value, [])
  assert.equal(o["Matin - Stress"].MARDI.status, "validated")
  console.log("✅ case proposée vidée proprement")
}
