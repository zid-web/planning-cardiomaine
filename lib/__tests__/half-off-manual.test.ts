/**
 * Run: npx tsx lib/__tests__/half-off-manual.test.ts
 * Une saisie admin dans « 1/2 journée off » survit aux recalculs automatiques
 * (offs habituels + récupération après garde de nuit), qui la complètent sans l'effacer.
 */
import assert from "node:assert/strict"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { applyHabitualHalfDaysOff, syncRecoveryOffsAfterNightGuardChange } from "@/lib/half-day-off"
import { generateWeekSchedule } from "@/lib/schedule-utils"

const wk = "2027-W04"
for (const row of ["1/2 journée off Matin", "1/2 journée off Après-midi"]) {
  let s = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [])
  const habitual = [...s[row].MARDI.value]
  s[row].MARDI = { ...s[row].MARDI, value: [...habitual, "P"], type: "doctor", manualAssignment: true }
  s = applyHabitualHalfDaysOff(s)
  s = syncRecoveryOffsAfterNightGuardChange(s, "LUNDI")
  s = applyStructuralConstraints(s, wk, [], { isFreshWeek: false })
  assert.ok(s[row].MARDI.value.includes("P"), `${row} : P saisi à la main conservé (${s[row].MARDI.value})`)
  for (const d of habitual) assert.ok(s[row].MARDI.value.includes(d), `${row} : off habituel ${d} conservé`)

  // Sans saisie manuelle : nettoyage automatique inchangé
  let auto = generateWeekSchedule(wk, [])
  auto[row].MARDI = { ...auto[row].MARDI, value: ["P"], type: "doctor" }
  auto = applyHabitualHalfDaysOff(auto)
  assert.ok(!auto[row].MARDI.value.includes("P"), `${row} : valeur automatique orpheline nettoyée`)
}
console.log("✅ half-off-manual tests passed")
