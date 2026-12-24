/** Run: npx tsx lib/__tests__/voice-activity.test.ts */
import assert from "node:assert/strict"
import { mentionedActivities, reconcileActivities } from "@/lib/voice-activity"
import { applyServerVoiceCommands } from "@/lib/voice-commands"
import { parseVoiceCommandLocally } from "@/lib/voice-local-parse"
import { mergeSolverWeekIntoExisting, resolveRowKey } from "@/lib/guard-api-mapping"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { generateWeekSchedule } from "@/lib/schedule-utils"

const wk = "2027-W07" // jeudi 18/02/2027
const opts: any = { vacationsReady: true, isFreshWeek: true }
const base: any = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [], opts)
const put = (s: any, row: string, day: string, value: string[]) => ({
  ...s, [row]: { ...s[row], [day]: { value, type: value.length ? "doctor" : "empty", status: "validated" } },
})
/** Ce que renvoyait le serveur : garde de nuit supposée. */
const guess = { command_type: "removal", date: "2027-02-18", slot: "nuit", activity: "GARDE", doctor_out: "S", confidence: "low" }
const run = (text: string, s: any, cmds: any[] = [guess]) => applyServerVoiceCommands({ [wk]: s }, reconcileActivities(text, cmds))
let s = base
for (const row of Object.keys(s)) if (s[row]?.JEUDI?.value?.includes("S")) s = put(s, row, "JEUDI", [])
s = put(put(s, "Hors site - LFB", "JEUDI", ["S"]), "Garde Nuit", "JEUDI", ["G"])

// Cas signalé le 24/12/2026
for (const text of ["retire S de LFB jeudi 18/02", "enlève S de la Ferté-Bernard jeudi 18 février", "retire S de L.F.B jeudi"]) {
  const r = run(text, s)
  const week: any = r.weeks[wk]
  assert.deepEqual(week["Hors site - LFB"].JEUDI.value, [], text)
  assert.deepEqual(week["Garde Nuit"].JEUDI.value, ["G"])
  assert.deepEqual(r.warnings, [])
  // La rotation H/S/G ne le remet pas
  const again: any = applyStructuralConstraints(week, wk, [], { ...opts, isFreshWeek: false })
  assert.deepEqual(again["Hors site - LFB"].JEUDI.value, [])
  // « Générer » non plus
  const merged: any = mergeSolverWeekIntoExisting(again, put(put({}, "Hors site - LFB", "JEUDI", ["S"]), "Hors site - IRM", "MARDI", ["A"]))
  assert.deepEqual(merged["Hors site - LFB"].JEUDI.value, [])
}
// Activité non dite : l'unique case du médecin, sinon rien et on dit où il est
assert.deepEqual((run("retire S jeudi 18/02", s).weeks[wk] as any)["Hors site - LFB"].JEUDI.value, [])
{
  const r = run("retire S jeudi 18/02", put(s, "Apm - Cs PSS", "JEUDI", ["S"]))
  assert.deepEqual(r.weeks, {})
  assert.ok(r.warnings[0].includes("Hors site - LFB") && r.warnings[0].includes("Apm - Cs PSS"))
}
// Activité dite mais médecin ailleurs : rien n'est touché
{
  const r = run("retire S de la garde jeudi 18/02", s)
  assert.deepEqual(r.weeks, {})
  assert.ok(r.warnings[0].includes("Hors site - LFB"), r.warnings[0])
}
// Créneau supposé faux ; créneau dit : respecté
{
  const both = put(put(s, "Matin - ETT salle 2", "JEUDI", ["S"]), "Apm - ETT salle 2", "JEUDI", ["S"])
  const cmd = { ...guess, slot: "matin", activity: "ETT salle 1" }
  const pm: any = run("retire S de l'ETT jeudi après-midi", both, [{ ...cmd, slot: "am" }]).weeks[wk]
  assert.deepEqual(pm["Apm - ETT salle 2"].JEUDI.value, [])
  assert.deepEqual(pm["Matin - ETT salle 2"].JEUDI.value, ["S"])
  const all: any = run("retire S de l'ETT jeudi", both, [cmd]).weeks[wk]
  assert.deepEqual([...all["Apm - ETT salle 2"].JEUDI.value, ...all["Matin - ETT salle 2"].JEUDI.value], [])
}
// Plusieurs consignes : seule celle qui ne correspond à rien de dit est corrigée
{
  const cmds = reconcileActivities("retire S de LFB jeudi et mets Z en garde mardi", [
    { ...guess, activity: "NCT" }, { command_type: "assignment", activity: "GARDE", confidence: "high" } as any])
  assert.deepEqual(cmds.map((c) => c.activity), ["LFB", "GARDE"])
  assert.equal(reconcileActivities("mets Z mardi", [{ activity: "GARDE", confidence: "low" }])[0].activity, null)
  assert.equal(reconcileActivities("Z en congés mardi", [{ activity: "VACANCES", confidence: "low" }])[0].activity, "VACANCES")
}
assert.deepEqual(mentionedActivities("S en entrées PSS puis PSSL et Cs PSS"), ["ENTREES PSS", "PSSL", "CS PSS"])
assert.deepEqual(mentionedActivities("astreinte de nuit"), ["ASTREINTE"])
assert.deepEqual(mentionedActivities("Z fait la nuit de mardi"), ["GARDE"])
assert.deepEqual(mentionedActivities("mets Z mardi"), [])

// Toutes les lignes du planning sont reconnues à partir de leur propre nom
for (const row of Object.keys(base)) {
  if (/^(Congés|Congrès|Notes du jour|1\/2)/.test(row)) continue
  const slot = /^Apm|Midi$/.test(row) ? "am" : /Nuit$/.test(row) ? "nuit" : "matin"
  const label = row.replace(/^(Matin|Apm|Hors site) - /, "").replace(/ (Matin|Midi|Nuit)$/, "")
  assert.equal(resolveRowKey(slot, label.toUpperCase(), "JEUDI"), row, row)
}
const local = (t: string) => parseVoiceCommandLocally(t, "2027-02-15", ["S", "A", "Z"], "2027-02-15")
assert.equal(local("mets A en visite jeudi")?.activity, "VISITE")
assert.equal(local("mets S en entrées PSS jeudi")?.activity, "ENTREES PSS")
assert.equal(local("mets S à la Ferté Bernard jeudi")?.activity, "LFB")
assert.equal(local("mets S jeudi"), null, "pas de garde supposée")
console.log("voice-activity OK")
