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
  // ETT et EE tels que la dictée les écrit
  ["mets B en été mardi matin", "mets B en ETT mardi matin"],
  ["mets baie en été thé mardi", "mets B en ETT mardi"],
  ["mets B en eté té salle 2", "mets B en ETT salle 2"],
  ["mets B en et tété mardi", "mets B en ETT mardi"],
  ["mets B en hôtété salle un mardi", "mets B en ETT salle 1 mardi"],
  ["mets B en EDT salle deux mardi", "mets B en ETT salle 2 mardi"],
  ["retire baie de l'été mardi", "retire B de l'ETT mardi"],
  ["B est en été salle 1 lundi", "B est en ETT salle 1 lundi"],
  ["mets B en eux mardi matin", "mets B en EE mardi matin"],
  ["mets B en œufs un mardi", "mets B en EE 1 mardi"],
  ["mets B en œufs œufs deux mardi", "mets B en EE 2 mardi"],
  ["mets B en heu heu mardi", "mets B en EE mardi"],
  ["mets B en 2 e mardi", "mets B en EE mardi"],
  ["mets B en 2e mardi", "mets B en EE mardi"],
  ["mets B en e1 mardi", "mets B en EE1 mardi"],
  ["mets B en E E un mardi", "mets B en EE 1 mardi"],
  // Noms complets
  ["mets B en épreuve d'effort mardi", "mets B en EE mardi"],
  ["mets B en épreuve d’effort deux mardi", "mets B en EE 2 mardi"],
  ["mets B en épreuve des forts mardi", "mets B en EE mardi"],
  ["mets B en épreuves d'efforts 1 mardi", "mets B en EE 1 mardi"],
  ["mets B en échographie mardi", "mets B en ETT mardi"],
  ["mets B en échographie salle deux mardi", "mets B en ETT salle 2 mardi"],
  ["mets B en écographie mardi", "mets B en ETT mardi"],
  ["mets B en écho cœur mardi", "mets B en ETT mardi"],
  ["mets B en echo coeur salle 1 mardi", "mets B en ETT salle 1 mardi"],
  ["mets B en écho du cœur mardi", "mets B en ETT mardi"],
  ["mets B en éco de chœur mardi", "mets B en ETT mardi"],
  ["mets B en écho de stress mardi", "mets B en Stress mardi"],
  ["mets B en écho 2 stress mardi", "mets B en Stress mardi"],
  ["mets B en échographie de stress mardi", "mets B en Stress mardi"],
  ["mets B en écho salle 1 mardi", "mets B en écho salle 1 mardi"],
  // … et les mêmes mots dans leur sens courant
  ["S est en congés cet été", "S est en congés cet été"],
  ["S est en congés en été", "S est en congés en été"],
  ["cet été T est de garde mardi", "cet été T est de garde mardi"],
  ["B a été de garde mardi", "B a été de garde mardi"],
  ["mets B en visite en 2027", "mets B en visite en 2027"],
  ["mets B et S avec eux mardi", "mets B et S avec eux mardi"],
  ["retire B de l'ETT un mardi sur deux", "retire B de l'ETT un mardi sur deux"],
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

assert.equal(pickTranscript(["mets B en étang mardi", "mets P en ETT mardi", "mets B en ETT mardi"]), "mets B en ETT mardi")
assert.equal(pickTranscript(["mets B en étang mardi", "mets P en ETT mardi"]), "mets B en étang mardi", "jamais un autre médecin")

const local = (t: string) => parseVoiceCommandLocally(t, "2026-12-24", DOCTORS, "2027-01-25")
assert.equal(local("mets baie en visite mardi")?.doctor_in, "B")
assert.equal(local("T est d'astreinte mardi")?.doctor_in, "T", "« d' » n'est pas D")
assert.equal(local("T a la garde mardi")?.doctor_in, "T")
assert.equal(local("il y a une garde mardi"), null)
assert.equal(local("mets baie en été salle deux mardi matin")?.activity, "ETT salle 2")
assert.equal(local("mets baie en eux deux mardi matin")?.activity, "EE2")
console.log("dictation OK")
