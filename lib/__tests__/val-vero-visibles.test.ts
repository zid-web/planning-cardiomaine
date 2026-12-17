/**
 * Run: npx tsx lib/__tests__/val-vero-visibles.test.ts
 * Val et Véro visibles à côté du médecin de leurs tâches fixes (semaines enregistrées),
 * et jeudi des semaines paires : Val EE1 + EE2 le matin, Stress l'après-midi (17/12/2026).
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { valFixedSlotsForWeek, veroFixedSlotsForWeek } from "@/lib/nurse-rules"

const c = (value: string[], extra: Record<string, unknown> = {}) => ({ value, type: "doctor" as const, status: "validated" as const, ...extra })
const saved = (s: any, wk: string, vac: any[] = []) => applyStructuralConstraints(s, wk, vac, { vacationsReady: true, isFreshWeek: false }) as any

{
  // Jeudi semaine paire (S10 2027, jeudi 11/03 = 2e jeudi ; S06 jeudi 11/02 = 2e jeudi)
  for (const [wk, first] of [["2027-W10", false], ["2027-W10", true]] as const) {
    const val = valFixedSlotsForWeek(wk, first).filter((x) => x.day === "JEUDI").map((x) => x.row)
    const vero = veroFixedSlotsForWeek(wk, first).filter((x) => x.day === "JEUDI").map((x) => x.row)
    assert.deepEqual(val, ["Matin - EE1", "Apm - Stress"])
    assert.deepEqual(vero, ["Matin - Stress", "Apm - EE1", "Apm - EE2"])
  }
  // Semaine impaire inchangée
  assert.deepEqual(valFixedSlotsForWeek("2027-W09", false).filter((x) => x.day === "JEUDI").map((x) => x.row), ["Matin - EE1", "Apm - Stress"])
  assert.deepEqual(veroFixedSlotsForWeek("2027-W09", true).filter((x) => x.day === "JEUDI").map((x) => x.row), ["Matin - Stress", "Apm - Stress"])
  console.log("✅ jeudi semaine paire : Val EE matin + Stress après-midi, Véro EE après-midi")
}

{
  // Semaine paire neuve : le jeudi, Val et Véro tiennent chacune leurs cases
  const s: any = applyStructuralConstraints(generateWeekSchedule("2027-W10", []) as any, "2027-W10", [])
  assert.ok(s["Matin - EE1"].JEUDI.value.includes("Val"))
  assert.ok(s["Matin - EE2"].JEUDI.value.includes("Val"))
  assert.ok(s["Apm - Stress"].JEUDI.value.includes("Val"))
  assert.ok(s["Matin - Stress"].JEUDI.value.includes("Véro"))
  assert.ok(s["Apm - EE1"].JEUDI.value.includes("Véro"))
  assert.ok(!s["Apm - Stress"].JEUDI.value.includes("Véro"))
  console.log("✅ semaine paire neuve : jeudi conforme")
}

{
  // Semaine enregistrée : D seul le jeudi après-midi → Véro reposée à côté de lui
  const wk = "2027-W07" // impaire, jeudi 18/02 (pas le 1er) : D + Véro en EE1/EE2 l'après-midi
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - EE1"].JEUDI = c(["D"])
  s["Apm - EE2"].JEUDI = c(["D"])
  s["Matin - Stress"].MARDI = c(["K"], { manualAssignment: true }) // Véro au Stress du mardi matin
  s["Apm - Stress"].LUNDI = c(["S"], { manualAssignment: true }) // Val au Stress du lundi (impaire)
  s["Matin - ETT salle 2"].VENDREDI = c(["H"], { manualAssignment: true }) // salle prise : Val n'y est pas ajoutée
  const o = saved(s, wk)
  assert.ok(o["Apm - EE1"].JEUDI.value.includes("Véro"), "Véro avec D (EE1)")
  assert.ok(o["Apm - EE1"].JEUDI.value.includes("D"))
  assert.ok(o["Matin - Stress"].MARDI.value.includes("Véro") && o["Matin - Stress"].MARDI.value.includes("K"))
  assert.ok(o["Apm - Stress"].LUNDI.value.includes("Val") && o["Apm - Stress"].LUNDI.value.includes("S"))
  assert.deepEqual(o["Matin - ETT salle 2"].VENDREDI.value, ["H"])
  console.log("✅ semaine enregistrée : Val / Véro reposées à côté du médecin")
}

{
  // Retirée à la main, case vidée, congé : jamais remise
  const wk = "2027-W07"
  const s: any = generateWeekSchedule(wk, [])
  s["Matin - Stress"].MARDI = c(["K"], { manualAssignment: true, nurseRemoved: ["Véro"] })
  s["Matin - Stress"].MERCREDI = { value: [], type: "empty", status: "validated", manuallyCleared: true }
  s["Apm - Stress"].LUNDI = c(["S"], { manualAssignment: true })
  const vac = [{ id: "1", doctor_id: "Val", start_date: "2027-02-15", end_date: "2027-02-15", created_at: "", updated_at: "" }]
  const o = saved(s, wk, vac)
  assert.deepEqual(o["Matin - Stress"].MARDI.value, ["K"], "retirée à la main")
  assert.ok(!o["Matin - Stress"].MERCREDI.value.includes("Véro"), "case vidée à la main")
  assert.ok(!o["Apm - Stress"].LUNDI.value.includes("Val"), "congé")
  console.log("✅ retrait manuel / case vidée / congé respectés")
}

{
  // Semaine passée : jamais retouchée
  const wk = "2026-W40"
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - EE1"].JEUDI = c(["D"])
  const o = saved(s, wk)
  assert.ok(!o["Apm - EE1"].JEUDI.value.includes("Véro"))
  console.log("✅ semaines passées non modifiées")
}
