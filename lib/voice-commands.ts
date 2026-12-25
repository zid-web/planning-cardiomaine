/**
 * Applique au planning les consignes interprétées par le serveur : affectation, retrait,
 * absence ponctuelle, salle de coro indisponible. Fonction pure : elle dit ce qui a réellement
 * changé, l'écran n'annonce rien d'autre.
 */
import type { DoctorVacation, FullSchedule, ScheduleData } from "@/lib/types"
import { generateWeekSchedule } from "@/lib/schedule-utils"
import { applyParsedCommandToSchedule, dayNameFromIsoDate, resolveRowKey } from "@/lib/guard-api-mapping"
import { applyStructuralConstraints } from "@/lib/apply-structural-constraints"
import { finalizeImportedCells } from "@/lib/voice-import-apply"
import { weekKeyFromIsoDate } from "@/lib/nct-command"
import { activityRows } from "@/lib/voice-activity"

export type ServerVoiceCommand = {
  command_type?: string
  date: string
  end_date?: string | null
  slot?: string | null
  slots?: string[] | null
  activity?: string | null
  doctor_in?: string | null
  doctor_out?: string | null
  confidence?: string
  /** Voir `reconcileActivities` : faux = créneau supposé par l'interprète. */
  slot_stated?: boolean
}

export type VoiceCommandsOutcome = {
  weeks: Record<string, ScheduleData>
  /** Congés / congrès à enregistrer (ils retirent eux-mêmes le médecin de ses cases). */
  absences: Array<{ doctor: string; start: string; end: string; congres: boolean }>
  applied: string[]
  warnings: string[]
}

const ABSENCE_ACTIVITIES = new Set(["VACANCES", "CONGE", "CONGES", "CONGRES"])
const MAX_DAYS = 366

function isoDays(start: string, end: string): string[] {
  const out: string[] = []
  for (let t = Date.parse(`${start}T12:00:00Z`); t <= Date.parse(`${end}T12:00:00Z`) && out.length < MAX_DAYS; t += 86_400_000) {
    out.push(new Date(t).toISOString().slice(0, 10))
  }
  return out
}

function rowsOfSlot(schedule: ScheduleData, slot: string): string[] {
  const [prefix, label] =
    slot === "nuit" ? ["", "Nuit"] : slot === "am" ? ["Apm - ", "Midi"] : ["Matin - ", "Matin"]
  return Object.keys(schedule).filter(
    (row) => (prefix && row.startsWith(prefix)) || row === `Astreintes ATL ${label}` || row === `Garde ${label}`,
  )
}

function withoutDoctor(schedule: ScheduleData, row: string, day: string, doctor?: string | null): ScheduleData {
  const cell = schedule[row]?.[day]
  if (!cell?.value?.length) return schedule
  const value = doctor ? cell.value.filter((d) => d !== doctor) : []
  if (value.length === cell.value.length) return schedule
  return { ...schedule, [row]: { ...schedule[row], [day]: { ...cell, value, type: value.length ? "doctor" : "empty" } } }
}

const NOT_AN_ASSIGNMENT = new Set(["Congés", "Congrès", "Notes du jour", "1/2 journée off Matin", "1/2 journée off Après-midi"])

/** Lignes où le médecin est réellement affecté ce jour-là. */
function rowsWithDoctor(schedule: ScheduleData, day: string, doctor: string): string[] {
  return Object.keys(schedule).filter((row) => !NOT_AN_ASSIGNMENT.has(row) && schedule[row]?.[day]?.value?.includes(doctor))
}

/** Cases visées par un retrait : celles de l'activité dite, ou l'unique case du médecin si aucune n'est dite. */
function removalRows(schedule: ScheduleData, cmd: ServerVoiceCommand, day: string): string[] {
  const doctor = cmd.doctor_out
  const slot = String(cmd.slot || "")
  if (!cmd.activity) {
    const where = doctor ? rowsWithDoctor(schedule, day, doctor) : []
    return where.length === 1 ? where : []
  }
  const bySlot = activityRows(cmd.activity, slot)
  const all = activityRows(cmd.activity)
  // Créneau supposé : on prend les cases où le médecin se trouve vraiment
  const rows = cmd.slot_stated === false && (doctor || all.length === 1) ? all : bySlot
  if (doctor) return rows.filter((row) => schedule[row]?.[day]?.value?.includes(doctor))
  return rows
}

