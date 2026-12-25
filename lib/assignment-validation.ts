import { isListedDoctor } from '@/lib/doctor-code'
import { canAssignDoctorToSlot } from '@/lib/slot-blocking'
import { DoctorVacation, ScheduleData } from '@/lib/types'
import { parseISO, isAfter, isBefore } from 'date-fns'

/**
 * Vérifie si un médecin est indisponible (en vacances) à une date donnée
 */
export function isDoctorUnavailable(
  doctorId: string,
  dateStr: string,
  vacations: DoctorVacation[]
): boolean {
  // CH = structure externe (pas de congés individuels). FV peut être en vacances.
  if (doctorId === 'CH') return false
  // Remplaçant (texte libre) : hors contrôle vacances
  if (!isListedDoctor(doctorId)) return false

  const doctorVacations = vacations.filter((v) => v.doctor_id === doctorId)
  if (doctorVacations.length === 0) return false

  const targetDate = parseISO(dateStr)

  return doctorVacations.some((vacation) => {
    const startDate = parseISO(vacation.start_date)
    const endDate = parseISO(vacation.end_date)
    return !isBefore(targetDate, startDate) && !isAfter(targetDate, endDate)
  })
}

/**
 * Vérifie si une assignation est autorisée (congés + règles de créneau si schedule fourni).
 */
export function canAssignDoctor(
  doctorId: string,
  dateStr: string,
  activity: string,
  vacations: DoctorVacation[],
  opts?: { schedule?: ScheduleData; day?: string; previousSundayGuardDoctor?: string | null },
): {
  allowed: boolean
  reason?: string
} {
  // La ligne Congés est l’emplacement prévu pour un médecin en vacances
  if (activity === 'Congés' || activity === 'Vacances' || activity === 'Congrès') {
    return { allowed: true }
  }

  if (opts?.schedule && opts.day) {
    return canAssignDoctorToSlot(
      doctorId,
      dateStr,
      activity,
      opts.day,
      opts.schedule,
      vacations,
      { previousSundayGuardDoctor: opts.previousSundayGuardDoctor },
    )
  }

  if (isDoctorUnavailable(doctorId, dateStr, vacations)) {
    const vacation = vacations.find(
      (v) =>
        v.doctor_id === doctorId &&
        !isBefore(parseISO(dateStr), parseISO(v.start_date)) &&
        !isAfter(parseISO(dateStr), parseISO(v.end_date))
    )

    if (vacation) {
      return {
        allowed: false,
        reason: `Ce médecin est en congés du ${vacation.start_date} au ${vacation.end_date}. Assignation impossible.`,
      }
    }

    return {
      allowed: false,
      reason: `Ce médecin est indisponible ce jour. Assignation impossible.`,
    }
  }

  return { allowed: true }
}

/**
 * Détecte les conflits: un médecin assigné mais en vacances ce jour.
 * La ligne Congés (et l’ancienne Vacances) est l’emplacement attendu — pas un conflit.
 */
export function detectConflict(
  doctorId: string,
  dateStr: string,
  activity: string,
  vacations: DoctorVacation[]
): {
  hasConflict: boolean
  message?: string
} {
  if (activity === 'Congés' || activity === 'Vacances' || activity === 'Congrès') {
    return { hasConflict: false }
  }

  if (isDoctorUnavailable(doctorId, dateStr, vacations)) {
    return {
      hasConflict: true,
      message: `⚠️ Conflit: ${doctorId} est assigné à ${activity} mais en congés ce jour.`,
    }
  }

  return { hasConflict: false }
}

/**
 * Liste toutes les activités couvertes par l'indisponibilité
 */
export const UNAVAILABILITY_AFFECTS_ACTIVITIES = [
  'CS', // Consultations
  'CORO', // Coronarographie
  'RYTHMO', // Rythmologie
  'Garde Nuit',
  'Astreinte Nuit',
  'Astreinte Matin',
  'Astreinte Midi',
  'Astreinte Weekend',
  'NCT', // Non-cardiac time (jeudi)
  'Coro Après-midi',
]
