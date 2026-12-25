/**
 * Run: npx tsx lib/__tests__/case-fermee-fantome.test.ts
 * H forcé par la voix en EE1 mardi matin (case fermée) : invisible, mais bloqué partout ailleurs.
 */
import assert from "node:assert/strict"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import { buildSolverRulesPayload } from "@/lib/solver-rules"
import { reconcileActivities } from "@/lib/voice-activity"
import { applyServerVoiceCommands } from "@/lib/voice-commands"

const wk = "2026-W53"
const row = "Matin - EE1"
const s: any = generateWeekSchedule(wk, [])
s[row].MARDI = { value: ["H"], type: "doctor", status: "validated", forced: ["H"], manualAssignment: true }
assert.equal(canAssignDoctorToSlot("H", "2026-12-29", "Matin - ETT salle 2", "MARDI", s, []).allowed, true, "H libre ailleurs")

const out: any = applyStructuralConstraints(s, wk, [] as any, { vacationsReady: true, isFreshWeek: false } as any)
assert.deepEqual(out[row].MARDI.value, [], "case fermée vidée même si forcée")
assert.ok(!out[row].MARDI.forced?.length)
const p: any = buildSolverRulesPayload(wk, { schedule: out })
assert.ok(!p.fixed_assignments.some((f: any) => f.row === row && f.day === "MARDI"), "plus transmis au solveur")

// Jeudi, EE1 est ouverte : l'affectation forcée reste
s[row].JEUDI = { value: ["H"], type: "doctor", status: "validated", forced: ["H"], manualAssignment: true }
const thu: any = applyStructuralConstraints(s, wk, [] as any, { vacationsReady: true, isFreshWeek: false } as any)
assert.ok(thu[row].JEUDI.value.includes("H"))

// Voix : refus expliqué au lieu d'une affectation invisible
const base: any = generateWeekSchedule(wk, [])
const cmd = { command_type: "assignment", date: "2026-12-29", slot: "matin", activity: "EE1", doctor_in: "H", confidence: "high" }
const run = (text: string) => applyServerVoiceCommands({ [wk]: base }, reconcileActivities(text, [cmd]) as any, [])
const refused = run("mets H en EE1 mardi matin")
assert.equal(refused.applied.length, 0)
assert.ok(refused.warnings.some((w) => /non appliqué.*EE2/.test(w)), refused.warnings.join())
// « EE » sans numéro : la salle ouverte
const ee = run("mets H en EE mardi matin")
assert.deepEqual((ee.weeks[wk] as any)["Matin - EE2"].MARDI.value, ["H"])
console.log("case fermée : pas de médecin fantôme OK")
