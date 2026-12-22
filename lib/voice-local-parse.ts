/**
 * Parseur vocal intelligent & local pour les consignes médicales FR.
 * Permet une exécution instantanée (< 50ms) et 100% fiable.
 */
export type LocalVoiceCommand = {
  date: string
  slot: string
  activity: string
  doctor_out?: string | null
  doctor_in: string
  confidence: "high" | "low"
  /** Absences (congé / congrès) : dernier jour inclus de la période (= date si un seul jour). */
  end_date?: string
}

const MONTHS: Record<string, number> = {
  janvier: 1, fevrier: 2, février: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7,
  aout: 8, août: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, décembre: 12,
}

/** Année la plus proche de la date de référence pour un jour/mois sans année (« 28/12 » vu le 22/12 → cette année ; vu le 03/01 → l'année passée). */
function nearestYearIso(day: number, month: number, referenceIso: string): string | null {
  if (!(day >= 1 && day <= 31 && month >= 1 && month <= 12)) return null
  const ref = new Date(`${referenceIso}T12:00:00`)
  let best: Date | null = null
  for (const y of [ref.getFullYear() - 1, ref.getFullYear(), ref.getFullYear() + 1]) {
    const d = new Date(y, month - 1, day, 12)
    if (d.getMonth() !== month - 1) continue
    if (!best || Math.abs(d.getTime() - ref.getTime()) < Math.abs(best.getTime() - ref.getTime())) best = d
  }
  return best ? toIsoLocal(best) : null
}

/** Date explicite : « 28/12 », « 28/12/2026 », « 28-12 », « 28 décembre (2026) ». */
function parseExplicitDate(t: string, referenceIso: string): string | null {
  const num = t.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/)
  if (num) {
    const day = Number(num[1])
    const month = Number(num[2])
    if (num[3]) {
      const y = num[3].length === 2 ? 2000 + Number(num[3]) : Number(num[3])
      const d = new Date(y, month - 1, day, 12)
      if (d.getMonth() === month - 1 && d.getDate() === day) return toIsoLocal(d)
    } else {
      const iso = nearestYearIso(day, month, referenceIso)
      if (iso) return iso
    }
  }
  const txt = t.match(/\b(\d{1,2})(?:er)?\s+(janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)(?:\s+(\d{4}))?\b/)
  if (txt) {
    const day = Number(txt[1])
    const month = MONTHS[txt[2]] ?? MONTHS[txt[2].normalize("NFD").replace(/[\u0300-\u036f]/g, "")]
    if (!month) return null
    if (txt[3]) {
      const d = new Date(Number(txt[3]), month - 1, day, 12)
      if (d.getMonth() === month - 1) return toIsoLocal(d)
    } else return nearestYearIso(day, month, referenceIso)
  }
  return null
}

function mondayOfIsoWeek(year: number, week: number): Date {
  const jan4 = new Date(year, 0, 4, 12)
  const monday = new Date(jan4)
  monday.setDate(jan4.getDate() - ((jan4.getDay() + 6) % 7) + (week - 1) * 7)
  return monday
}

function isoWeeksInYear(year: number): number {
  // 28 décembre est toujours dans la dernière semaine ISO de l'année
  const d = new Date(year, 11, 28, 12)
  d.setDate(d.getDate() + 3 - ((d.getDay() + 6) % 7))
  const week1 = new Date(d.getFullYear(), 0, 4, 12)
  return 1 + Math.round(((d.getTime() - week1.getTime()) / 86400000 - 3 + ((week1.getDay() + 6) % 7)) / 7)
}

/**
 * Période d'absence dictée : « semaine 53 » → lundi..dimanche de cette semaine ISO
 * (année la plus proche de la semaine affichée), sinon « du 28/12 au 03/01 ».
 */
export function resolveAbsenceRange(
  text: string,
  referenceIso: string,
  weekStartIso?: string,
): { start: string; end: string } | null {
  const t = (text || "").toLowerCase()
  const anchorIso = weekStartIso || referenceIso
  const wk = t.match(/\bsemaine\s*(?:n[°o]?\s*)?(\d{1,2})\b/)
  if (wk) {
    const week = Number(wk[1])
    const anchor = new Date(`${anchorIso}T12:00:00`)
    let best: Date | null = null
    for (const y of [anchor.getFullYear() - 1, anchor.getFullYear(), anchor.getFullYear() + 1]) {
      if (week < 1 || week > isoWeeksInYear(y)) continue
      const m = mondayOfIsoWeek(y, week)
      if (!best || Math.abs(m.getTime() - anchor.getTime()) < Math.abs(best.getTime() - anchor.getTime())) best = m
    }
    if (best) {
      const end = new Date(best)
      end.setDate(best.getDate() + 6)
      return { start: toIsoLocal(best), end: toIsoLocal(end) }
    }
  }
  const range = t.match(/\bdu\s+(.+?)\s+au\s+(.+)$/)
  if (range) {
    const start = parseExplicitDate(range[1], referenceIso)
    const end = parseExplicitDate(range[2], start || referenceIso)
    if (start && end && end >= start) return { start, end }
  }
  return null
}

