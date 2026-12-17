/**
 * Run: npx tsx lib/__tests__/cs-pss-manual.test.ts
 * U/B/S sont exclus de la Cs PSS pour les propositions automatiques, mais une
 * saisie de l'admin (case manuelle) est conservée par les recalculs.
 */
import assert from "node:assert/strict"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { generateWeekSchedule } from "@/lib/schedule-utils"

const wk = "2027-W03"
const s: any = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [])
s["Matin - Cs PSS"].MERCREDI = { type: "doctor", value: ["K", "O", "U"], status: "validated", manualAssignment: true }
s["Apm - Cs PSS"].JEUDI = { type: "doctor", value: ["A", "U"], status: "validated" }
const out = applyStructuralConstraints(s, wk, [], { isFreshWeek: false })
assert.ok(out["Matin - Cs PSS"].MERCREDI.value.includes("U"), "U saisi à la main en Cs PSS : conservé")
assert.deepEqual(out["Apm - Cs PSS"].JEUDI.value, ["A"], "U proposé automatiquement en Cs PSS : retiré")
console.log("✅ cs-pss-manual tests passed")
