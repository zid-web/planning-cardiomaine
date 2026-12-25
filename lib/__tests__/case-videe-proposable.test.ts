/**
 * Run: npx tsx lib/__tests__/case-videe-proposable.test.ts
 * Case vidée à la main : « Générer » peut y proposer un médecin, sauf celui qui en a été retiré.
 */
import assert from "node:assert/strict"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { noteRemovedDoctors, openClearedCells, settleClearedCells } from "@/lib/cleared-cells"
import { clearSolverProposals } from "@/lib/clear-solver-proposals"
import { applyClinicalPriorityRules } from "@/lib/clinical-priority"
import { applyClinicalRotationRules } from "@/lib/clinical-rotation-diversity"
import { isSolverProposalCell, mergeSolverWeekIntoExisting } from "@/lib/guard-api-mapping"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { buildSolverRulesPayload } from "@/lib/solver-rules"

const wk = "2027-W05"
const opts: any = { vacationsReady: true, isFreshWeek: false }
const structural = (s: any): any => applyStructuralConstraints(s, wk, [] as any, opts)
const emptied = (doctors: string[]): any =>
  noteRemovedDoctors(
    { value: doctors, type: "doctor", status: "validated" },
    { value: [], type: "empty", status: "validated", manuallyCleared: true },
  )
/** Même chaîne que le bouton « Générer » après la réponse du solveur. */
const generate = (existing: any, solver: any): any =>
  settleClearedCells(existing, applyClinicalRotationRules(openClearedCells(structural(mergeSolverWeekIntoExisting(existing, solver))), wk, []))

const ROW = "Matin - ETT salle 1"
const base: any = structural(generateWeekSchedule(wk, []))
base[ROW].MERCREDI = emptied(["H"])
base["Hors site - LFB"].JEUDI = emptied(["S"])
base["1/2 journée off Après-midi"].LUNDI = emptied(["B"])
base["Matin - ETT salle 2"].MERCREDI = { value: [], type: "empty", status: "validated", closed: true, manuallyCleared: true }
assert.deepEqual(base[ROW].MERCREDI.removedDoctors, ["H"])

// À l'ouverture du planning (règles automatiques) : la case reste vide
assert.deepEqual(structural(base)["Hors site - LFB"].JEUDI.value, [])

// Consignes envoyées au solveur
const p: any = buildSolverRulesPayload(wk, { schedule: base })
assert.ok(!p.cleared_cells.some((c: any) => c.row === ROW), "le solveur peut remplir la case")
assert.ok(p.cleared_cells.some((c: any) => c.row.startsWith("1/2 journée off")), "½ off : reste vidée")
assert.ok(p.forbidden[ROW].MERCREDI.includes("H"), "pas le médecin retiré")
assert.ok(!p.forbidden[ROW].MERCREDI.includes("Z"))
assert.deepEqual(p.removed_doctors.find((c: any) => c.row === "Hors site - LFB")?.doctors, ["S"])

// Le solveur propose un autre médecin : proposition violette
const prop = (d: string): any => ({ value: [d], type: "doctor", status: "pending" })
const out = generate(base, { [ROW]: { MERCREDI: prop("Z") }, "Hors site - LFB": { JEUDI: { ...prop("H"), status: "validated" } }, "Matin - ETT salle 2": { MERCREDI: prop("G") } })
assert.deepEqual(out[ROW].MERCREDI.value, ["Z"])
assert.ok(isSolverProposalCell(ROW, out[ROW].MERCREDI))
assert.deepEqual(out["Hors site - LFB"].JEUDI.value, ["H"])
assert.equal(out["Hors site - LFB"].JEUDI.status, "pending", "toujours à valider")
assert.deepEqual(out["Matin - ETT salle 2"].MERCREDI.value, [], "case fermée : jamais proposée")
// (K, jamais présent le lundi, y est remis par sa règle fixe)
assert.ok(!out["1/2 journée off Après-midi"].LUNDI.value.includes("B"))
const reopened = structural(out)
assert.deepEqual(reopened[ROW].MERCREDI.value, ["Z"], "conservée à la réouverture")
assert.deepEqual(reopened["Hors site - LFB"].JEUDI.value, ["H"])

// « Effacer propositions » : la case redevient vidée, S ne revient pas en LFB
const cleared = structural(clearSolverProposals(out).schedule)
assert.equal(cleared[ROW].MERCREDI.manuallyCleared, true)
assert.deepEqual(cleared["Hors site - LFB"].JEUDI.value, [])

// Le solveur renvoie quand même le médecin retiré : jamais remis
const again = generate(base, { [ROW]: { MERCREDI: prop("H") }, "Hors site - LFB": { JEUDI: prop("S") } })
assert.ok(!again[ROW].MERCREDI.value.includes("H"))
assert.deepEqual(again["Hors site - LFB"].JEUDI.value, [])
assert.equal(again["Hors site - LFB"].JEUDI.manuallyCleared, true, "sans proposition : reste vidée")
assert.ok(!applyClinicalPriorityRules(openClearedCells(base), wk, [])[ROW].MERCREDI.value.includes("H"))

// Remis à la main : il n'est plus écarté
assert.equal(noteRemovedDoctors(base[ROW].MERCREDI, { value: ["H"], type: "doctor", status: "validated" }).removedDoctors, undefined)
console.log("case vidée : proposable par « Générer » OK")
