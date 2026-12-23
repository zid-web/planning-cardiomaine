/**
 * Run: npx tsx lib/__tests__/planning-move.test.ts
 * Glisser-déposer : déplacement / échange avec les règles de la saisie manuelle.
 */
import assert from "node:assert/strict"
import { planMove } from "@/lib/planning-move"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { DAYS } from "@/lib/constants"
import type { DoctorVacation, ScheduleData } from "@/lib/types"

const WEEK = "2027-W04" // sans jour férié
const NO_LEAVE: DoctorVacation[] = []

function emptyWeek(): ScheduleData {
  const s = structuredClone(generateWeekSchedule(WEEK, []))
  for (const row of Object.keys(s)) for (const d of DAYS) s[row][d] = { value: [], type: "empty", status: "validated" }
  return s
}
const put = (s: ScheduleData, row: string, day: string, ...docs: string[]) => {
  s[row][day] = { value: docs, type: "doctor", status: "validated" }
}

{
  const s = emptyWeek()
  put(s, "Matin - ETT salle 1", "LUNDI", "Z")
  const before = JSON.stringify(s)
  const r = planMove(s, WEEK, NO_LEAVE, {
    doctor: "Z",
    from: { row: "Matin - ETT salle 1", day: "LUNDI" },
    to: { row: "Matin - ETT salle 2", day: "LUNDI" },
  })
  assert.ok(r.ok, r.ok ? "" : r.reason)
  assert.deepEqual(r.schedule["Matin - ETT salle 1"].LUNDI.value, [])
  assert.equal(r.schedule["Matin - ETT salle 1"].LUNDI.manuallyCleared, true)
  assert.deepEqual(r.schedule["Matin - ETT salle 2"].LUNDI.value, ["Z"])
  assert.equal(r.schedule["Matin - ETT salle 2"].LUNDI.manualAssignment, true)
  assert.equal(JSON.stringify(s), before, "le planning d'origine n'est pas modifié")
  console.log("✅ déplacement simple, case de départ protégée du remplissage automatique")
}

{
  const s = emptyWeek()
  put(s, "Garde Nuit", "MARDI", "S")
  put(s, "Garde Nuit", "JEUDI", "G")
  const r = planMove(s, WEEK, NO_LEAVE, {
    doctor: "S",
    from: { row: "Garde Nuit", day: "MARDI" },
    to: { row: "Garde Nuit", day: "JEUDI" },
  }, { force: true })
  assert.ok(r.ok, r.ok ? "" : r.reason)
  assert.equal(r.swappedWith, "G")
  assert.deepEqual(r.schedule["Garde Nuit"].MARDI.value, ["G"])
  assert.deepEqual(r.schedule["Garde Nuit"].JEUDI.value, ["S"])
  const off = (day: string) => [
    ...r.schedule["1/2 journée off Matin"][day].value,
    ...r.schedule["1/2 journée off Après-midi"][day].value,
  ]
  assert.ok(off("MERCREDI").includes("G"), "repos du lendemain pour G")
  assert.ok(off("VENDREDI").includes("S"), "repos du lendemain pour S")
  assert.ok(!off("MERCREDI").includes("S"), "l'ancien repos de S disparaît")
  console.log("✅ gardes de nuit échangées, repos du lendemain recalculés")
}

{
  const s = emptyWeek()
  put(s, "Matin - Stress", "LUNDI", "Z")
  const leave = [{ id: "1", doctor_id: "Z", start_date: "2027-01-26", end_date: "2027-01-26" }] as unknown as DoctorVacation[]
  const move = { doctor: "Z", from: { row: "Matin - Stress", day: "LUNDI" }, to: { row: "Matin - Stress", day: "MARDI" } }
  for (const force of [false, true]) {
    const r = planMove(s, WEEK, leave, move, { force })
    assert.ok(!r.ok)
    assert.equal(r.canForce, false)
  }
  console.log("✅ jamais de déplacement vers un jour de congé, même forcé")
}

{
  const s = emptyWeek()
  put(s, "Matin - ETT salle 1", "LUNDI", "Z")
  put(s, "Matin - Stress", "MARDI", "Z")
  const move = { doctor: "Z", from: { row: "Matin - Stress", day: "MARDI" }, to: { row: "Matin - Stress", day: "LUNDI" } }
  const r = planMove(s, WEEK, NO_LEAVE, move)
  assert.ok(!r.ok && r.canForce, "créneau déjà pris : refusé, forçable")
  const f = planMove(s, WEEK, NO_LEAVE, move, { force: true })
  assert.ok(f.ok && f.forcedReason)
  assert.ok(f.schedule["Matin - Stress"].LUNDI.forced?.includes("Z"))
  console.log("✅ chevauchement refusé, forçable par l'admin")
}

{
  const s = emptyWeek()
  put(s, "Garde Nuit", "MARDI", "S")
  put(s, "Matin - Stress", "LUNDI", "Z")
  s["Matin - EE1"].MARDI = { value: [], type: "empty", status: "validated", closed: true }
  const from = { row: "Matin - Stress", day: "LUNDI" }
  assert.ok(!planMove(s, WEEK, NO_LEAVE, { doctor: "Z", from, to: { row: "Garde Nuit", day: "MARDI" } }).ok)
  assert.ok(!planMove(s, WEEK, NO_LEAVE, { doctor: "Z", from, to: { row: "Matin - EE1", day: "MARDI" } }, { force: true }).ok)
  assert.ok(!planMove(s, WEEK, NO_LEAVE, { doctor: "Z", from, to: { row: "Congés", day: "MARDI" } }, { force: true }).ok)
  console.log("✅ garde occupée, case fermée et ligne Congés refusées")
}
