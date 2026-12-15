/**
 * Run: npx tsx lib/__tests__/coro-mercredi-apm.test.ts
 * Coro mercredi après-midi : M / W jamais, sauf semaine où O est en congé (alors à tour de rôle).
 */
import assert from "node:assert/strict"
import { applyCoroWOMRotation } from "@/lib/coro-rotation"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import { applyWednesdayApmCoroRule } from "@/lib/coro-wednesday"

const wk = "2026-W48" // mercredi 25/11/2026
const WED = "2026-11-25"
const oVac: any[] = [{ id: "1", doctor_id: "O", start_date: "2026-11-23", end_date: "2026-11-27" }]
// Équité défavorable à O : avant, la rotation lui préférait M ou W le mercredi apm
const counts: any = { matin: { M: 0, O: 0, W: 0 }, apm: { M: 0, O: 9, W: 0 } }

// --- O présent : O fait la Coro du mercredi apm, jamais M/W ---
{
  const s = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [])
  for (const last of [null, "M", "W"] as const) {
    const r = applyCoroWOMRotation(s, wk, [], counts, last)
    assert.deepEqual(r["Apm - Coro"].MERCREDI.value, ["O"], `O présent → O (dernier=${last})`)
    assert.notDeepEqual(r["Matin - Coro"].MERCREDI.value, ["O"], "le matin va à un autre que O")
  }
  for (const d of ["M", "W"]) {
    const res = canAssignDoctorToSlot(d, WED, "Apm - Coro", "MERCREDI", s, [])
    assert.equal(res.allowed, false, `${d} refusé quand O est là`)
    assert.match(res.reason || "", /O est en congé/)
  }
  assert.equal(canAssignDoctorToSlot("O", WED, "Apm - Coro", "MERCREDI", s, []).allowed, true)
  // Autres jours non concernés
  assert.equal(canAssignDoctorToSlot("M", "2026-11-24", "Apm - Coro", "MARDI", s, []).allowed, true)
  // Proposition M résiduelle retirée par le pipeline ; choix explicite de l'admin conservé
  const p: any = structuredClone(s)
  p["Apm - Coro"].MERCREDI = { value: ["M"], type: "doctor", status: "pending" }
  assert.deepEqual(applyStructuralConstraints(p, wk, [])["Apm - Coro"].MERCREDI.value, [])
  const manual: any = structuredClone(s)
  manual["Apm - Coro"].MERCREDI = { value: ["W"], type: "doctor", status: "validated", manualAssignment: true }
  assert.deepEqual(applyWednesdayApmCoroRule(manual, false)["Apm - Coro"].MERCREDI.value, ["W"])
}

// --- O en congé : M et W à tour de rôle ---
{
  const s = applyStructuralConstraints(generateWeekSchedule(wk, oVac), wk, oVac)
  assert.deepEqual(applyCoroWOMRotation(s, wk, oVac, counts, "M")["Apm - Coro"].MERCREDI.value, ["W"], "après M → W")
  assert.deepEqual(applyCoroWOMRotation(s, wk, oVac, counts, "W")["Apm - Coro"].MERCREDI.value, ["M"], "après W → M")
  for (const d of ["M", "W"]) {
    assert.equal(canAssignDoctorToSlot(d, WED, "Apm - Coro", "MERCREDI", s, oVac).allowed, true, `${d} autorisé quand O est en congé`)
  }
  // La proposition M/W survit au pipeline structurel
  const r = applyStructuralConstraints(applyCoroWOMRotation(s, wk, oVac, counts, "M"), wk, oVac)
  assert.deepEqual(r["Apm - Coro"].MERCREDI.value, ["W"])
}

console.log("✅ coro-mercredi-apm tests passed")
