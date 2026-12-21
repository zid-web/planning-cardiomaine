/**
 * Run: npx tsx lib/__tests__/voice-import-apply.test.ts
 * Consigne vocale / PDF : les cases touchées deviennent des saisies admin, respectées par
 * les règles automatiques et transmises au solveur.
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { applyParsedCommandToSchedule, applyMappedExistingSchedule } from "@/lib/guard-api-mapping"
import { finalizeImportedCells } from "@/lib/voice-import-apply"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { buildSolverRulesPayload } from "@/lib/solver-rules"

const wk = "2027-W05" // lundi 01/02/2027
const base: any = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [] as any, { vacationsReady: true, isFreshWeek: true } as any)

{
  const after = applyParsedCommandToSchedule(base, { date: "2027-02-03", slot: "matin", activity: "ETT salle 1", doctor_in: "H" } as any)
  const { schedule, changedCells } = finalizeImportedCells(base, after, wk, [])
  const row = Object.keys(schedule).find((r) => (schedule as any)[r]?.MERCREDI?.value?.includes("H") && !(base as any)[r]?.MERCREDI?.value?.includes("H"))!
  assert.ok(row, "H posé")
  assert.ok(changedCells >= 1)
  const cell: any = (schedule as any)[row].MERCREDI
  assert.equal(cell.status, "validated")
  assert.equal(cell.manualAssignment, true)
  // Les règles automatiques le gardent
  const out: any = applyStructuralConstraints(schedule, wk, [] as any, { vacationsReady: true, isFreshWeek: false } as any)
  assert.ok(out[row].MERCREDI.value.includes("H"), "conservé après les règles")
  // Le solveur le reçoit comme affectation fixe
  const p: any = buildSolverRulesPayload(wk, { schedule: out })
  assert.ok(p.fixed_assignments.some((f: any) => f.row === row && f.day === "MERCREDI" && f.doctors.includes("H")))
  console.log("✅ consigne vocale : saisie admin, conservée et transmise au solveur")
}

{
  const vac = [{ id: "1", doctor_id: "G", start_date: "2027-02-01", end_date: "2027-02-05", created_at: "", updated_at: "" }]
  const after = applyMappedExistingSchedule(base, { "Matin - Cs PSS||JEUDI": ["G"] })
  const { schedule, warnings } = finalizeImportedCells(base, after, wk, vac as any)
  const cell: any = (schedule as any)["Matin - Cs PSS"].JEUDI
  assert.deepEqual(cell.forced, ["G"], "refusé par une règle → forcé")
  assert.ok(warnings.some((w) => w.startsWith("G →")))
  console.log("✅ import : médecin refusé par une règle appliqué en forcé, avec avertissement")
}

{
  const s: any = structuredClone(base)
  s["Apm - Coro"].LUNDI = { value: ["W"], type: "doctor", status: "validated" }
  const after = applyParsedCommandToSchedule(s, { date: "2027-02-01", slot: "am", activity: "Coro", doctor_out: "W", doctor_in: "" } as any)
  const after2: any = { ...after, "Apm - Coro": { ...after["Apm - Coro"], LUNDI: { ...after["Apm - Coro"].LUNDI, value: [] } } }
  const { schedule } = finalizeImportedCells(s, after2, wk, [])
  assert.equal((schedule as any)["Apm - Coro"].LUNDI.manuallyCleared, true)
  console.log("✅ case vidée par la consigne : protégée contre le re-remplissage")
}
