import { DAYS } from "./constants"
import { applyFixedClinicalAssignments } from "./fixed-assignments"
import { applyHabitualHalfDaysOff } from "./half-day-off"
import type { CellData, DoctorVacation, ScheduleData } from "./types"
import { constraints2026, generateAstreinteRotation } from "./guard-scheduler"
import { getNctCalendar, hasNctNextDay } from "./nct-calendar"
import { lfbDoctorForWeekNum } from "@/lib/week-generation-params"

export const getWeekNumber = (d: Date) => {
  // Copy date so don't modify original
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()))
  // Set to nearest Thursday: current date + 4 - current day number
  // Make Sunday's day number 7
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7))
  // Get first day of year
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  // Calculate full weeks to nearest Thursday
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)

  return {
    year: date.getUTCFullYear(),
    week: weekNo,
  }
}

export const getWeekDates = (date: Date) => {
  const curr = new Date(date)
  // Adjust to Monday
  const day = curr.getDay()
  const diff = curr.getDate() - day + (day === 0 ? -6 : 1)

  const monday = new Date(curr.setDate(diff))
  const dates = []

  for (let i = 0; i < 7; i++) {
    const nextDay = new Date(monday)
    nextDay.setDate(monday.getDate() + i)
    dates.push(nextDay.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "2-digit" }))
  }
  return dates
}

const holidaysCache = new Map<number, Record<string, string>>()

/**
 * Jours fériés d'une année (clés `dd/mm/yyyy`). Mis en cache par année : le calcul
 * (Pâques + trois `toLocaleDateString`) est coûteux et appelé pour chaque case de
 * la grille globale à chaque rendu. L'objet retourné est partagé : ne pas le modifier.
 */
export const getFrenchPublicHolidays = (year: number): Record<string, string> => {
  let cached = holidaysCache.get(year)
  if (!cached) {
    cached = computeFrenchPublicHolidays(year)
    holidaysCache.set(year, cached)
  }
  return cached
}

const computeFrenchPublicHolidays = (year: number): Record<string, string> => {
  const holidays: Record<string, string> = {
    [`01/01/${year}`]: "Jour de l'an",
    [`01/05/${year}`]: "Fête du travail",
    [`08/05/${year}`]: "Victoire 1945",
    [`14/07/${year}`]: "Fête Nationale",
    [`15/08/${year}`]: "Assomption",
    [`01/11/${year}`]: "Toussaint",
    [`11/11/${year}`]: "Armistice 1918",
    [`25/12/${year}`]: "Noël",
  }

  // Calculate dynamic holidays (Easter based)
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n0 = h + l - 7 * m + 114
  const n = Math.floor(n0 / 31) - 1
  const p = (n0 % 31) + 1

  const easterDate = new Date(year, n, p)

  // Easter Monday
  const easterMonday = new Date(easterDate)
  easterMonday.setDate(easterDate.getDate() + 1)
  holidays[easterMonday.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })] =
    "Lundi de Pâques"

  // Ascension (39 days after Easter)
  const ascension = new Date(easterDate)
  ascension.setDate(easterDate.getDate() + 39)
  holidays[ascension.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })] = "Ascension"

  // Pentecost Monday (50 days after Easter)
  const pentecost = new Date(easterDate)
  pentecost.setDate(easterDate.getDate() + 50)
  holidays[pentecost.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })] =
    "Lundi de Pentecôte"

  return holidays
}

export const isHoliday = (dateStr: string) => {
  // dateStr is dd/mm/yy, convert to full year for check if needed or handle logic
  // our getWeekSchedule logic might need full dates, but getWeekDates returns dd/mm/yy
  // Let's adjust the holiday keys to match dd/mm/yy
  const [day, month, year] = dateStr.split("/")
  const fullYear = Number.parseInt(year) + 2000 // assumption for 21st century
  const holidays = getFrenchPublicHolidays(fullYear)
  // holidays keys are dd/mm/yyyy
  const key = `${day}/${month}/${fullYear}`
  return holidays[key]
}

/**
 * Lignes supprimées définitivement de la grille (ex. « Hors site - CDL » :
 * plus d'activité CDL depuis décembre 2026). Retirées des plannings à
 * l'enregistrement pour qu'aucune donnée ancienne ne réapparaisse.
 */
export const RETIRED_ROW_KEYS: readonly string[] = ["Hors site - CDL"]

