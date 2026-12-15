import assert from "node:assert/strict"
import { groupStartingAt, rowGroupOf, ROW_GROUPS } from "@/lib/row-groups"
import { generateWeekSchedule, stripRetiredRows } from "@/lib/schedule-utils"
import { buildPlanningPdf } from "@/lib/planning-pdf"

async function main() {
  const rows = Object.keys(generateWeekSchedule("2026-W51", []))

  // CDL supprimée définitivement de la grille
  assert.equal(rows.includes("Hors site - CDL"), false)

  // Chaque ligne (sauf Notes) appartient à l'un des 9 groupes
  const expected: Record<string, string> = {
    "Astreintes ATL Matin": "astreintes", "Astreintes ATL Midi": "astreintes", "Astreintes ATL Nuit": "astreintes",
    "Garde Matin": "gardes", "Garde Midi": "gardes", "Garde Nuit": "gardes",
    "Matin - Visite": "visite",
    "Hors site - NCT": "horsSite", "Hors site - LFB": "horsSite",
    "Matin - Cs PSS": "matin", "Matin - Coro": "matin",
    "Apm - Cs PSS": "apm", "Apm - RÉEDUCATION": "apm",
    "Entrées PSS": "entrees", "Pré-op": "entrees",
    "1/2 journée off Matin": "halfOff", "1/2 journée off Après-midi": "halfOff",
    Congrès: "absences", Congés: "absences",
  }
  for (const [row, id] of Object.entries(expected)) assert.equal(rowGroupOf(row)?.id, id, row)
  for (const row of rows) if (row !== "Notes du jour") assert.ok(rowGroupOf(row), `${row} sans groupe`)
  assert.equal(rowGroupOf("Notes du jour"), null)

  // Les groupes sont contigus : 9 débuts de groupe, dans l'ordre
  const starts = rows.map((_, i) => groupStartingAt(rows, i)?.id).filter(Boolean)
  assert.deepEqual(starts, ["astreintes", "gardes", "visite", "horsSite", "matin", "apm", "entrees", "halfOff", "absences"])

  // 9 couleurs distinctes
  assert.equal(new Set(Object.values(ROW_GROUPS).map((g) => g.accent)).size, 9)

  // Données CDL enregistrées : retirées à l'enregistrement
  const stored = { ...generateWeekSchedule("2026-W51", []), "Hors site - CDL": generateWeekSchedule("2026-W51", [])["Garde Matin"] }
  assert.equal("Hors site - CDL" in stripRetiredRows(stored), false)

  // Le PDF se génère avec les couleurs de groupe et ignore une ligne CDL résiduelle
  const bytes = await buildPlanningPdf("2026-W51", stored)
  assert.ok(bytes.byteLength > 1000)

  console.log("✅ row-groups tests passed")
}

main()
