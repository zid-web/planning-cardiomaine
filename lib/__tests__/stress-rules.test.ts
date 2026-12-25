/**
 * Run: bunx tsx lib/__tests__/stress-rules.test.ts
 */
import assert from "node:assert/strict"
import {
  applyStressAndDRules,
  applyStressClosedClear,
  isFirstThursdayOfMonth,
  isStressSlotClosed,
} from "@/lib/stress-rules"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { canAssignDoctorToSlot } from "@/lib/slot-blocking"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"

function main() {
  assert.equal(isStressSlotClosed("Apm - Stress", "MERCREDI"), false, "mercredi apm rouvert")
  assert.equal(isStressSlotClosed("Apm - Stress", "VENDREDI"), true)
  assert.equal(isStressSlotClosed("Apm - Stress", "JEUDI"), false)
  assert.equal(isStressSlotClosed("Matin - Stress", "MERCREDI"), false)

  assert.equal(isFirstThursdayOfMonth("2026-08-06"), true) // 1er jeudi août 2026
  assert.equal(isFirstThursdayOfMonth("2026-08-13"), false)
  assert.equal(isFirstThursdayOfMonth("2026-07-02"), true) // 1er jeudi juillet
  assert.equal(isFirstThursdayOfMonth("2026-07-09"), false)

  // Clear Ven Apm Stress (le mercredi apm est conservé)
  let schedule = generateWeekSchedule("2026-W32", [])
  schedule["Apm - Stress"].MERCREDI = { value: ["G"], type: "doctor", status: "validated" }
  schedule["Apm - Stress"].VENDREDI = { value: ["S"], type: "doctor", status: "validated" }
  schedule = applyStressClosedClear(schedule)
  assert.deepEqual(schedule["Apm - Stress"].MERCREDI.value, ["G"])
  assert.deepEqual(schedule["Apm - Stress"].VENDREDI.value, [])

  // W32 = 2026-08-03 → 2026-08-09 ; jeudi = 2026-08-06 = 1er jeudi du mois
  const w32Thu = dateStrForWeekDay("2026-W32", "JEUDI")
  assert.equal(w32Thu, "2026-08-06")
  assert.equal(isFirstThursdayOfMonth(w32Thu!), true)

  let first = generateWeekSchedule("2026-W32", [])
  first = applyStressAndDRules(first, "2026-W32", [])
  assert.deepEqual(first["Matin - Stress"].JEUDI.value, ["D"], "D Stress matin 1er jeudi")
  assert.deepEqual(first["Apm - Stress"].JEUDI.value, ["D"], "D Stress apm 1er jeudi")
  assert.ok(!(first["Apm - EE1"].JEUDI.value || []).includes("D"))
  assert.ok(!(first["Apm - EE2"].JEUDI.value || []).includes("D"))

  // W33 = jeudi 2026-08-13 = 2e jeudi → Stress matin + EE1/EE2 apm
  const w33Thu = dateStrForWeekDay("2026-W33", "JEUDI")
  assert.equal(w33Thu, "2026-08-13")
  assert.equal(isFirstThursdayOfMonth(w33Thu!), false)

  let other = generateWeekSchedule("2026-W33", [])
  other = applyStressAndDRules(other, "2026-W33", [])
  assert.deepEqual(other["Matin - Stress"].JEUDI.value, ["D"])
  assert.ok(!(other["Apm - Stress"].JEUDI.value || []).includes("D"))
  assert.deepEqual(other["Apm - EE1"].JEUDI.value, ["D"])
  assert.deepEqual(other["Apm - EE2"].JEUDI.value, ["D"])

  // Structural + canAssign : vendredi apm toujours fermé
  let blocked = generateWeekSchedule("2026-W32", [])
  blocked["Apm - Stress"].VENDREDI = { value: ["G"], type: "doctor", status: "pending" }
  blocked = applyStructuralConstraints(blocked, "2026-W32", [])
  assert.deepEqual(blocked["Apm - Stress"].VENDREDI.value, [])
  assert.ok(blocked["Matin - Stress"].JEUDI.value.includes("D"))
  assert.ok(blocked["Matin - Stress"].JEUDI.value.includes("Véro"))
  assert.equal(canAssignDoctorToSlot("G", "2026-08-07", "Apm - Stress", "VENDREDI", blocked, []).allowed, false)

  // Mercredi apm : rouvert, groupe écho (H, Z, G, B, S) ou remplaçant uniquement
  // (½ off habituels H/Z/G/B du mercredi apm et autres vacations vidés pour isoler la règle)
  const wed = generateWeekSchedule("2026-W32", [])
  for (const row of Object.keys(wed)) for (const day of Object.keys(wed[row])) wed[row][day] = { value: [], type: "empty", status: "validated" }
  for (const doc of ["H", "Z", "G", "B", "S", "K"]) {
    assert.equal(canAssignDoctorToSlot(doc, "2026-08-05", "Apm - Stress", "MERCREDI", wed, []).allowed, true, `${doc} autorisé`)
  }
  for (const doc of ["W", "M", "O", "U"]) {
    const r = canAssignDoctorToSlot(doc, "2026-08-05", "Apm - Stress", "MERCREDI", wed, [])
    assert.equal(r.allowed, false, `${doc} refusé`)
    assert.match(r.reason || "", /groupe écho/)
  }
  assert.equal(canAssignDoctorToSlot("Dupont", "2026-08-05", "Apm - Stress", "MERCREDI", wed, []).allowed, true, "remplaçant autorisé")
  // Les autres jours ne sont pas touchés ; A, lui, ne fait jamais de Stress (consigne 25/12/2026)
  assert.equal(canAssignDoctorToSlot("H", "2026-08-06", "Apm - Stress", "JEUDI", wed, []).allowed, true)
  assert.equal(canAssignDoctorToSlot("A", "2026-08-06", "Apm - Stress", "JEUDI", wed, []).allowed, false)
  // ½ journée off habituelle : toujours respectée (H off le mercredi apm)
  const withOff = generateWeekSchedule("2026-W32", [])
  assert.equal(canAssignDoctorToSlot("H", "2026-08-05", "Apm - Stress", "MERCREDI", withOff, []).allowed, false)

  // Une case mercredi apm remplie par l'admin survit au pipeline structurel
  let kept = generateWeekSchedule("2026-W32", [])
  kept["Apm - Stress"].MERCREDI = { value: ["K"], type: "doctor", status: "validated", manualAssignment: true }
  kept = applyStructuralConstraints(kept, "2026-W32", [])
  assert.deepEqual(kept["Apm - Stress"].MERCREDI.value, ["K"])

  console.log("✅ stress-rules tests passed")
}

main()