export function applyServerVoiceCommands(
  full: FullSchedule,
  commands: ServerVoiceCommand[],
  vacations: DoctorVacation[] = [],
): VoiceCommandsOutcome {
  const out: VoiceCommandsOutcome = { weeks: {}, absences: [], applied: [], warnings: [] }
  // Semaine jamais ouverte : mêmes créneaux fixes que si l'admin l'avait affichée
  const weekOf = (wk: string): ScheduleData =>
    out.weeks[wk] ??
    full[wk] ??
    applyStructuralConstraints(generateWeekSchedule(wk, vacations), wk, vacations, { vacationsReady: true, isFreshWeek: true })

  for (const cmd of commands) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cmd.date || "")) {
      out.warnings.push("Consigne sans date valide : ignorée.")
      continue
    }
    const type = cmd.command_type || "assignment"
    const activity = String(cmd.activity || "").toUpperCase()
    const end = cmd.end_date && cmd.end_date >= cmd.date ? cmd.end_date : cmd.date
    const day = dayNameFromIsoDate(cmd.date).toUpperCase()
    const wk = weekKeyFromIsoDate(cmd.date)

    if (type === "room_maintenance") {
      const slots = (cmd.slots?.length ? cmd.slots : ["matin", "am"]).filter((s) => s === "matin" || s === "am")
      let closed = 0
      const filled: string[] = []
      for (const iso of isoDays(cmd.date, end)) {
        const d = dayNameFromIsoDate(iso).toUpperCase()
        if (d === "SAMEDI" || d === "DIMANCHE") continue
        const week = weekKeyFromIsoDate(iso)
        for (const slot of slots) {
          const row = slot === "matin" ? "Matin - Coro" : "Apm - Coro"
          const schedule = weekOf(week)
          const cell = schedule[row]?.[d]
          if (cell?.closed) continue
          // Une case remplie n'est jamais fermée (consigne) : l'admin retire d'abord le médecin.
          if (cell?.value?.length) {
            filled.push(`${row} ${d.toLowerCase()} ${iso.slice(8)}/${iso.slice(5, 7)} (${cell.value.join(", ")})`)
            continue
          }
          out.weeks[week] = {
            ...schedule,
            [row]: {
              ...schedule[row],
              [d]: { ...cell, value: [], type: "empty", status: "validated", closed: true, manuallyCleared: true, manualAssignment: false },
            },
          }
          closed += 1
        }
      }
      if (closed) out.applied.push(`Salle de coro : ${closed} case${closed > 1 ? "s" : ""} fermée${closed > 1 ? "s" : ""}`)
      if (filled.length) {
        out.warnings.push(
          `Coro non fermée car déjà remplie : ${filled.slice(0, 4).join(", ")}${filled.length > 4 ? ` … +${filled.length - 4}` : ""}`,
        )
      }
      continue
    }

    if (type === "partial_absence") {
      const doctor = cmd.doctor_in
      if (!doctor) {
        out.warnings.push("Absence ponctuelle sans médecin reconnu : ignorée.")
        continue
      }
      const before = weekOf(wk)
      let after = before
      const slots = cmd.slots?.length ? cmd.slots : [cmd.slot || "matin"]
      for (const slot of slots) for (const row of rowsOfSlot(before, slot)) after = withoutDoctor(after, row, day, doctor)
      const label = `${doctor} absent ${day.toLowerCase()} (${slots.map((s) => (s === "am" ? "après-midi" : s)).join(", ")})`
      const { schedule, changedCells } = finalizeImportedCells(before, after, wk, vacations)
      if (changedCells) {
        out.weeks[wk] = schedule
        out.applied.push(`${label} : retiré de ${changedCells} case${changedCells > 1 ? "s" : ""}`)
      } else {
        out.warnings.push(`${label} : aucune case à retirer.`)
      }
      out.warnings.push(`${label} : l'appli ne mémorise pas une absence d'une demi-journée, vérifiez après « Générer ».`)
      continue
    }

    const row = resolveRowKey(String(cmd.slot || ""), activity, day)

    if (type === "removal") {
      const before = weekOf(wk)
      const rows = removalRows(before, cmd, day)
      let after = before
      for (const r of rows) after = withoutDoctor(after, r, day, cmd.doctor_out)
      if (after === before) {
        const where = cmd.doctor_out ? rowsWithDoctor(before, day, cmd.doctor_out) : []
        out.warnings.push(
          `Retrait de ${cmd.doctor_out || "la case"} ${day.toLowerCase()} ${cmd.date} : ` +
            (cmd.activity ? `rien à retirer sur ${activityRows(cmd.activity)[0] ? cmd.activity : "cette activité"}.` : "activité non précisée, rien n'a été retiré.") +
            (where.length ? ` ${cmd.doctor_out} est ce jour-là sur : ${where.join(", ")}.` : ""),
        )
        continue
      }
      out.weeks[wk] = finalizeImportedCells(before, after, wk, vacations).schedule
      out.applied.push(`${cmd.doctor_out || "Case vidée"} : retrait de ${rows.join(", ")} (${day.toLowerCase()})`)
      continue
    }

    if (!cmd.doctor_in) {
      out.warnings.push("Consigne sans médecin reconnu : ignorée.")
      continue
    }
    if (ABSENCE_ACTIVITIES.has(activity)) {
      out.absences.push({ doctor: cmd.doctor_in, start: cmd.date, end, congres: activity === "CONGRES" })
      continue
    }
    if (!activity) {
      out.warnings.push(`${cmd.doctor_in} ${day.toLowerCase()} ${cmd.date} : activité non précisée (garde, LFB, Cs PSS…), rien n'a changé.`)
      continue
    }
    const before = weekOf(wk)
    const after = applyParsedCommandToSchedule(before, {
      ...cmd,
      doctor_in: cmd.doctor_in,
      activity,
      slot: activity === "NCT" ? "nuit" : String(cmd.slot || ""),
    })
    const finalized = finalizeImportedCells(before, after, wk, vacations)
    if (!finalized.changedCells && finalized.warnings.length) {
      out.warnings.push(...finalized.warnings)
      continue
    }
    if (!finalized.changedCells) {
      out.warnings.push(`${cmd.doctor_in} ${day.toLowerCase()} ${cmd.date} (${activity}) : ${row ? "déjà en place" : "case introuvable"}, rien n'a changé.`)
      continue
    }
    out.weeks[wk] = finalized.schedule
    out.warnings.push(...finalized.warnings)
    out.applied.push(`${cmd.doctor_in} → ${row ?? activity} (${day.toLowerCase()})`)
  }
  return out
}

