/**
 * Run: npx tsx lib/__tests__/reeduc-z-compta.test.ts
 * Rééducation du mardi après-midi : ouverte, n'accepte que « Z compta ».
 */
import assert from "node:assert/strict"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { canAssignDoctorToSlot, formatDoctorWithDoublon } from "@/lib/slot-blocking"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { isSlotClosed } from "@/lib/closed-slots"

const wk = "2027-W05" // mardi 02/02/2027
const row = "Apm - RÉEDUCATION"

assert.equal(isSlotClosed(row, "MARDI"), false, "mardi apm ouvert")
assert.equal(isSlotClosed(row, "JEUDI"), true, "jeudi toujours fermé")

{
  const s: any = generateWeekSchedule(wk, [])
  assert.equal(canAssignDoctorToSlot("Z", "2027-02-02", row, "MARDI", s, []).allowed, true)
  for (const d of ["B", "S", "H", "Dr Martin"]) {
    const r = canAssignDoctorToSlot(d, "2027-02-02", row, "MARDI", s, [])
    assert.equal(r.allowed, false, `${d} refusé`)
    assert.match(r.reason || "", /Z compta/)
  }
  assert.equal(canAssignDoctorToSlot("B", "2027-02-01", row, "LUNDI", s, []).allowed, true, "lundi inchangé")
  console.log("✅ seule Z est acceptée le mardi après-midi")
}

{
  const out: any = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, [] as any, { vacationsReady: true, isFreshWeek: true } as any)
  assert.deepEqual(out[row].MARDI.value, ["Z"])
  assert.equal(formatDoctorWithDoublon(out, "MARDI", "Z", row), "Z compta")
  console.log("✅ semaine fraîche : case remplie par « Z compta »")
}

{
  const vac = [{ id: "1", doctor_id: "Z", start_date: "2027-02-01", end_date: "2027-02-05", created_at: "", updated_at: "" }]
  const out: any = applyStructuralConstraints(generateWeekSchedule(wk, []), wk, vac as any, { vacationsReady: true, isFreshWeek: true } as any)
  assert.deepEqual(out[row].MARDI.value, [], "Z en congé : case vide")
  assert.equal(out[row].MARDI.closed, true, "Z en congé : case fermée")
  // Z de retour : la case se rouvre d'elle-même
  const back: any = applyStructuralConstraints(out, wk, [] as any, { vacationsReady: true, isFreshWeek: false } as any)
  assert.deepEqual(back[row].MARDI.value, ["Z"])
  assert.ok(!back[row].MARDI.closed, "rouverte")
  console.log("✅ Z absente : case fermée automatiquement, rouverte à son retour")
}

{
  const s: any = generateWeekSchedule(wk, [])
  s[row].MARDI = { value: ["B"], type: "doctor", status: "pending" }
  const out: any = applyStructuralConstraints(s, wk, [] as any, { vacationsReady: true, isFreshWeek: false } as any)
  assert.deepEqual(out[row].MARDI.value, ["Z"], "autre médecin remplacé par Z")
  console.log("✅ semaine enregistrée : autre médecin remplacé par Z")
}

{
  // Z prise ailleurs le mardi après-midi (saisie manuelle EE1) : case fermée, EE1 conservée
  const s: any = generateWeekSchedule(wk, [])
  s["Apm - EE1"].MARDI = { value: ["Z"], type: "doctor", status: "validated", manualAssignment: true }
  const out: any = applyStructuralConstraints(s, wk, [] as any, { vacationsReady: true, isFreshWeek: true } as any)
  assert.ok(out["Apm - EE1"].MARDI.value.includes("Z"), "Z reste en EE1")
  assert.deepEqual(out[row].MARDI.value, [])
  assert.equal(out[row].MARDI.closed, true, "case fermée automatiquement")
  console.log("✅ Z prise ailleurs : case fermée automatiquement")
}

{
  // Fermeture manuelle de l'admin respectée
  const s: any = generateWeekSchedule(wk, [])
  s[row].MARDI = { value: [], type: "empty", status: "validated", closed: true, manuallyCleared: true }
  const out: any = applyStructuralConstraints(s, wk, [] as any, { vacationsReady: true, isFreshWeek: false } as any)
  assert.deepEqual(out[row].MARDI.value, [])
  assert.equal(out[row].MARDI.closed, true)
  console.log("✅ fermeture manuelle respectée")
}
