/**
 * Run: npx tsx lib/__tests__/preop-entrees-pool.test.ts
 * Seuls A, U, P, B, G, Z, H, S, W, M, O participent au roulement Pré-op et Entrées PSS.
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import { applyEntreesPssRules, PRE_OP_ENTREES_POOL } from "@/lib/entrees-pss"
import { buildSolverRulesPayload } from "@/lib/solver-rules"

const wk = "2027-W05"
const cell = (v: string[], extra: any = {}) => ({ value: v, type: v.length ? "doctor" : "empty", status: "validated", ...extra })

assert.deepEqual([...PRE_OP_ENTREES_POOL].sort(), ["A", "B", "G", "H", "M", "O", "P", "S", "U", "W", "Z"])

{
  const s: any = generateWeekSchedule(wk, [])
  for (const row of ["Pré-op", "Entrées PSS"]) {
    for (const d of ["K", "R", "V", "T"]) {
      const r = canAssignDoctorToSlot(d, "2027-02-03", row, "MERCREDI", s, [])
      assert.equal(r.allowed, false, `${d} refusé en ${row}`)
      assert.match(r.reason || "", /roulement/)
    }
    for (const d of ["U", "P", "M", "O", "A"]) {
      const r = canAssignDoctorToSlot(d, "2027-02-03", row, "MERCREDI", s, [])
      assert.doesNotMatch(r.reason || "", /roulement/, `${d} autorisé en ${row}`)
    }
  }
  console.log("✅ Pré-op / Entrées PSS : seuls les médecins du roulement sont assignables")
}

{
  const s: any = generateWeekSchedule(wk, [])
  s["Garde Midi"].MERCREDI = cell(["K"])
  s["Garde Midi"].JEUDI = cell(["U"])
  s["Entrées PSS"].MERCREDI = cell(["K"], { status: "pending" })
  const out: any = applyEntreesPssRules(s)
  assert.deepEqual(out["Entrées PSS"].MERCREDI.value, [], "K de garde : pas posé en Entrées PSS")
  assert.deepEqual(out["Entrées PSS"].JEUDI.value, ["U"], "U de garde : posé en Entrées PSS")
  console.log("✅ Entrées PSS : médecin de garde hors roulement non posé")
}

{
  const p: any = buildSolverRulesPayload(wk, { schedule: generateWeekSchedule(wk, []) as any })
  const txt = JSON.stringify(p)
  assert.match(txt, /"pool":\["A","H","W","B","Z","G","S","U","P","M","O"\]/)
  console.log("✅ règles solveur : pool transmis")
}