const DAY_OFFSETS: Record<string, number> = {
  dimanche: 0,
  lundi: 1,
  mardi: 2,
  mercredi: 3,
  jeudi: 4,
  vendredi: 5,
  samedi: 6,
}

const DOCTOR_SPEECH_ALIASES: Record<string, string> = {
  "double v": "W",
  "double ve": "W",
  "double-v": "W",
  "double-ve": "W",
  "zed": "Z",
  "zède": "Z",
  "hache": "H",
  "aime": "M",
  "esse": "S",
  "aisse": "S",
  "das": "DAAS",
  "dass": "DAAS",
  "daas": "DAAS",
  "ef v": "FV",
  "effe v": "FV",
  "val": "Val",
  "vale": "Val",
  "ch": "CH",
}

function toIsoLocal(d: Date): string {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, "0")
  const day = String(d.getDate()).padStart(2, "0")
  return `${y}-${m}-${day}`
}

/**
 * @param weekStartIso lundi de la semaine **affichée** : un jour nommé (« mardi ») désigne ce jour
 * de la semaine affichée (« mardi prochain » = semaine suivante). Sans elle, repli sur l'ancien
 * calcul (prochain jour de ce nom à partir d'aujourd'hui).
 */
function resolveRelativeDate(text: string, referenceIso: string, weekStartIso?: string): string | null {
  const ref = new Date(`${referenceIso}T12:00:00`)
  if (Number.isNaN(ref.getTime())) return null
  const t = text.toLowerCase()

  if (/\baprès[- ]?demain\b/.test(t)) {
    ref.setDate(ref.getDate() + 2)
    return toIsoLocal(ref)
  }
  if (/\bdemain\b/.test(t)) {
    ref.setDate(ref.getDate() + 1)
    return toIsoLocal(ref)
  }
  if (/\baujourd'?hui\b/.test(t)) return toIsoLocal(ref)

  const isoMatch = t.match(/\b(20\d{2}-\d{2}-\d{2})\b/)
  if (isoMatch) return isoMatch[1]

  // Date explicite (« lundi 28/12 ») : prioritaire sur le nom du jour
  const explicit = parseExplicitDate(t, referenceIso)
  if (explicit) return explicit

  for (const [name, targetDow] of Object.entries(DAY_OFFSETS)) {
    if (!t.includes(name)) continue
    const weekStart = weekStartIso ? new Date(`${weekStartIso}T12:00:00`) : null
    if (weekStart && !Number.isNaN(weekStart.getTime())) {
      const out = new Date(weekStart)
      out.setDate(weekStart.getDate() + ((targetDow + 6) % 7) + (/\bprochain/.test(t) ? 7 : 0))
      return toIsoLocal(out)
    }
    const cur = ref.getDay()
    let delta = (targetDow - cur + 7) % 7
    if (delta === 0 && !/\bce\b/.test(t)) delta = 7
    if (/\bprochain/.test(t) && delta === 0) delta = 7
    const out = new Date(ref)
    out.setDate(ref.getDate() + delta)
    return toIsoLocal(out)
  }
  return null
}

/**
 * Date d'une consigne : jour nommé → ce jour de la semaine affichée (« prochain » = +7) ;
 * « demain » / « aujourd'hui » / date ISO inchangés. Sert aussi à recaler la date renvoyée
 * par le serveur (qui compte à partir d'aujourd'hui).
 */
export function resolveCommandDate(text: string, referenceIso: string, weekStartIso?: string): string | null {
  return resolveRelativeDate(text, referenceIso, weekStartIso)
}

function matchKnownDoctor(token: string, known: string[]): string | null {
  const raw = token.trim()
  if (!raw) return null
  const exact = known.find((k) => k.toLowerCase() === raw.toLowerCase())
  if (exact) return exact

  const alias = DOCTOR_SPEECH_ALIASES[raw.toLowerCase()]
  if (alias && known.includes(alias)) return alias

  return null
}

function findDoctorsInText(text: string, known: string[]): string[] {
  let cleaned = text.toLowerCase()
  
  // Remplacer les alias phonétiques courants
  // Mots entiers uniquement (sinon « ch » de « prochain » devenait CH, « val » de « intervalle »…)
  for (const [alias, code] of Object.entries(DOCTOR_SPEECH_ALIASES)) {
    const re = new RegExp(`(^|[^a-zà-ÿ0-9])${alias.replace(/[-]/g, "\\-")}(?=$|[^a-zà-ÿ0-9])`, "g")
    cleaned = cleaned.replace(re, `$1 ${code} `)
  }

  // Nettoyer les termes parasites "dr", "docteur", "médecin"
  cleaned = cleaned.replace(/\b(docteur|dr\.?|médecin)\b/gi, " ")

  const sorted = [...known].sort((a, b) => b.length - a.length)
  const found: string[] = []

  for (const code of sorted) {
    const re = new RegExp(`(?:^|[^A-Za-z0-9])${code}(?:[^A-Za-z0-9]|$)`, "i")
    if (re.test(cleaned) && !found.includes(code)) {
      found.push(code)
    }
  }
  return found
}

function inferActivitySlot(
  text: string,
  dateIso?: string,
): { activity: string; slot: string } {
  const t = text.toLowerCase()
  let activity = "GARDE"
  let slot = "matin"

  // Déterminer la période temporelle / slot
  if (/\bnuit\b|\bsoir\b/.test(t)) {
    slot = "nuit"
  } else if (/\bapr[eè]s[- ]?midi\b|\bapf\b|\bapm\b|\bmidi\b/.test(t)) {
    slot = "am"
  } else if (/\bmatin\b|\bmatin[eé]e\b/.test(t)) {
    slot = "matin"
  }

  // Déterminer l'activité
  if (/\bnct\b/.test(t)) {
    activity = "NCT"
    slot = "nuit"
  } else if (/cong[eéè]s|vacances?|\babsente?s?\b|\boff\b/.test(t)) {
    activity = "VACANCES"
    slot = "matin"
  } else if (/congr[eéè]s/.test(t)) {
    activity = "CONGRES"
    slot = "matin"
  } else if (/\bett\b|\bechographie\b|\bécho\b/.test(t)) {
    activity = "ETT salle 1"
  } else if (/\bstress\b/.test(t)) {
    activity = "Stress"
  } else if (/\bee1?\b|\beffort\b|\b[eé]preuve d'effort\b/.test(t)) {
    activity = "EE1"
  } else if (/\bcs pss\b|\bconsultation pss\b|\bpss\b/.test(t)) {
    activity = "Cs PSS"
  } else if (/\bcs tess[eé]e\b|\btess[eé]e\b/.test(t)) {
    activity = "Cs Tessée"
  } else if (/\br[eé]educ\b|\br[eé]education\b/.test(t)) {
    activity = "RÉEDUCATION"
    slot = "am"
  } else if (/\birm\b/.test(t)) {
    activity = "IRM"
  } else if (/\bscinti\b/.test(t)) {
    activity = "SCINTI"
  } else if (/\blfb\b/.test(t)) {
    activity = "LFB"
  } else if (/\bpssl\b/.test(t)) {
    activity = "PSSL"
  } else if (/\bentr[eé]es pss\b/.test(t)) {
    activity = "ENTREES PSS"
  } else if (/\brythmo\b|\bpace[- ]?maker\b|\bstimulation\b/.test(t)) {
    activity = "RYTHMO"
  } else if (/\bcoro\b|\bcoroscanner\b|\bcoronaro\b/.test(t)) {
    activity = "CORO"
  } else if (/\bastreinte\b|\batl\b/.test(t)) {
    activity = "ASTREINTE"
  } else if (/\bgarde\b/.test(t)) {
    activity = "GARDE"
  }

  // Week-end : ASTREINTE / GARDE sans période explicite
  const dow = dateIso ? new Date(`${dateIso}T12:00:00`).getDay() : -1
  const isWeekendDay = dow === 0 || dow === 6
  const mentionsWeekend = /\bweek[- ]?end\b|\bsamedi\b|\bdimanche\b/.test(t)
  const hasExplicitPeriod = /\bmatin\b|\bmidi\b|\bnuit\b|\bsoir\b|\bapr[eè]s/.test(t)
  if (
    (isWeekendDay || mentionsWeekend) &&
    (activity === "ASTREINTE" || activity === "GARDE") &&
    !hasExplicitPeriod
  ) {
    slot = "weekend"
  }

  return { activity, slot }
}

/**
 * Parse heuristique d’une consigne FR → ParsedCommand.
 * Analyse les motifs d'affectation ou de remplacement.
 */
export function parseVoiceCommandLocally(
  text: string,
  referenceDate: string,
  knownDoctors: string[],
  weekStartIso?: string,
): LocalVoiceCommand | null {
  const trimmed = (text || "").trim()
  if (!trimmed || !knownDoctors?.length) return null

  const absenceRange = /cong[eéè]s|vacances?|\babsente?s?\b|\boff\b|congr[eéè]s/i.test(trimmed)
    ? resolveAbsenceRange(trimmed, referenceDate, weekStartIso)
    : null
  const date = absenceRange?.start ?? resolveRelativeDate(trimmed, referenceDate, weekStartIso)
  if (!date) return null

  const doctors = findDoctorsInText(trimmed, knownDoctors)
  if (!doctors.length) return null

  const { activity, slot } = inferActivitySlot(trimmed, date)

  // Pattern : "X remplace Y" / "Mettre X à la place de Y" / "remplacer Y par X"
  const remplacePar = trimmed.match(
    /\bremplacer?\s+([A-Za-z0-9]+)\s+par\s+([A-Za-z0-9]+)\b/i,
  )
  if (remplacePar) {
    const dout = matchKnownDoctor(remplacePar[1], knownDoctors)
    const din = matchKnownDoctor(remplacePar[2], knownDoctors)
    if (din) {
      return {
        date,
        slot,
        activity,
        doctor_in: din,
        doctor_out: dout,
        confidence: "high",
      }
    }
  }

  // « X à la place de Y » : X entre, Y sort
  const aLaPlace = trimmed.match(/\b([A-Za-z0-9]+)\s+(?:à|a)\s+la\s+place\s+(?:de|du|d')\s*([A-Za-z0-9]+)\b/i)
  if (aLaPlace) {
    const din = matchKnownDoctor(aLaPlace[1], knownDoctors)
    const dout = matchKnownDoctor(aLaPlace[2], knownDoctors)
    if (din) {
      return { date, slot, activity, doctor_in: din, doctor_out: dout, confidence: "high" }
    }
  }

  const remplace = trimmed.match(
    /\b([A-Za-z0-9]+)\s+remplace\s+([A-Za-z0-9]+)\b/i,
  )
  if (remplace) {
    const din = matchKnownDoctor(remplace[1], knownDoctors)
    const dout = matchKnownDoctor(remplace[2], knownDoctors)
    if (din) {
      return {
        date,
        slot,
        activity,
        doctor_in: din,
        doctor_out: dout,
        confidence: "high",
      }
    }
  }

  // Absence (Congé, Congrès, Vacances)
  if (activity === "VACANCES" || activity === "CONGRES") {
    return {
      date,
      end_date: absenceRange?.end ?? date,
      slot,
      activity,
      doctor_in: doctors[0],
      doctor_out: null,
      confidence: "high",
    }
  }

  // Affectation simple : premier ou dernier médecin identifié
  let doctorIn = doctors[0]
  if (/\bpour\b|\bà\b/i.test(trimmed) && doctors.length > 1) {
    doctorIn = doctors[doctors.length - 1]
  }

  return {
    date,
    slot,
    activity,
    doctor_in: doctorIn,
    doctor_out: null,
    confidence: "high",
  }
}

/** True si l’erreur upstream ressemble au bug doctor_in=null Pydantic. */
export function isDoctorInValidationError(message: string): boolean {
  const m = (message || "").toLowerCase()
  return (
    m.includes("doctor_in") &&
    (m.includes("string_type") ||
      m.includes("valid string") ||
      m.includes("nonetype") ||
      m.includes("input_value=none") ||
      m.includes("manquant"))
  )
}

/** True si Render refuse une combinaison slot/activité. */
export function isUnrecognizedSlotActivityError(message: string): boolean {
  const m = (message || "").toLowerCase()
  return (
    (m.includes("combinaison") && (m.includes("non reconnue") || m.includes("non reconnu") || m.includes("inconnue"))) ||
    (m.includes("weekend") && m.includes("astreinte") && (m.includes("422") || m.includes("non reconnue") || m.includes("créneau")))
  )
}

/** True si le repli local est pertinent. */
export function shouldUseLocalVoiceFallback(message: string): boolean {
  return true // Toujours autoriser le repli si disponible
}