export function stripRetiredRows<T extends Record<string, unknown>>(schedule: T): T {
  if (!schedule || typeof schedule !== "object") return schedule
  if (!RETIRED_ROW_KEYS.some((k) => k in schedule)) return schedule
  const next = { ...schedule }
  for (const k of RETIRED_ROW_KEYS) delete (next as Record<string, unknown>)[k]
  return next
}

export const createEmptyRow = () => {
  return DAYS.reduce(
    (acc, day) => ({
      ...acc,
      [day]: { value: [], type: "empty" as const, status: "validated" as const },
    }),
    {} as { [key: string]: CellData },
  )
}

export const generateWeekSchedule = (
  weekKey: string,
  vacations: DoctorVacation[] = [],
): ScheduleData => {
  let schedule: ScheduleData = {
    // Astreintes ATL
    "Astreintes ATL Matin": createEmptyRow(),
    "Astreintes ATL Midi": createEmptyRow(),
    "Astreintes ATL Nuit": createEmptyRow(),

    // Garde
    "Garde Matin": createEmptyRow(),
    "Garde Midi": createEmptyRow(),
    "Garde Nuit": createEmptyRow(),

    // Hors site (Detailed)
    "Matin - Visite": createEmptyRow(),
    "Hors site - NCT": createEmptyRow(),
    "Hors site - IRM": createEmptyRow(),
    "Hors site - Scinti": createEmptyRow(),
    "Hors site - LFB": createEmptyRow(),
    "Hors site - PSSL": createEmptyRow(),

    // Vacations Matin
    "Matin - Cs PSS": createEmptyRow(),
    "Matin - Cs Tessée": createEmptyRow(),
    "Matin - ETT Tessé": createEmptyRow(),
    "Matin - Stress": createEmptyRow(),
    "Matin - ETT salle 1": createEmptyRow(),
    "Matin - ETT salle 2": createEmptyRow(),
    "Matin - EE1": createEmptyRow(),
    "Matin - EE2": createEmptyRow(),
    "Matin - Rythmo": createEmptyRow(),
    "Matin - Coro": createEmptyRow(),

    // Vacations Après-midi
    "Apm - Cs PSS": createEmptyRow(),
    "Apm - Cs Tessée": createEmptyRow(),
    "Apm - ETT Tessé": createEmptyRow(),
    "Apm - Stress": createEmptyRow(),
    "Apm - ETT salle 1": createEmptyRow(),
    "Apm - ETT salle 2": createEmptyRow(),
    "Apm - RÉEDUCATION": createEmptyRow(),
    "Apm - EE1": createEmptyRow(),
    "Apm - EE2": createEmptyRow(),
    "Apm - Rythmo": createEmptyRow(),
    "Apm - Coro": createEmptyRow(),

    // Autres
    "Entrées PSS": createEmptyRow(),
    "Pré-op": createEmptyRow(),
    "1/2 journée off Matin": createEmptyRow(),
    "1/2 journée off Après-midi": createEmptyRow(),
    Congrès: createEmptyRow(),
    Congés: createEmptyRow(),

    // Notes row
    "Notes du jour": createEmptyRow(),
  }

  const weekNum = Number.parseInt(weekKey.split("-W")[1] || "1", 10)
  const yearNum = Number.parseInt(weekKey.split("-")[0] || "2025", 10)

  // Reconstruct date from ISO week
  const simple = new Date(Date.UTC(yearNum, 0, 1 + (weekNum - 1) * 7))
  const dayOfWeek = simple.getUTCDay()
  const isoWeekStart = simple
  if (dayOfWeek <= 4) simple.setUTCDate(simple.getUTCDate() - simple.getUTCDay() + 1)
  else simple.setUTCDate(simple.getUTCDate() + 8 - simple.getUTCDay())

  // This approximation is good enough for generating dates for the week
  // actually let's use the helper we have if we can pass a date
  // Better: We need to know which DAYS (Lundi..Dimanche) map to which dates to check holidays
  // Let's create a map of DayName -> isHoliday

  // Reuse the logic from getWeekNumber reverse or similar to find the Monday of that week
  // Using the ISO logic from before:
  // We need to find Monday of weekNum, yearNum
  // Simple approach for ISO weeks:
  const jan4 = new Date(Date.UTC(yearNum, 0, 4))
  const dayJan4 = jan4.getUTCDay() || 7
  const monday1 = new Date(jan4.getTime() - (dayJan4 - 1) * 86400000) // Monday of week 1
  const targetMonday = new Date(monday1.getTime() + (weekNum - 1) * 7 * 86400000)

  const weekDatesMap: Record<string, boolean> = {}
  DAYS.forEach((dayName, index) => {
    const d = new Date(targetMonday)
    d.setUTCDate(targetMonday.getUTCDate() + index)
    const dateStr = d.toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit", year: "numeric" })
    const holidays = getFrenchPublicHolidays(yearNum)
    // Also check next year if week spans years
    const holidaysNext = getFrenchPublicHolidays(yearNum + 1)
    weekDatesMap[dayName] = !!holidays[dateStr] || !!holidaysNext[dateStr]
  })

  // Contraintes fixes : IRM(S), FV, DAAS/EE, Rythmo(A), Visite(U/A/B) — hors vacances
  applyFixedClinicalAssignments(schedule, weekKey, vacations)

  if (schedule["Hors site - LFB"]) {
    DAYS.forEach((day) => (schedule["Hors site - LFB"][day].value = []))
    if (schedule["Hors site - LFB"]["JEUDI"]) {
      const lfbUser = lfbDoctorForWeekNum(weekNum)
      schedule["Hors site - LFB"]["JEUDI"].value = [lfbUser]
    }
  }

  // User blocked Mon, Tue, Wed, Fri. Assuming Thursday open.
  if (schedule["Hors site - PSSL"]) {
    // Just ensuring we don't auto-fill it incorrectly. Currently no auto-fill rule exists for PSSL, so it stays empty.
  }

  // Demi-journées libres habituelles (source unique : lib/half-day-off.ts)
  schedule = applyHabitualHalfDaysOff(schedule)

  const allowedRows = [
    "Astreintes ATL Matin",
    "Astreintes ATL Midi",
    "Astreintes ATL Nuit",
    "Garde Matin",
    "Garde Midi",
    "Garde Nuit",
  ]

  Object.keys(schedule).forEach((rowKey) => {
    // If row is NOT in allowed list
    if (!allowedRows.includes(rowKey)) {
      DAYS.forEach((day) => {
        if (weekDatesMap[day]) {
          // It is a holiday, clear the cell
          schedule[rowKey][day].value = []
          // Optionally mark as closed visually if we had a status for it,
          // but 'value: []' effectively closes it for assignment
        }
      })
    }
  })

  // Calendrier NCT (modifiable par l'admin — voir lib/nct-calendar.ts)
  {
    const nctDayByDate: Record<string, string> = {}
    DAYS.forEach((dayName, index) => {
      const d = new Date(targetMonday)
      d.setUTCDate(targetMonday.getUTCDate() + index)
      nctDayByDate[d.toISOString().split("T")[0]] = dayName
    })
    getNctCalendar().forEach((nct) => {
      const dayName = nctDayByDate[nct.date]
      if (dayName && schedule["Hors site - NCT"]?.[dayName]) {
        schedule["Hors site - NCT"][dayName].value = [nct.user]
      }
    })
  }

  if (yearNum === 2026) {
    const dayToDateMap: Record<string, string> = {}
    DAYS.forEach((dayName, index) => {
      const d = new Date(targetMonday)
      d.setUTCDate(targetMonday.getUTCDate() + index)
      dayToDateMap[dayName] = d.toISOString().split("T")[0] // YYYY-MM-DD
    })

    // Apply fixed guards
    constraints2026.fixedGuards2026.forEach((guard) => {
      const dayName = Object.keys(dayToDateMap).find((day) => dayToDateMap[day] === guard.date)
      if (dayName && schedule[guard.type]) {
        const currentValue = schedule[guard.type][dayName]?.value || []
        if (!currentValue.includes(guard.user)) {
          schedule[guard.type][dayName].value = [...currentValue, guard.user]
        }
      }
    })

    // Apply fixed astreintes
    constraints2026.fixedAstreintes2026.forEach((astreinte) => {
      const dayName = Object.keys(dayToDateMap).find((day) => dayToDateMap[day] === astreinte.date)
      const rowKey = astreinte.type // "Astreintes ATL"

      // Apply to all three periods (Matin, Midi, Nuit)
      if (dayName) {
        ;["Matin", "Midi", "Nuit"].forEach((period) => {
          const fullRowKey = `${rowKey} ${period}`
          if (schedule[fullRowKey]) {
            const currentValue = schedule[fullRowKey][dayName]?.value || []
            if (!currentValue.includes(astreinte.user)) {
              schedule[fullRowKey][dayName].value = [...currentValue, astreinte.user]
            }
          }
        })
      }
    })

    // Apply vacations
    Object.entries(constraints2026.vacations2026).forEach(([user, dates]) => {
      dates.forEach((dateStr) => {
        const dayName = Object.keys(dayToDateMap).find((day) => dayToDateMap[day] === dateStr)
        if (dayName && schedule["Congés"]) {
          const currentValue = schedule["Congés"][dayName]?.value || []
          if (!currentValue.includes(user)) {
            schedule["Congés"][dayName].value = [...currentValue, user]
          }
        }
      })
    })
  }

  if (yearNum >= 2025 && (yearNum > 2025 || weekNum >= 49)) {
    const rotations = generateAstreinteRotation(49, 2025, 52, 2026)
    const currentRotation = rotations.find((r) => r.weekNumber === weekNum && r.year === yearNum)

    if (currentRotation) {
      const dayToDateMap: Record<string, string> = {}
      DAYS.forEach((dayName, index) => {
        const d = new Date(targetMonday)
        d.setUTCDate(targetMonday.getUTCDate() + index)
        dayToDateMap[dayName] = d.toISOString().split("T")[0]
      })

      const hasFixedAstreinte = (day: string, user: string) => {
        const dateStr = dayToDateMap[day]
        return constraints2026.fixedAstreintes2026.some((a) => a.date === dateStr && a.user === user)
      }

      // Lun–Ven : uniquement Astreinte ATL **Nuit** (CH ou WOM selon roulement)
      const applyWeekdayNightAstreinte = (dayName: string, user: string | undefined) => {
        if (!user) return
        const dateStr = dayToDateMap[dayName]
        const hasFixed = constraints2026.fixedAstreintes2026.some((a) => a.date === dateStr)
        if (hasFixed) return
        // Jamais d'astreinte de nuit la veille d'un NCT : la nuit reste à proposer à un autre
        if (hasNctNextDay(user, dateStr)) return
        const rowKey = "Astreintes ATL Nuit"
        if (schedule[rowKey]?.[dayName]) {
          const current = schedule[rowKey][dayName].value
          if (!current.includes(user)) {
            schedule[rowKey][dayName].value = [...current, user]
          }
        }
      }

      applyWeekdayNightAstreinte("LUNDI", currentRotation.monday)
      applyWeekdayNightAstreinte("MARDI", currentRotation.tuesday)
      applyWeekdayNightAstreinte("MERCREDI", currentRotation.wednesday)
      applyWeekdayNightAstreinte("JEUDI", currentRotation.thursday)
      applyWeekdayNightAstreinte("VENDREDI", currentRotation.friday)

      // Weekend : Astreinte ATL Matin/Midi/Nuit (CH les semaines impaires)
      const applyWeekendAtl = (dayName: "SAMEDI" | "DIMANCHE", user: string | undefined) => {
        if (!user) return
        const dateStr = dayToDateMap[dayName]
        const hasFixed = constraints2026.fixedAstreintes2026.some((a) => a.date === dateStr)
        if (hasFixed) return
        ;["Matin", "Midi", "Nuit"].forEach((period) => {
          const rowKey = `Astreintes ATL ${period}`
          if (schedule[rowKey]?.[dayName]) {
            const current = schedule[rowKey][dayName].value
            if (!current.includes(user)) {
              schedule[rowKey][dayName].value = [...current, user]
            }
          }
        })
      }

      // Weekend ATL : Sat = saturday1 ; Dim = sundayAstreinte (combo) ou saturday1 (mono)
      // Ven ATL Nuit déjà posé via applyWeekdayNightAstreinte(friday) = saturday1
      if (currentRotation.saturday1) {
        applyWeekendAtl("SAMEDI", currentRotation.saturday1)
        applyWeekendAtl(
          "DIMANCHE",
          currentRotation.sundayAstreinte || currentRotation.saturday1,
        )
      }
    }
  }

  return schedule
}

export const validatePassword = (password: string): { valid: boolean; error: string } => {
  if (password.length < 10) {
    return { valid: false, error: "Le mot de passe doit contenir au moins 10 caractères" }
  }
  if (!/[A-Z]/.test(password)) {
    return { valid: false, error: "Le mot de passe doit contenir au moins une majuscule" }
  }
  if (!/[0-9]/.test(password)) {
    return { valid: false, error: "Le mot de passe doit contenir au moins un chiffre" }
  }
  if (!/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
    return { valid: false, error: "Le mot de passe doit contenir au moins un caractère spécial (!@#$%^&*...)" }
  }
  return { valid: true, error: "" }
}
