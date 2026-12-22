/**
 * Run: npx tsx lib/__tests__/voice-absence-conge.test.ts
 * Absence dictée → période de congé (semaine ISO ou dates explicites).
 */
import assert from "node:assert/strict"
import { parseVoiceCommandLocally, resolveAbsenceRange } from "@/lib/voice-local-parse"
import { DOCTORS } from "@/lib/constants"

const K = DOCTORS as unknown as string[]
const t = "FV est absent la semaine 53 donc il ne peut plus faire la garde de nuit de lundi 28/12"
for (const week of ["2026-12-21", "2026-12-28"]) {
  const r = parseVoiceCommandLocally(t, "2026-12-22", K, week)
  assert.equal(r?.doctor_in, "FV")
  assert.equal(r?.activity, "VACANCES")
  assert.equal(r?.date, "2026-12-28", `semaine 53 démarre le 28/12 (affichée ${week})`)
  assert.equal(r?.end_date, "2027-01-03")
}
console.log("✅ « absent la semaine 53 » → congé du 28/12/2026 au 03/01/2027")

assert.deepEqual(resolveAbsenceRange("Z en congé du 28/12 au 03/01", "2026-12-22"), { start: "2026-12-28", end: "2027-01-03" })
assert.deepEqual(resolveAbsenceRange("A absente semaine 2", "2026-12-22", "2026-12-21"), { start: "2027-01-11", end: "2027-01-17" })
const one = parseVoiceCommandLocally("B absent le 30/12", "2026-12-22", K, "2026-12-21")
assert.equal(one?.date, "2026-12-30")
assert.equal(one?.end_date, "2026-12-30")
console.log("✅ plages « du … au … », semaine de l'année suivante, jour unique")

assert.equal(parseVoiceCommandLocally("H en coro lundi 28/12 après-midi", "2026-12-22", K, "2026-12-21")?.date, "2026-12-28", "date explicite prioritaire sur le jour nommé")
assert.equal(parseVoiceCommandLocally("H en coro 4 janvier matin", "2026-12-22", K, "2026-12-21")?.date, "2027-01-04", "année la plus proche")
console.log("✅ dates explicites (28/12, 4 janvier)")
