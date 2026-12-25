/**
 * Run: npx tsx lib/__tests__/compte-conges.test.ts
 */
import assert from "node:assert/strict"
import { computeLeaveBalances, formatWeeksDays, LEAVE_BALANCE_DOCTORS } from "@/lib/leave-balance"

const v = (doctor_id: string, start_date: string, end_date: string, reason?: string): any =>
  ({ id: `${doctor_id}${start_date}`, doctor_id, start_date, end_date, reason })

const by = (list: ReturnType<typeof computeLeaveBalances>, d: string) => list.find((b) => b.doctor === d)!

const out = computeLeaveBalances(
  2027,
  [
    v("A", "2027-02-01", "2027-02-07", "CONGES"), // une semaine
    v("A", "2027-02-03", "2027-02-05"), // chevauchement : compté une fois
    v("A", "2026-12-28", "2027-01-03", "CONGES"), // 1er janvier férié, 2026 ignoré
    v("A", "2027-03-01", "2027-03-02", "FORMATION"),
    v("A", "2027-04-05", "2027-04-09", "RECUPERATION DE CET ETE"),
    v("M", "2027-02-01", "2027-02-05"),
    v("M", "2027-03-01", "2027-03-05", "CONGES"), // mercredi 3 mars en congrès au planning
  ],
  { "2027-W09": { "Congrès": { MERCREDI: { value: ["A", "M"], type: "doctor", status: "validated" } } } as any },
)
// Congrès, formation et récupération : hors décompte
assert.deepEqual(by(out, "A"), { doctor: "A", allowance: 40, taken: 5, remaining: 35 })
assert.deepEqual(by(out, "M"), { doctor: "M", allowance: 45, taken: 9, remaining: 36 })
for (const d of ["FV", "K", "V", "Val", "Véro", "R", "T", "DAAS", "D", "Laura"])
  assert.ok(!(LEAVE_BALANCE_DOCTORS as readonly string[]).includes(d))
assert.equal(formatWeeksDays(40), "8 sem.")
assert.equal(formatWeeksDays(17), "3 sem. 2 j")
assert.equal(formatWeeksDays(0), "0 j")
assert.equal(formatWeeksDays(-3), "dépassé de 3 j")
console.log("✅ compte à rebours des congés")
