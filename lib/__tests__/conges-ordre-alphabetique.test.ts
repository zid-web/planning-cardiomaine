/** Run: npx tsx lib/__tests__/conges-ordre-alphabetique.test.ts */
import assert from "node:assert/strict"
import { populateCongesRowFromVacations } from "@/lib/vacation-congés-mapper"
import { schedulesDiffer } from "@/lib/apply-structural-constraints"
import { diffScheduleCells } from "@/lib/schedule-diff"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import type { DoctorVacation } from "@/lib/types"

const wk = "2026-W53"
const vac = (codes: string[]) =>
  codes.map((c, i) => ({ id: String(i), doctor_id: c, start_date: "2026-12-28", end_date: "2027-01-03" })) as DoctorVacation[]
const codes = ["K", "Véro", "T", "V", "Z", "B", "FV", "Val"]
const sorted = ["B", "FV", "K", "T", "V", "Val", "Véro", "Z"]

const base = generateWeekSchedule(wk, [])
const out = populateCongesRowFromVacations(base, vac(codes), wk)
assert.deepEqual(out["Congés"].LUNDI.value, sorted)

// Semaine déjà enregistrée dans l'ancien ordre : reclassée, sans être jugée « modifiée »
const stored = structuredClone(out)
stored["Congés"].LUNDI.value = [...codes]
const shown = populateCongesRowFromVacations(stored, vac(codes), wk)
assert.deepEqual(shown["Congés"].LUNDI.value, sorted)
assert.equal(schedulesDiffer(stored, shown), false)
assert.equal(schedulesDiffer(stored, populateCongesRowFromVacations(stored, vac(["B"]), wk)), true)
assert.equal(diffScheduleCells(stored, shown).length, 0, "reclassement absent de l'historique")
console.log("congés par ordre alphabétique OK")
