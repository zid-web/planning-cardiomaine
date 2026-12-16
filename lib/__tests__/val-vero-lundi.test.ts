/**
 * Run: npx tsx lib/__tests__/val-vero-lundi.test.ts
 * Lundi : semaine impaire = Val au Stress toute la journée (Véro absente) ;
 *         semaine paire   = Véro au Stress toute la journée (Val absente).
 */
import assert from "node:assert/strict"
import { valFixedSlotsForWeek, veroFixedSlotsForWeek } from "@/lib/nurse-rules"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { generateWeekSchedule } from "@/lib/schedule-utils"

const monday = (slots: { row: string; day: string }[]) =>
  slots.filter((s) => s.day === "LUNDI").map((s) => s.row).sort()
const STRESS_DAY = ["Apm - Stress", "Matin - Stress"]

for (const firstThu of [false, true]) {
  // Impaire (S51) : Val Stress lundi matin + après-midi, Véro rien
  assert.deepEqual(monday(valFixedSlotsForWeek("2026-W51", firstThu)), STRESS_DAY)
  assert.deepEqual(monday(veroFixedSlotsForWeek("2026-W51", firstThu)), [])
  // Paire (S52) : Véro Stress lundi matin + après-midi, Val rien
  assert.deepEqual(monday(veroFixedSlotsForWeek("2026-W52", firstThu)), STRESS_DAY)
  assert.deepEqual(monday(valFixedSlotsForWeek("2026-W52", firstThu)), [])
}

// Pipeline complet
for (const [wk, present, absent] of [["2027-W03", "Val", "Véro"], ["2027-W04", "Véro", "Val"]] as const) {
  const s = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [])
  for (const row of STRESS_DAY) {
    const v = s[row].LUNDI.value || []
    assert.ok(v.includes(present), `${wk} ${row} lundi : ${present} attendu (${v})`)
    assert.ok(!v.includes(absent), `${wk} ${row} lundi : ${absent} absente (${v})`)
  }
  for (const row of Object.keys(s)) {
    if (row === "Congés" || row === "Notes du jour") continue
    assert.ok(!(s[row].LUNDI?.value || []).includes(absent), `${wk} : ${absent} nulle part le lundi (${row})`)
  }
}

console.log("✅ val-vero-lundi tests passed")
