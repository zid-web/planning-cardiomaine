/**
 * Groupes de lignes de la grille « Planning global » et du PDF, chacun avec sa
 * couleur (consigne utilisateur 12/2026). Une seule table, lue par l'écran et
 * par l'export PDF, pour que les deux restent identiques.
 *
 * - `accent` : bande de gauche, trait de séparation et titre du groupe
 * - `tint`   : fond des lignes du groupe
 * - `label`  : fond (plus soutenu) de la colonne « Activité »
 */
export type RowGroupId =
  | "astreintes"
  | "gardes"
  | "visite"
  | "horsSite"
  | "matin"
  | "apm"
  | "entrees"
  | "halfOff"
  | "absences"

export type RowGroup = {
  id: RowGroupId
  title: string
  accent: string
  tint: string
  label: string
}

export const ROW_GROUPS: Record<RowGroupId, RowGroup> = {
  astreintes: { id: "astreintes", title: "ASTREINTES ATL", accent: "#C026D3", tint: "#FCF2FD", label: "#F7E1FA" },
  gardes: { id: "gardes", title: "GARDES", accent: "#DC2626", tint: "#FEF2F2", label: "#FDE0E0" },
  visite: { id: "visite", title: "VISITE", accent: "#0D9488", tint: "#EFFAF8", label: "#D6F2EE" },
  horsSite: { id: "horsSite", title: "HORS SITE", accent: "#475569", tint: "#F4F6F9", label: "#E3E8EF" },
  matin: { id: "matin", title: "VACATIONS MATIN", accent: "#2563EB", tint: "#F0F5FF", label: "#DCE7FD" },
  apm: { id: "apm", title: "VACATIONS APRÈS-MIDI", accent: "#EA580C", tint: "#FFF5EE", label: "#FDE3D2" },
  entrees: { id: "entrees", title: "ENTRÉES PSS · PRÉ-OP", accent: "#16A34A", tint: "#F0FAF3", label: "#D7F1E0" },
  halfOff: { id: "halfOff", title: "½ JOURNÉES OFF", accent: "#6366F1", tint: "#F3F3FE", label: "#E1E2FC" },
  absences: { id: "absences", title: "CONGRÈS · CONGÉS", accent: "#78716C", tint: "#F6F5F4", label: "#E8E5E3" },
}

/**
 * Fonds de la grille à l'écran : la teinte du groupe en mode clair, la surface sombre légèrement
 * teintée en mode sombre. Le PDF garde `tint` / `label`.
 */
export function rowGroupScreenColors(g: RowGroup, dark: boolean): { tint: string; label: string } {
  if (!dark) return { tint: g.tint, label: g.label }
  return {
    tint: `color-mix(in srgb, ${g.accent} 9%, #0f1f3a)`,
    label: `color-mix(in srgb, ${g.accent} 24%, #0f1f3a)`,
  }
}

/** Groupe d'une ligne, ou null (ex. « Notes du jour »). */
export function rowGroupOf(rowKey: string): RowGroup | null {
  if (rowKey.startsWith("Astreintes ATL")) return ROW_GROUPS.astreintes
  if (rowKey.startsWith("Garde ")) return ROW_GROUPS.gardes
  if (rowKey.includes("Visite")) return ROW_GROUPS.visite
  if (rowKey.startsWith("Hors site - ")) return ROW_GROUPS.horsSite
  if (rowKey.startsWith("Matin - ")) return ROW_GROUPS.matin
  if (rowKey.startsWith("Apm - ")) return ROW_GROUPS.apm
  if (rowKey === "Entrées PSS" || rowKey === "Pré-op") return ROW_GROUPS.entrees
  if (rowKey.startsWith("1/2 journée off")) return ROW_GROUPS.halfOff
  if (rowKey === "Congrès" || rowKey === "Congés") return ROW_GROUPS.absences
  return null
}

/**
 * Groupe qui **commence** à cette ligne (première ligne du groupe dans
 * `rowKeys`), pour poser le séparateur et le titre du groupe.
 */
export function groupStartingAt(rowKeys: readonly string[], index: number): RowGroup | null {
  const g = rowGroupOf(rowKeys[index])
  if (!g) return null
  const prev = index > 0 ? rowGroupOf(rowKeys[index - 1]) : null
  return prev?.id === g.id ? null : g
}

/** "#RRGGBB" → [r, g, b] 0-255 (PDF). */
export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "")
  return [0, 2, 4].map((i) => Number.parseInt(h.slice(i, i + 2), 16)) as [number, number, number]
}
