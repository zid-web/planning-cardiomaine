/**
 * Run: npx tsx lib/__tests__/compte-rebours-conges.test.ts
 */
import assert from "node:assert/strict"
import { countdownTicks, isLeaveReason, leaveCountdown, leaveName, leavePeriods } from "@/lib/leave-countdown"

const v = (start_date: string, end_date: string, reason: string | null = "CONGES"): any =>
  ({ id: start_date, doctor_id: "A", start_date, end_date, reason })

for (const r of [null, "", "CONGES", "Congés", "congé d'été", "Vacances", "RTT"]) assert.ok(isLeaveReason(r), String(r))
for (const r of ["CONGRES", "Congrès", "FORMATION", "Séminaire", "Réunion", "RECUPERATION DE CET ETE", "Congrès puis vacances", "Absence (consigne vocale)"])
  assert.ok(!isLeaveReason(r), r)

// Congrès et formation avant les congés : jamais visés par le compte à rebours
const list = [
  v("2027-01-04", "2027-01-06", "CONGRES"),
  v("2027-01-11", "2027-01-15", "FORMATION"),
  v("2026-12-21", "2026-12-27"),
  v("2027-03-01", "2027-03-07"),
]
let s = leaveCountdown("A", list, "2026-12-28")
assert.equal(s.status, "waiting")
assert.equal(s.period!.start, "2027-03-01")
assert.equal(s.daysLeft, 63)
assert.equal(s.waitDays, 64)
// Le mercure monte chaque jour jusqu'au départ
const levels = ["2026-12-28", "2027-01-20", "2027-02-20", "2027-02-28"].map((d) => leaveCountdown("A", list, d).progress)
assert.deepEqual([...levels].sort((a, b) => a - b), levels)
assert.ok(levels[0] >= 0 && levels[3] < 1)

// En congé du premier au dernier jour, puis passage au suivant
for (const d of ["2026-12-21", "2026-12-25", "2026-12-27"]) {
  s = leaveCountdown("A", list, d)
  assert.equal(s.status, "onLeave")
  assert.equal(s.progress, 1)
  assert.equal(s.following!.start, "2027-03-01")
}
assert.equal(leaveCountdown("A", list, "2027-03-08").status, "none")
assert.equal(leaveCountdown("B", list, "2026-12-28").status, "none")

// Deux semaines qui se suivent = un seul congé ; une semaine travaillée les sépare
assert.deepEqual(leavePeriods("A", [v("2027-07-12", "2027-07-16"), v("2027-07-19", "2027-07-25")]), [{ start: "2027-07-12", end: "2027-07-25" }])
assert.equal(leavePeriods("A", [v("2027-07-05", "2027-07-11"), v("2027-07-19", "2027-07-25")]).length, 2)

assert.equal(leaveName({ start: "2027-07-12", end: "2027-07-25" }), "Vacances d’été")
assert.equal(leaveName({ start: "2027-01-28", end: "2027-02-02" }), "Congés")
assert.deepEqual(countdownTicks(64), [0, 14, 30, 60])
console.log("✅ compte à rebours : congés uniquement")
