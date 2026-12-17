/**
 * Run: npx tsx lib/__tests__/preop-hors-site.test.ts
 * Pré-op (vacation non bloquante) : compatible avec un hors site journée (LFB du jeudi).
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { applySlotBlockingStrips } from "@/lib/slot-blocking"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"

const c = (value: string[]) => ({ value, type: "doctor" as const, status: "validated" as const, manualAssignment: true })
const wk = "2027-W05" // jeudi 04/02/2027

{
  const s: any = generateWeekSchedule(wk, [])
  s["Hors site - LFB"].JEUDI = c(["G"])
  s["Pré-op"].JEUDI = c(["A", "G"])
  const o = applySlotBlockingStrips(s)
  assert.deepEqual(o["Pré-op"].JEUDI.value, ["A", "G"], "G reste au Pré-op")
  assert.deepEqual(o["Hors site - LFB"].JEUDI.value, ["G"], "G reste en LFB")
  console.log("✅ LFB + Pré-op : les deux sont conservés")
}

{
  const s: any = generateWeekSchedule(wk, [])
  s["Hors site - LFB"].JEUDI = c(["G"])
  s["Pré-op"].JEUDI = c(["G"])
  const out: any = applyStructuralConstraints(s, wk, [])
  const o = out.schedule ?? out
  assert.ok(o["Pré-op"].JEUDI.value.includes("G"), "G saisi au Pré-op survit aux contraintes")
  console.log("✅ contraintes structurelles : Pré-op conservé")
}

{
  // Une vraie vacation du matin reste incompatible avec le LFB journée
  const s: any = generateWeekSchedule(wk, [])
  s["Hors site - LFB"].JEUDI = c(["G"])
  s["Matin - ETT salle 1"].JEUDI = { ...c(["G"]), manualAssignment: false, status: "pending" }
  const o = applySlotBlockingStrips(s)
  assert.ok(!o["Matin - ETT salle 1"].JEUDI.value.includes("G"), "ETT retirée")
  console.log("✅ LFB + ETT matin : ETT retirée")
}
