/** Run: npx tsx lib/__tests__/dictation.test.ts */
import assert from "node:assert/strict"
import { normalizeDictation as n, pickTranscript } from "@/lib/dictation"
import { collectSpeechTranscript } from "@/lib/speech-recognition"
import { parseVoiceCommandLocally } from "@/lib/voice-local-parse"
import { DOCTORS } from "@/lib/constants"

const cases: Array<[string, string]> = [
  ["retire baie de la visite mardi", "retire B de la visite mardi"],
  ["mets bébé en visite mardi", "mets B en visite mardi"],
  ["Baie est absent jeudi", "B est absent jeudi"],
  ["remplace baie par esse mardi en garde", "remplace B par S mardi en garde"],
  ["j'ai remplace eau en coro lundi", "G remplace O en coro lundi"],
  ["mets à en visite jeudi", "mets A en visite jeudi"],
  ["mets au en coro mercredi", "mets O en coro mercredi"],
  ["le docteur cas est de garde mardi", "le docteur K est de garde mardi"],
  ["est-ce remplace paix en garde", "S remplace P en garde"],
  ["retire esse de elle f baie jeudi", "retire S de LFB jeudi"],
  ["retire S de l f b jeudi", "retire S de LFB jeudi"],
  ["mets baie à p s s l jeudi", "mets B à PSSL jeudi"],
  ["double v et aime en coro", "W et M en coro"],
  ["mets B et à en visite", "mets B et A en visite"],
  ["effe vé est absent la semaine 53", "FV est absent la semaine 53"],
  ["mets baie comme Bernard en visite mardi", "mets B en visite mardi"],
  ["mets pays comme Bernard en visite mardi", "mets B en visite mardi"],
  ["mets véro en stress lundi", "mets Véro en stress lundi"],
  // Phrases normales : inchangées
  ["mets à la garde de mardi le docteur S", "mets à la garde de mardi le docteur S"],
  ["retire des gardes le docteur S", "retire des gardes le docteur S"],
  ["S est en congés du 28/12 au 03/01", "S est en congés du 28/12 au 03/01"],
  ["Z fait la garde de nuit à la place de H", "Z fait la garde de nuit à la place de H"],
  ["il y a une maintenance de la salle de coro lundi", "il y a une maintenance de la salle de coro lundi"],
  ["retire des astreintes le docteur S", "retire des astreintes le docteur S"],
  ["mets baie d'astreinte lundi", "mets B d'astreinte lundi"],
  ["en cas de besoin, S est de garde", "en cas de besoin, S est de garde"],
  ["vide la case LFB de jeudi", "vide la case LFB de jeudi"],
]
for (const [heard, want] of cases) {
  assert.equal(n(heard), want)
  assert.equal(n(want), want, `stable : ${want}`)
}
// Chaque code dicté tel quel reste ce code
for (const code of DOCTORS) assert.equal(n(`mets ${code} en garde mardi`), `mets ${code} en garde mardi`)

assert.equal(pickTranscript(["mets bain en visite", "mets baie en visite"]), "mets baie en visite")
assert.equal(pickTranscript(["bonjour", "bonsoir"]), "bonjour")
assert.equal(
  collectSpeechTranscript({ resultIndex: 0, results: [{ isFinal: true, length: 2, 0: { transcript: "retire bain de la visite" }, 1: { transcript: "retire B de la visite" } }] }, "").finalText,
  "retire B de la visite",
)

const local = (t: string) => parseVoiceCommandLocally(t, "2026-12-24", DOCTORS, "2027-01-25")
assert.equal(local("mets baie en visite mardi")?.doctor_in, "B")
assert.equal(local("T est d'astreinte mardi")?.doctor_in, "T", "« d' » n'est pas D")
assert.equal(local("T a la garde mardi")?.doctor_in, "T")
assert.equal(local("il y a une garde mardi"), null)
console.log("dictation OK")
