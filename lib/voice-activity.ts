import { isSlotClosed } from "@/lib/closed-slots"
import { DAYS } from "@/lib/constants"

/**
 * Activité nommée dans une consigne (« LFB », « Cs PSS », « visite »…) → lignes du planning.
 * Le texte de l'admin fait foi : une activité devinée par l'interprète (« garde de nuit » à la
 * place de « LFB », 24/12/2026) est remplacée par celle qui a été dite, ou refusée.
 */
type Activity = { code: string; pattern: RegExp; rows: string[] }

const bothHalves = (label: string) => [`Matin - ${label}`, `Apm - ${label}`]

// Ordre important : le plus précis d'abord, chaque passage reconnu est retiré du texte.
const ACTIVITIES: Activity[] = [
  { code: "ENTREES PSS", pattern: /\bentrees?\s+(?:de\s+|du\s+|en\s+|a\s+)?pss\b/g, rows: ["Entrées PSS"] },
  { code: "PSSL", pattern: /\bp\.?\s?s\.?\s?s\.?\s?l\b/g, rows: ["Hors site - PSSL"] },
  { code: "LFB", pattern: /\bl\.?\s?f\.?\s?b\b|\belle?\s+eff?e?\s+be?\b|\b(?:la\s+)?ferte(?:[\s-]+bernard)?\b/g, rows: ["Hors site - LFB"] },
  { code: "NCT", pattern: /\bn\.?\s?c\.?\s?t\b/g, rows: ["Hors site - NCT"] },
  { code: "IRM", pattern: /\bi\.?\s?r\.?\s?m\b/g, rows: ["Hors site - IRM"] },
  { code: "SCINTI", pattern: /\bscinti\w*/g, rows: ["Hors site - Scinti"] },
  { code: "VISITE", pattern: /\bvisites?\b/g, rows: ["Matin - Visite"] },
  { code: "PRE_OP", pattern: /\bpre[\s_-]?op\w*/g, rows: ["Pré-op"] },
  { code: "REEDUC", pattern: /\breeduc\w*/g, rows: ["Apm - RÉEDUCATION"] },
  { code: "STRESS", pattern: /\b(?:(?:ett|echo\w*)\s+(?:de\s+)?)?stress\b/g, rows: bothHalves("Stress") },
  { code: "ETT TESSE", pattern: /\b(?:ett|echo\w*)\s+(?:a\s+|de\s+)?tess?ee?\b/g, rows: bothHalves("ETT Tessé") },
  { code: "ETT SALLE 1", pattern: /\b(?:ett|echo\w*)\s*(?:salle\s*)?1\b/g, rows: bothHalves("ETT salle 1") },
  { code: "ETT SALLE 2", pattern: /\b(?:ett|echo\w*)\s*(?:salle\s*)?2\b/g, rows: bothHalves("ETT salle 2") },
  { code: "ETT", pattern: /\bett\b|\becho(?:s|graphies?)?\b/g, rows: [...bothHalves("ETT salle 1"), ...bothHalves("ETT salle 2")] },
  { code: "CS TESSEE", pattern: /\b(?:(?:cs|consult\w*)\s+(?:a\s+|de\s+)?)?tess?ee?\b/g, rows: bothHalves("Cs Tessée") },
  { code: "CS PSS", pattern: /\b(?:(?:cs|consult\w*)\s+(?:a\s+|de\s+|au\s+)?)?pss\b/g, rows: bothHalves("Cs PSS") },
  { code: "EE1", pattern: /\bee\s?1\b|\bepreuves?\s+d.?\s?effort\s*1\b/g, rows: bothHalves("EE1") },
  { code: "EE2", pattern: /\bee\s?2\b|\bepreuves?\s+d.?\s?effort\s*2\b/g, rows: bothHalves("EE2") },
  { code: "EE", pattern: /\bee\b|\b(?:epreuves?\s+d.?\s?)?effort\b/g, rows: [...bothHalves("EE1"), ...bothHalves("EE2")] },
  { code: "RYTHMO", pattern: /\brythmo\w*|\bpace[\s-]?makers?\b|\bstimulation\b/g, rows: bothHalves("Rythmo") },
  { code: "CORO", pattern: /\bcoro\w*/g, rows: bothHalves("Coro") },
  { code: "ASTREINTE", pattern: /\bastreintes?\b|\batl\b/g, rows: ["Astreintes ATL Matin", "Astreintes ATL Midi", "Astreintes ATL Nuit"] },
  { code: "GARDE", pattern: /\bgardes?\b/g, rows: ["Garde Matin", "Garde Midi", "Garde Nuit"] },
]