const EXPLICIT_DATE =
  /\d{1,2}\s*[/.-]\s*\d{1,2}|\b\d{1,2}(?:er)?\s+(?:janv|f[eé]v|mars|avr|mai|juin|juil|ao[uû]t|sept|oct|nov|d[eé]c)|\bdemain\b|aujourd|\bsemaine\b|\bs\s?\d{1,2}\b|\bprochain/i

/**
 * Le serveur compte à partir d'aujourd'hui ; « mardi » désigne le mardi de la semaine AFFICHÉE.
 * Sans date explicite dans le texte, chaque consigne est ramenée au même jour de cette semaine.
 */
export function alignToDisplayedWeek<T extends ServerVoiceCommand>(text: string, commands: T[], weekStart: string): T[] {
  if (EXPLICIT_DATE.test(text)) return commands
  const monday = Date.parse(`${weekStart}T12:00:00Z`)
  if (Number.isNaN(monday)) return commands
  return commands.map((cmd) => {
    const t = Date.parse(`${cmd.date}T12:00:00Z`)
    if (Number.isNaN(t) || (cmd.end_date && cmd.end_date !== cmd.date)) return cmd
    const offset = (new Date(t).getUTCDay() + 6) % 7
    const date = new Date(monday + offset * 86_400_000).toISOString().slice(0, 10)
    return { ...cmd, date, end_date: cmd.end_date ? date : cmd.end_date }
  })
}

/**
 * Consignes que l'interprétation locale (une seule affectation simple) comprendrait de travers :
 * un retrait y devenait un ajout, une absence d'une matinée un congé, une double consigne une seule.
 */
export function needsServerInterpretation(text: string): boolean {
  const t = (text || "").toLowerCase()
  if (/[;\n]|\bpuis\b|\bensuite\b|\bet\s+(?:mets?|mettre|mettez|place|ajoute|retire|enl[eè]ve|que|remplace)/.test(t)) return true
  // Congé sur une période (« FV absent la semaine 53, donc plus de garde lundi 28/12 ») : bien compris ici
  const isRange = /\bdu\b.+\bau\b/.test(t)
  if (/cong[eé]|vacances?|absent/.test(t) && (isRange || /\bsemaine\s*\d/.test(t))) return false
  if (/\b(?:retir|supprim|annul|enl[eè]v|lib[eéè]r)[a-zé]*|\bvide[rz]?\b/.test(t)) return true
  if (/\bne\s+(?:fait|fera|peut|doit|sera)\s+(?:plus|pas)|n['’]est\s+(?:plus|pas)|\bsans\b/.test(t)) return true
  if (/maintenance|indisponible/.test(t)) return true
  if (/\babsente?\b|\bindispo\b/.test(t) && /\bmatin|apr[eè]s[- ]?midi|\bsoir\b|\bnuit\b|seulement/.test(t)) return true
  const days = new Set(t.match(/\b(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)\b/g) ?? [])
  return days.size > 1 && !isRange
}
