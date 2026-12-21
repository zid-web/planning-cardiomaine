/**
 * Run: npx tsx lib/__tests__/voice-semaine-affichee.test.ts
 * Consigne vocale : un jour nommé désigne ce jour de la semaine **affichée**.
 */
import assert from "node:assert/strict"
import { parseVoiceCommandLocally, resolveCommandDate } from "@/lib/voice-local-parse"
import { DOCTORS } from "@/lib/constants"

const K = DOCTORS as unknown as string[]
const today = "2026-12-23" // mercredi
const week = "2026-12-21" // lundi de la semaine affichée

assert.equal(parseVoiceCommandLocally("mets H en ETT salle 1 lundi matin", today, K, week)?.date, "2026-12-21", "lundi = lundi de la semaine affichée")
assert.equal(parseVoiceCommandLocally("B en cs pss mardi prochain matin", today, K, week)?.date, "2026-12-29", "prochain = semaine suivante")
assert.equal(parseVoiceCommandLocally("Z de garde demain", today, K, week)?.date, "2026-12-24", "demain inchangé")
assert.equal(resolveCommandDate("coro vendredi", today, "2027-01-04"), "2027-01-08", "autre semaine affichée")
console.log("✅ jours nommés résolus dans la semaine affichée")

const r = parseVoiceCommandLocally("A à la place de W au stress lundi matin", today, K, week)
assert.equal(r?.doctor_in, "A")
assert.equal(r?.doctor_out, "W")
console.log("✅ « X à la place de Y » : X entre, Y sort")

assert.equal(parseVoiceCommandLocally("B en cs pss mardi prochain matin", today, K, week)?.doctor_in, "B", "« ch » de prochain ≠ CH")
assert.equal(parseVoiceCommandLocally("CH de garde lundi", today, K, week)?.doctor_in, "CH")
console.log("✅ alias prononcés reconnus en mots entiers seulement")
