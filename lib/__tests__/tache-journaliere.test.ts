/**
 * Run: npx tsx lib/__tests__/tache-journaliere.test.ts
 * Une tâche par jour pour chaque médecin présent + habitudes fortes dès le premier jet
 * (consignes 17/12/2026).
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { ensureDailyTaskForEachDoctor, applyClinicalPriorityRules } from "@/lib/clinical-priority"
import { buildPatternStats, dominantHabit, usuallyPresentOnDay } from "@/lib/pattern-replay"

const wk = "2027-W06"
const manual = (value: string[]) => ({ value, type: "doctor" as const, status: "validated" as const, manualAssignment: true })
const prop = (value: string[]) => ({ value, type: "doctor" as const, status: "pending" as const })

// Historique : G tient la Cs PSS du mardi matin chaque semaine ; T ne vient jamais le vendredi
const history = Array.from({ length: 8 }, (_, i) => {
  const k = `2026-W${String(40 + i).padStart(2, "0")}`
  const s: any = generateWeekSchedule(k, [])
  s["Matin - Cs PSS"].MARDI = manual(["G"])
  for (const d of ["LUNDI", "MARDI", "MERCREDI", "JEUDI"]) s["Apm - Cs Tessée"][d] = manual(["T"])
  for (const d of ["LUNDI", "MARDI", "MERCREDI", "JEUDI", "VENDREDI"]) s["Matin - ETT salle 1"][d] = manual(["H"])
  return { weekKey: k, schedule: s }
})
const stats = buildPatternStats(history)

assert.equal(dominantHabit(stats, "Matin - Cs PSS", "MARDI"), "G")
assert.equal(usuallyPresentOnDay(stats, "T", "LUNDI"), true)
assert.equal(usuallyPresentOnDay(stats, "T", "VENDREDI"), false)
console.log("✅ habitudes et jours de présence appris")

// 1) Habitude forte : le solveur propose A en Cs PSS mardi matin → G (habitude) à la place
{
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Cs PSS"].MARDI = prop(["A"])
  const o = applyClinicalPriorityRules(s, wk, [], [], stats)
  assert.ok(o["Matin - Cs PSS"].MARDI.value.includes("G"), JSON.stringify(o["Matin - Cs PSS"].MARDI))
  console.log("✅ habitude proposée dès le premier jet")
}

// 2) Une tâche par jour : un médecin sans rien un jour donné reçoit une proposition
{
  const s: any = generateWeekSchedule(wk, [])
  const o = ensureDailyTaskForEachDoctor(s, wk, [], stats)
  const hasTask = (doc: string, day: string) =>
    Object.entries(o).some(([row, days]: any) =>
      !["Congés", "Vacances", "Notes du jour", "Entrées PSS", "1/2 journée off Matin", "1/2 journée off Après-midi"].includes(row) && (days?.[day]?.value || []).includes(doc))
  assert.ok(hasTask("H", "MARDI"), "H a une tâche le mardi")
  assert.ok(o["Matin - ETT salle 1"].MARDI.value.includes("H"), "H proposé sur sa case habituelle")
  assert.ok(hasTask("T", "LUNDI"), "T a une tâche le lundi (jour habituel)")
  assert.ok(!hasTask("T", "VENDREDI"), "T ne vient jamais le vendredi : rien d'imposé")
  assert.ok(!hasTask("K", "LUNDI"), "K jamais présent le lundi")
  // Une case validée n'est jamais touchée
  const v: any = generateWeekSchedule(wk, [])
  v["Matin - Cs PSS"].MARDI = manual(["A"])
  const o2 = ensureDailyTaskForEachDoctor(v, wk, [], stats)
  assert.deepEqual(o2["Matin - Cs PSS"].MARDI.value, ["A"])
  console.log("✅ une tâche par jour, absences respectées")
}

// 3) Congé : pas de tâche
{
  const s: any = generateWeekSchedule(wk, [])
  const vac = [{ doctor_id: "H", start_date: "2027-02-08", end_date: "2027-02-12" }] as any
  const o = ensureDailyTaskForEachDoctor(s, wk, vac, stats)
  const any = Object.values(o).some((days: any) => ["LUNDI", "MARDI"].some((d) => (days?.[d]?.value || []).includes("H")))
  assert.ok(!any, "H en congé : aucune proposition")
  console.log("✅ congés respectés")
}
