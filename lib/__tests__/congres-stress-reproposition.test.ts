/**
 * Run: npx tsx lib/__tests__/congres-stress-reproposition.test.ts
 * Consignes du 25/12/2026 : A jamais au Stress ; « Congrès » = « Congés » ; médecin délogé
 * d'une proposition par une saisie manuelle → reproposé sur une vacation vacante.
 */
import assert from "node:assert/strict"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { relocateDisplacedProposals } from "@/lib/clinical-priority"
import { applyClinicalRotationRules } from "@/lib/clinical-rotation-diversity"
import { isOnLeave } from "@/lib/forced-assignments"
import { replaceProposedDoctorsInTarget } from "@/lib/manual-over-proposals"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"

const wk = "2027-W05" // mardi 02/02/2027
const prop = (v: string[]): any => ({ value: v, type: "doctor", status: "pending" })
const ok = (v: string[]): any => ({ value: v, type: "doctor", status: "validated", manualAssignment: true })
const week = (): any => generateWeekSchedule(wk, [])
const can = (s: any, doc: string, row: string) => canAssignDoctorToSlot(doc, "2027-02-02", row, "MARDI", s, [])

// A : jamais au Stress
{
  assert.equal(can(week(), "A", "Matin - Stress").allowed, false)
  assert.equal(can(week(), "A", "Apm - Stress").allowed, false)
  const out = applyClinicalRotationRules(week(), wk, [])
  for (const row of ["Matin - Stress", "Apm - Stress"])
    for (const day of Object.keys(out[row] ?? {})) assert.ok(!(out as any)[row][day].value.includes("A"))
}

// Congrès : absent, retiré du planning, jamais proposé
{
  const s = week()
  s["Congrès"] = { ...s["Congrès"], MARDI: ok(["G"]) }
  s["Matin - Stress"].MARDI = ok(["G"])
  s["Garde Nuit"].MARDI = ok(["G"])
  assert.equal(can(s, "G", "Matin - ETT salle 1").allowed, false)
  assert.equal(can(s, "G", "Congrès").allowed, true)
  assert.equal(isOnLeave(s, "G", "MARDI", "2027-02-02", []), true)
  const out: any = applyStructuralConstraints(s, wk, [], { vacationsReady: true })
  assert.deepEqual(out["Congrès"].MARDI.value, ["G"])
  assert.deepEqual(out["Matin - Stress"].MARDI.value, [])
  assert.ok(!out["Garde Nuit"].MARDI.value.includes("G"))
}

// Proposition modifiée à la main : le médecin proposé va sur une vacation vacante de la demi-journée
{
  const before = week()
  before["Matin - Stress"].MARDI = prop(["G"])
  const target = replaceProposedDoctorsInTarget(before, "Matin - Stress", "MARDI", "H")
  assert.deepEqual(target.replaced, ["G"])
  const after: any = { ...target.schedule, "Matin - Stress": { ...target.schedule["Matin - Stress"], MARDI: ok(["H"]) } }
  const r = relocateDisplacedProposals(before, after, wk, [])
  assert.equal(r.moved.length, 1)
  assert.equal(r.moved[0].doctor, "G")
  assert.ok(r.moved[0].to.startsWith("Matin - ") && r.moved[0].to !== "Matin - Stress")
  assert.deepEqual((r.schedule as any)[r.moved[0].to].MARDI.value, ["G"])
  assert.equal((r.schedule as any)[r.moved[0].to].MARDI.status, "pending")
  assert.deepEqual((r.schedule as any)["Matin - Stress"].MARDI.value, ["H"])

  // Déjà placé ailleurs par la saisie (déplacement) : rien de plus
  const placed: any = { ...after, "Matin - ETT salle 1": { ...after["Matin - ETT salle 1"], MARDI: ok(["G"]) } }
  assert.equal(relocateDisplacedProposals(before, placed, wk, []).moved.length, 0)
  // Mis en congrès : absent, pas reproposé
  const away: any = { ...after, "Congrès": { ...after["Congrès"], MARDI: ok(["G"]) } }
  const ra = relocateDisplacedProposals(before, away, wk, [])
  assert.deepEqual([ra.moved.length, ra.unplaced.length], [0, 0])
  // Garde : jamais reportée sur une autre tâche par cette règle
  const g = week()
  g["Garde Nuit"].MARDI = prop(["B"])
  assert.equal(relocateDisplacedProposals(g, { ...g, "Garde Nuit": { ...g["Garde Nuit"], MARDI: ok(["G"]) } }, wk, []).moved.length, 0)
}
console.log("✅ A sans stress, congrès = congés, proposition délogée reproposée")
