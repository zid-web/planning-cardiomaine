/** Run: npx tsx lib/__tests__/voice-commands.test.ts */
import assert from "node:assert/strict"
import { alignToDisplayedWeek, applyServerVoiceCommands, needsServerInterpretation } from "@/lib/voice-commands"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { generateWeekSchedule } from "@/lib/schedule-utils"

const wk = "2027-W05" // lundi 01/02/2027
const base: any = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [] as any, { vacationsReady: true, isFreshWeek: true } as any)
const put = (s: any, row: string, day: string, value: string[]) => ({
  ...s,
  [row]: { ...s[row], [day]: { ...s[row]?.[day], value, type: value.length ? "doctor" : "empty", status: "validated", closed: undefined } },
})

{
  // Retrait + ajout dans la même phrase
  const full: any = { [wk]: put(base, "Garde Nuit", "MARDI", ["S"]) }
  const r = applyServerVoiceCommands(full, [
    { command_type: "removal", date: "2027-02-02", slot: "nuit", activity: "GARDE", doctor_out: "S" },
    { command_type: "assignment", date: "2027-02-03", slot: "nuit", activity: "GARDE", doctor_in: "Z" },
  ])
  const s: any = r.weeks[wk]
  assert.deepEqual(s["Garde Nuit"].MARDI.value, [])
  assert.equal(s["Garde Nuit"].MARDI.manuallyCleared, true, "Générer ne la remplit pas à nouveau")
  assert.ok(s["Garde Nuit"].MERCREDI.value.includes("Z"))
  assert.equal(r.applied.length, 2)
  assert.deepEqual(full[wk]["Garde Nuit"].MARDI.value, ["S"], "entrée non modifiée")
}
{
  const r = applyServerVoiceCommands({ [wk]: put(base, "Garde Nuit", "MARDI", ["B"]) } as any, [
    { command_type: "removal", date: "2027-02-02", slot: "nuit", activity: "GARDE", doctor_out: "S" },
  ])
  assert.deepEqual(r.weeks, {})
  assert.deepEqual(r.applied, [])
  assert.ok(r.warnings[0].includes("rien à retirer"))
}
{
  // Coro indisponible : cases vides fermées, cases remplies conservées ; période sur deux semaines
  const s = put(put(base, "Apm - Coro", "MARDI", []), "Apm - Coro", "LUNDI", ["M"])
  const r = applyServerVoiceCommands({ [wk]: s } as any, [
    { command_type: "room_maintenance", date: "2027-02-01", end_date: "2027-02-08", slots: ["am"], activity: "CORO" },
  ])
  const out: any = r.weeks[wk]
  assert.equal(out["Apm - Coro"].MARDI.closed, true)
  assert.ok(!out["Apm - Coro"].LUNDI.closed)
  assert.deepEqual(out["Apm - Coro"].LUNDI.value, ["M"])
  assert.ok(r.warnings.some((w) => w.includes("déjà remplie")))
  assert.ok(!out["Matin - Coro"].MARDI?.closed, "matin non concerné")
}
{
  const s = put(put(base, "Matin - Cs PSS", "JEUDI", ["G"]), "Apm - Cs PSS", "JEUDI", ["G"])
  const r = applyServerVoiceCommands({ [wk]: s } as any, [
    { command_type: "partial_absence", date: "2027-02-04", slots: ["matin"], doctor_in: "G" },
  ])
  const out: any = r.weeks[wk]
  assert.ok(!out["Matin - Cs PSS"].JEUDI.value.includes("G"))
  assert.ok(out["Apm - Cs PSS"].JEUDI.value.includes("G"))
  assert.deepEqual(r.absences, [])
}
{
  const r = applyServerVoiceCommands({ [wk]: base }, [
    { command_type: "assignment", date: "2027-02-01", end_date: "2027-02-05", activity: "CONGE", slot: "matin", doctor_in: "A" },
  ])
  assert.deepEqual(r.absences, [{ doctor: "A", start: "2027-02-01", end: "2027-02-05", congres: false }])
}
{
  const cmds = [{ date: "2026-12-29" }, { date: "2026-12-30" }]
  assert.deepEqual(alignToDisplayedWeek("mets A mardi et Z mercredi", cmds, "2027-02-01").map((c) => c.date), ["2027-02-02", "2027-02-03"])
  assert.equal(alignToDisplayedWeek("mets A le 29/12", cmds, "2027-02-01"), cmds)
  assert.equal(alignToDisplayedWeek("mets A demain", cmds, "2027-02-01"), cmds)
}
for (const t of [
  "retire S de la garde de mardi soir",
  "S est absent demain matin seulement",
  "mets A mardi et Z mercredi en garde",
  "la salle de coro est en maintenance jeudi",
  "enlève B de la consultation lundi et mets G",
]) assert.equal(needsServerInterpretation(t), true, t)
for (const t of [
  "FV est absent la semaine 53 donc il ne peut plus faire la garde de nuit de lundi 28/12",
  "S remplace B en garde mardi soir",
  "Val en congés vendredi",
  "A en congés du lundi 01/02 au vendredi 05/02",
  "W remplace M en coro jeudi",
]) assert.equal(needsServerInterpretation(t), false, t)
console.log("✅ voice-commands")
