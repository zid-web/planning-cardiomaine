'use client'

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { formatPersonLabel } from '@/lib/doctor-code'
import { computeLeaveBalances, formatWeeksDays, LEAVE_BALANCE_DOCTORS } from '@/lib/leave-balance'
import { countdownTicks, leaveCountdown, leaveName } from '@/lib/leave-countdown'
import type { DoctorVacation, ScheduleData } from '@/lib/types'
import { cn } from '@/lib/utils'

// Three.js n'est chargé qu'à l'ouverture de la rubrique Congés
const LeaveThermometer3D = lazy(() => import('@/components/leave-thermometer-3d'))

const NEAR_DAYS = 14

function localToday(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Date du jour, remise à jour à minuit même si la fenêtre reste ouverte. */
function useToday(): string {
  const [today, setToday] = useState(localToday)
  useEffect(() => {
    const update = () => setToday(localToday())
    const timer = setInterval(update, 60_000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [])
  return today
}

const longDate = (iso: string) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

export function LeaveCountdown({
  vacations,
  weeks,
  filterDoctor,
  currentDoctor,
  loading,
}: {
  vacations: DoctorVacation[]
  weeks?: Record<string, ScheduleData | undefined>
  filterDoctor: string
  currentDoctor?: string
  loading?: boolean
}) {
  const today = useToday()
  const [picked, setPicked] = useState<string | null>(null)
  const states = useMemo(
    () => new Map(LEAVE_BALANCE_DOCTORS.map((d) => [d as string, leaveCountdown(d, vacations, today)])),
    [vacations, today],
  )

  // Par défaut : le médecin connecté, sinon le prochain à partir
  const soonest = [...states].filter(([, s]) => s.status === 'waiting').sort((a, b) => a[1].daysLeft - b[1].daysLeft)[0]?.[0]
  const own = currentDoctor && states.has(currentDoctor) ? currentDoctor : null
  const doctor = filterDoctor !== 'all' ? filterDoctor : (picked ?? own ?? soonest ?? LEAVE_BALANCE_DOCTORS[0])
  const barRef = useRef<HTMLDivElement>(null)
  const ready = !loading || vacations.length > 0

  // Barre défilante sur mobile : le médecin affiché reste visible
  useEffect(() => {
    const bar = barRef.current
    const button = bar?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (bar && button) bar.scrollLeft = button.offsetLeft - (bar.clientWidth - button.offsetWidth) / 2
  }, [doctor, ready])

  const state = states.get(doctor)
  if (!state) return null
  const { status, period, following, daysLeft, waitDays, progress } = state

  const thisYear = Number(today.slice(0, 4))
  const years = [...new Set([thisYear, period ? Number(period.start.slice(0, 4)) : thisYear])]
  const balances = years.map((year) => ({
    year,
    remaining: computeLeaveBalances(year, vacations, weeks).find((b) => b.doctor === doctor)!.remaining,
  }))
  const ticks =
    status === 'waiting'
      ? countdownTicks(waitDays).map((d) => ({ level: 1 - d / waitDays, label: d ? `${d} j` : 'Départ' }))
      : []

  return (
    <section aria-label="Compte à rebours des congés" className="overflow-hidden rounded-2xl bg-[#174b5b] text-white">
      <div className="relative h-[430px] sm:h-[480px]">
        <Suspense fallback={null}>
          <LeaveThermometer3D level={ready ? progress : 0} near={status === 'onLeave' || (status === 'waiting' && daysLeft <= NEAR_DAYS)} ticks={ticks} />
        </Suspense>

        <div className="pointer-events-none relative flex h-full w-[52%] flex-col justify-center pl-5 sm:w-[58%] sm:pl-10" aria-live="polite">
          {!ready ? (
            <p className="text-base text-white/85">Chargement des congés…</p>
          ) : (
            <>
              <p className="text-sm font-medium text-white/85 sm:text-base">{formatPersonLabel(doctor)}</p>

              {status === 'waiting' && period && (
                <>
                  <h3 className="mt-1 text-balance text-xl font-semibold leading-tight sm:text-3xl">{leaveName(period)}</h3>
                  <p className="mt-4 flex flex-wrap items-baseline gap-x-3">
                    <span className="text-[5.5rem] font-semibold leading-[0.9] tracking-tighter tabular-nums sm:text-[10rem]">{daysLeft}</span>
                    <span className="text-xl font-medium sm:text-3xl">{daysLeft > 1 ? 'jours' : 'jour'}</span>
                  </p>
                  <p className="mt-4 text-sm leading-snug sm:text-lg">Départ le {longDate(period.start)}</p>
                  <p className="mt-1 text-sm text-white/85">{Math.round(progress * 100)} % de l’attente déjà passée</p>
                </>
              )}

              {status === 'onLeave' && period && (
                <>
                  <h3 className="mt-2 text-balance text-3xl font-bold leading-[1.05] tracking-tight sm:text-6xl">PROFITEZ DE VOS CONGÉS !</h3>
                  <p className="mt-4 text-sm leading-snug sm:text-lg">
                    {leaveName(period)}, jusqu’au {longDate(period.end)}
                  </p>
                  {following && <p className="mt-1 text-sm text-white/85">Congés suivants : {longDate(following.start)}</p>}
                </>
              )}

              {status === 'none' && (
                <>
                  <h3 className="mt-1 text-balance text-2xl font-semibold leading-tight sm:text-4xl">Aucun congé à venir</h3>
                  <p className="mt-3 text-sm sm:text-base">Le compte à rebours démarrera dès qu’un congé sera enregistré.</p>
                </>
              )}

              <p className="mt-5 text-xs leading-relaxed text-white/85 sm:text-sm">
                {balances.map((b) => (
                  <span key={b.year} className="block">
                    {b.year} : {b.remaining < 0 ? `quota ${formatWeeksDays(b.remaining)}` : `${formatWeeksDays(b.remaining)} encore à poser`}
                  </span>
                ))}
              </p>
            </>
          )}
        </div>
      </div>

      {filterDoctor === 'all' && ready && (
        <div ref={barRef} role="group" aria-label="Choisir un médecin" className="relative flex gap-1 overflow-x-auto bg-[#0d3345] p-2">
          {[...states].map(([code, s]) => (
            <button
              key={code}
              type="button"
              aria-pressed={code === doctor}
              onClick={() => setPicked(code)}
              className={cn(
                'flex min-h-11 min-w-[3.75rem] flex-1 flex-col items-center justify-center rounded-lg px-1 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white',
                code === doctor ? 'bg-white text-[#0d3345]' : 'text-white hover:bg-white/15',
              )}
            >
              {code}
              <span className="text-xs font-normal">{s.status === 'waiting' ? `${s.daysLeft} j` : s.status === 'onLeave' ? 'en congé' : 'aucun'}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
