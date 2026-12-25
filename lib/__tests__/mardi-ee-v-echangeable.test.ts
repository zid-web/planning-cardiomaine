/**
 * Run: npx tsx lib/__tests__/mardi-ee-v-echangeable.test.ts
 * Mardi après-midi, semaines paires : V proposé en EE1 + EE2, mais échangeable.
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import { applyTuesdayEeVRule } from "@/lib/tuesday-ee-v"

const wk = "2027-W04" // semaine paire, mardi 26/01/2027
const cell = (value: string[], extra: any = {}): any => ({ value, type: "doctor", status: "validated", ...extra })
const week = (ee1: any, ee2: any = cell(["Val"])): any => {
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - EE1"].MARDI = ee1
  s["Apm - EE2"].MARDI = ee2
  return s
}
const ee = (s: any) => [s["Apm - EE1"].MARDI.value, s["Apm - EE2"].MARDI.value]

// Par défaut : Val + V sur les deux salles
assert.deepEqual(ee(applyTuesdayEeVRule(week(cell(["Val"])), wk, false)), [["Val", "V"], ["Val", "V"]])
// Une proposition « Générer » laisse la place à V
assert.deepEqual(ee(applyTuesdayEeVRule(week(cell(["Val", "Z"], { status: "pending" })), wk, false))[0], ["Val", "V"])
// Un autre médecin saisi est accepté et conservé
assert.equal(canAssignDoctorToSlot("Z", "2027-01-26", "Apm - EE1", "MARDI", week(cell(["Val"])), []).allowed, true)
const swapped = week(cell(["Val", "Z"], { manualAssignment: true }), cell(["Val", "Z"], { manualAssignment: true }))
assert.deepEqual(ee(applyTuesdayEeVRule(swapped, wk, false)), [["Val", "Z"], ["Val", "Z"]])
// V retiré à la main : n'y revient pas
const removed = week(cell(["Val"], { removedDoctors: ["V"] }), cell(["Val"], { removedDoctors: ["V"] }))
assert.deepEqual(ee(applyTuesdayEeVRule(removed, wk, false)), [["Val"], ["Val"]])
// V placé à la main ailleurs l'après-midi : il y reste
const elsewhere = week(cell(["Val"]))
elsewhere["Apm - Cs Tessée"].MARDI = cell(["V"], { manualAssignment: true })
const out: any = applyTuesdayEeVRule(elsewhere, wk, false)
assert.deepEqual(ee(out), [["Val"], ["Val"]])
assert.deepEqual(out["Apm - Cs Tessée"].MARDI.value, ["V"])
// V absent : rien
assert.deepEqual(ee(applyTuesdayEeVRule(week(cell(["Val"])), wk, true)), [["Val"], ["Val"]])
console.log("✅ mardi EE : V proposé, échangeable")
