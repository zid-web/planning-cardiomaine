/**
 * Run: npx tsx lib/__tests__/capital-conges.test.ts
 */
import assert from "node:assert/strict"
import { computeLeaveCapital, formatPercent, formatWeeksDays, isLeaveReason, LEAVE_BALANCE_DOCTORS, parseLeaveQuotas } from "@/lib/leave-balance"

const v = (doctor_id: string, start_date: string, end_date: string, reason: string | null = "CONGES"): any =>
  ({ id: doctor_id + start_date, doctor_id, start_date, end_date, reason })
const quotas = parseLeaveQuotas(null)
const get = (d: string, year: number, today: string, list: any[], weeks: any = {}, q = quotas) =>
  computeLeaveCapital(year, today, list, q, weeks).find((c) => c.doctor === d)!

// Quotas : 9 semaines pour W, M, O ; 8 pour les autres
for (const d of LEAVE_BALANCE_DOCTORS) assert.equal(quotas[d], ["W", "M", "O"].includes(d) ? 9 : 8, d)
assert.equal(parseLeaveQuotas('{"A":9}').A, 9)
assert.equal(parseLeaveQuotas('{"A":9}').B, 8)
assert.equal(parseLeaveQuotas('{"A":null}').A, null)
assert.equal(parseLeaveQuotas('{"A":12}').A, null)
assert.throws(() => parseLeaveQuotas("[]"))

// Exemples de la consigne : 3 semaines sur 8, 4 semaines sur 9
const three = [v("A", "2027-02-01", "2027-02-07"), v("A", "2027-03-01", "2027-03-05"), v("A", "2027-06-07", "2027-06-11", null)]
let c = get("A", 2027, "2027-12-31", three)
assert.deepEqual([c.capital, c.taken, c.remaining, formatPercent(c.percent!)], [40, 15, 25, "37,5 %"])
c = get("M", 2027, "2027-12-31", [v("M", "2027-02-01", "2027-02-14"), v("M", "2027-06-07", "2027-06-18")])
assert.deepEqual([c.capital, c.taken, c.remaining, formatPercent(c.percent!)], [45, 20, 25, "44,4 %"])

// Le niveau suit le calendrier : pris jusqu'à aujourd'hui, le reste est à venir
c = get("A", 2027, "2027-03-02", three)
assert.deepEqual([c.taken, c.planned, c.remaining], [7, 8, 33])
assert.equal(formatWeeksDays(c.remaining!), "6 semaines + 3 jours")

// Changement d'année : chaque jour va dans son année, 1er janvier férié exclu
const noel = [v("A", "2026-12-28", "2027-01-05")]
assert.equal(get("A", 2026, "2027-02-01", noel).taken, 4)
assert.equal(get("A", 2027, "2027-02-01", noel).taken, 2)

// Congés uniquement
for (const r of [null, "", "CONGES", "Congés", "Vacances", "RTT"]) assert.ok(isLeaveReason(r), String(r))
for (const r of ["CONGRES", "Congrès", "FORMATION", "Séminaire", "Réunion", "RECUPERATION DE CET ETE", "Absence (consigne vocale)"]) {
  assert.ok(!isLeaveReason(r), r)
  assert.equal(get("A", 2027, "2027-12-31", [v("A", "2027-02-01", "2027-02-05", r)]).taken, 0, r)
}
// Un jour de congrès (liste ou planning) posé pendant des congés n'est pas décompté ; chevauchements comptés une fois
const mix = [v("A", "2027-02-01", "2027-02-05"), v("A", "2027-02-04", "2027-02-08"), v("A", "2027-02-02", "2027-02-02", "CONGRES")]
const weeks = { "2027-W05": { Congrès: { MERCREDI: { value: ["A"], type: "doctor", status: "validated" } } } }
assert.equal(get("A", 2027, "2027-12-31", mix, weeks).taken, 4)

// Quota non renseigné : aucun solde inventé
c = get("A", 2027, "2027-12-31", three, {}, { ...quotas, A: null })
assert.deepEqual([c.capital, c.remaining, c.percent, c.taken], [null, null, null, 15])
console.log("✅ capital annuel de congés")