const BY_CODE = new Map(ACTIVITIES.map((a) => [a.code, a]))
/** « ETT » dit seul couvre la salle 1 ou 2 choisie par l'interprète. */
const FAMILY: Record<string, string> = { "ETT SALLE 1": "ETT", "ETT SALLE 2": "ETT", EE1: "EE", EE2: "EE" }

const fold = (s: string) => (s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

/** Activités citées dans le texte, sans doublon. « nuit » / « soir » seuls = garde. */
export function mentionedActivities(text: string): string[] {
  let rest = fold(text)
  const found: string[] = []
  for (const { code, pattern } of ACTIVITIES) {
    const next = rest.replace(pattern, " | ")
    if (next !== rest) found.push(code)
    rest = next
  }
  if (!found.length && /\bnuits?\b|\bsoir\b/.test(rest)) found.push("GARDE")
  return found
}

/** « Cs Tessée », « ett salle 1 », « PRE_OP »… → code ; null si inconnue. */
export function activityCode(raw: string | null | undefined): string | null {
  return mentionedActivities(String(raw || ""))[0] ?? null
}

export function mentionsPeriod(text: string): boolean {
  return /\bmatin\w*|\bmidi\b|\bnuits?\b|\bsoir\b|\bapm\b/.test(fold(text))
}

const slotOfRow = (row: string): string | null =>
  /^Matin|Matin$/.test(row) ? "matin" : /^Apm|Midi$/.test(row) ? "am" : /Nuit$/.test(row) ? "nuit" : null

/** Lignes d'une activité ; avec un créneau, seulement celles de ce créneau (hors site : journée entière). */
export function activityRows(raw: string | null | undefined, slot?: string | null): string[] {
  const rows = BY_CODE.get(activityCode(raw) ?? "")?.rows ?? []
  if (!slot || rows.length <= 1) return rows
  const wanted = slot === "weekend" ? "matin" : slot
  return rows.filter((r) => slotOfRow(r) === wanted)
}

type Reconcilable = {
  command_type?: string
  activity?: string | null
  confidence?: string
  /** Faux quand la consigne ne dit ni matin, ni après-midi, ni nuit : le créneau reçu est supposé. */
  slot_stated?: boolean
  slot?: string | null
  date?: string
}

/** « EE » dit sans numéro : EE1 n'ouvre le matin que le jeudi, les autres matins c'est EE2. */
const eeRoomClosed = (cmd: Reconcilable) =>
  cmd.slot === "matin" && Boolean(cmd.date) && isSlotClosed("Matin - EE1", DAYS[(new Date(`${cmd.date}T12:00:00Z`).getUTCDay() + 6) % 7])

const NOT_A_ROW = /^(vacances|conges?|congres|absence)$/

/** Confronte l'activité renvoyée par l'interprète à celle réellement dite. */
export function reconcileActivities<T extends Reconcilable>(text: string, commands: T[]): T[] {
  const mentioned = mentionedActivities(text)
  const slot_stated = mentionsPeriod(text)
  const covers = (said: string, code: string | null) => code !== null && (said === code || FAMILY[code] === said)
  const codes = commands.map((c) => activityCode(c.activity))
  const unclaimed = mentioned.filter((m) => !codes.some((code) => covers(m, code)))
  return commands.map((cmd, i) => {
    const type = cmd.command_type || "assignment"
    if (type !== "assignment" && type !== "removal") return cmd
    if (type === "assignment" && NOT_A_ROW.test(fold(cmd.activity || ""))) return { ...cmd, slot_stated }
    const said = mentioned.find((m) => covers(m, codes[i]))
    // « retire S de l'ETT » : la salle n'est pas dite, on cherche dans les deux
    if (said === "EE" && type === "assignment" && codes[i] === "EE1" && eeRoomClosed(cmd)) return { ...cmd, slot_stated, activity: "EE2" }
    if (said) return { ...cmd, slot_stated, ...(type === "removal" ? { activity: said } : {}) }
    const candidates = unclaimed.length ? unclaimed : mentioned
    if (candidates.length === 1) return { ...cmd, slot_stated, activity: candidates[0] }
    // Rien de reconnu dans le texte : une activité supposée n'est jamais exécutée
    if (type === "removal" || cmd.confidence !== "high") return { ...cmd, slot_stated, activity: null }
    return { ...cmd, slot_stated }
  })
}
