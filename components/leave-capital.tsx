'use client'

import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { loadLeaveQuotas, saveLeaveQuota } from '@/app/actions/leave-quota-actions'
import { formatPersonLabel } from '@/lib/doctor-code'
import {
  computeLeaveCapital,
  DAYS_PER_WEEK,
  formatPercent,
  formatWeeksDays,
  LEAVE_BALANCE_DOCTORS,
  LEAVE_QUOTA_CHOICES,
  splitWeeks,
  type LeaveCapital as Capital,
  type LeaveQuotas,
} from '@/lib/leave-balance'
import type { DoctorVacation, ScheduleData } from '@/lib/types'
import { cn } from '@/lib/utils'

// Three.js n'est chargé qu'à l'ouverture de la rubrique Congés
const LeaveThermometer3D = lazy(() => import('@/components/leave-thermometer-3d'))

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

function shortBalance({ remaining }: Capital): string {
  if (remaining === null) return 'à régler'
  const { weeks, days } = splitWeeks(remaining)
  const text = [weeks || !days ? `${weeks} s` : '', days ? `${days} j` : ''].filter(Boolean).join(' ')
  return remaining < 0 ? `−${text}` : text
}

function Remaining({ capital }: { capital: Capital }) {
  if (capital.remaining === null)
    return (
      <>
        <h3 className="mt-3 text-balance text-2xl font-semibold leading-tight sm:text-4xl">Quota annuel à configurer</h3>
        <p className="mt-3 text-sm text-white/85 sm:text-base">Le solde s’affichera une fois le quota choisi par un admin.</p>
      </>
    )
  const { weeks, days } = splitWeeks(capital.remaining)
  const over = capital.remaining < 0
  const main = weeks || !days ? weeks : days
  const unit = weeks || !days ? 'semaine' : 'jour'
  return (
    <>
      <h3 className={cn('mt-3 text-sm sm:text-lg', over ? 'font-semibold text-[#ffcb8f]' : 'font-medium')}>{over ? 'Capital dépassé de' : 'Solde restant'}</h3>
      <p className={cn('mt-1', over && 'text-[#ffcb8f]')}>
        <span className="block text-[6.5rem] font-semibold leading-[0.85] tracking-tighter tabular-nums sm:inline sm:text-[11rem]">{main}</span>
        <span className="mt-2 block text-2xl font-semibold sm:ml-3 sm:mt-0 sm:inline sm:text-4xl">
          {unit}
          {main > 1 ? 's' : ''}
        </span>
      </p>
      {weeks > 0 && days > 0 && (
        <p className={cn('mt-1 text-2xl font-semibold sm:mt-3 sm:text-4xl', over && 'text-[#ffcb8f]')}>
          + {days} jour{days > 1 ? 's' : ''}
        </p>
      )}
    </>
  )
}

export function LeaveCapital({
  vacations,
  weeks,
  filterDoctor,
  currentDoctor,
  loading,
  isAdmin,
}: {
  vacations: DoctorVacation[]
  weeks?: Record<string, ScheduleData | undefined>
  filterDoctor: string
  currentDoctor?: string
  loading?: boolean
  isAdmin?: boolean
}) {
  const today = useToday()
  const thisYear = Number(today.slice(0, 4))
  const [pickedYear, setPickedYear] = useState<number | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [quotas, setQuotas] = useState<LeaveQuotas | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const barRef = useRef<HTMLDivElement>(null)

  const year = pickedYear ?? thisYear
  const ready = quotas !== null && (!loading || vacations.length > 0)

  useEffect(() => {
    let active = true
    loadLeaveQuotas()
      .then((r) => {
        if (!active) return
        if (r.success) setQuotas(r.quotas)
        else setError(r.error)
      })
      .catch(() => active && setError('Quotas de congés non chargés'))
    return () => {
      active = false
    }
  }, [])

  const capitals = useMemo(
    () => (quotas ? computeLeaveCapital(year, today, vacations, quotas, weeks) : []),
    [year, today, vacations, quotas, weeks],
  )
  /** Début de l'historique : avant cette date, des congés ont pu être pris sans être enregistrés. */
  const firstRecord = useMemo(
    () => vacations.reduce<string | null>((min, v) => (!min || v.start_date < min ? v.start_date.slice(0, 10) : min), null),
    [vacations],
  )

  const known = LEAVE_BALANCE_DOCTORS as readonly string[]
  const own = currentDoctor && known.includes(currentDoctor) ? currentDoctor : null
  const doctor = filterDoctor !== 'all' ? filterDoctor : (picked ?? own ?? known[0])

  // Barre défilante sur mobile : le praticien affiché reste visible
  useEffect(() => {
    const bar = barRef.current
    const button = bar?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (bar && button) bar.scrollLeft = button.offsetLeft - (bar.clientWidth - button.offsetWidth) / 2
  }, [doctor, ready])

  if (!known.includes(doctor)) return null
  const capital = ready ? capitals.find((c) => c.doctor === doctor) : undefined
  const toPlan = capital?.remaining != null ? capital.remaining - capital.planned : null
  const quota = capital?.quota ?? null
  const ticks = quota
    ? Array.from({ length: quota + 1 }, (_, w) => ({ level: w / quota, label: String(w) }))
    : []

  const changeQuota = async (value: string) => {
    setSaving(true)
    setError(null)
    try {
      const result = await saveLeaveQuota(doctor, value ? Number(value) : null)
      if (result.success) setQuotas(result.quotas)
      else setError(result.error)
    } catch {
      setError('Quota non enregistré, réessayez')
    } finally {
      setSaving(false)
    }
  }

  const selectClass =
    'min-h-9 rounded-lg border border-white/40 bg-[#0d3345] px-2 text-sm font-medium text-white focus-visible:outline-2 focus-visible:outline-white disabled:opacity-60'

  return (
    <section aria-label="Capital annuel de congés" className="overflow-hidden rounded-2xl bg-[#174b5b] text-white">
      {filterDoctor === 'all' && ready && (
        <div ref={barRef} role="group" aria-label="Choisir un praticien" className="relative flex gap-1 overflow-x-auto bg-[#0d3345] p-2">
          {capitals.map((c) => (
            <button
              key={c.doctor}
              type="button"
              aria-pressed={c.doctor === doctor}
              aria-label={`${formatPersonLabel(c.doctor)}, solde ${shortBalance(c)}`}
              onClick={() => {
                setPicked(c.doctor)
                setError(null)
              }}
              className={cn(
                'flex min-h-11 min-w-[3.75rem] flex-1 flex-col items-center justify-center whitespace-nowrap rounded-lg px-1 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-white',
                c.doctor === doctor ? 'bg-white text-[#0d3345]' : 'text-white hover:bg-white/15',
                (c.remaining ?? 0) < 0 && (c.doctor === doctor ? 'text-[#9a3412]' : 'text-[#ffcb8f]'),
              )}
            >
              {c.doctor}
              <span className="text-xs font-normal">{shortBalance(c)}</span>
            </button>
          ))}
        </div>
      )}

      <div className="relative h-[470px] sm:h-[500px]">
        <Suspense fallback={null}>
          <LeaveThermometer3D
            level={(capital?.percent ?? 0) / 100}
            planned={capital?.capital && capital.planned ? (capital.taken + capital.planned) / capital.capital : null}
            over={(capital?.remaining ?? 0) < 0}
            ticks={ticks}
            minorMarks={quota ? quota * DAYS_PER_WEEK : 0}
          />
        </Suspense>

        <div className="relative flex h-full w-[52%] flex-col justify-center pl-5 sm:w-[58%] sm:pl-10">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="text-lg font-semibold sm:text-2xl">{formatPersonLabel(doctor)}</p>
            <select aria-label="Année" value={year} onChange={(e) => setPickedYear(Number(e.target.value))} className={selectClass}>
              {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div aria-live="polite">
            {!capital ? (
              <p className="mt-4 text-base text-white/85">{error ?? 'Chargement des congés…'}</p>
            ) : (
              <>
                <Remaining capital={capital} />
                <dl className="mt-5 space-y-1.5 text-sm sm:text-base [&_dd]:font-semibold [&_div]:sm:flex [&_div]:sm:gap-2 [&_dt]:text-white/85">
                  <div>
                    <dt>Capital annuel</dt>
                    <dd>{capital.capital === null ? 'à configurer' : formatWeeksDays(capital.capital)}</dd>
                  </div>
                  <div>
                    <dt>Congés déjà pris</dt>
                    <dd>{formatWeeksDays(capital.taken)}</dd>
                  </div>
                  {capital.percent !== null && (
                    <div>
                      <dt>Consommé</dt>
                      <dd>{formatPercent(capital.percent)}</dd>
                    </div>
                  )}
                </dl>
              </>
            )}
          </div>
        </div>
      </div>

      {capital && (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 bg-[#113f4f] px-5 py-3 text-sm sm:px-10">
          <p>
            {capital.planned > 0 && capital.capital !== null && (
              <span
                aria-hidden="true"
                className={cn('mr-2 inline-block h-2 w-5 rounded-[50%] border-2 align-middle', toPlan !== null && toPlan < 0 ? 'border-[#ffb45c]' : 'border-white')}
              />
            )}
            Déjà posés, à venir : <strong className="font-semibold">{formatWeeksDays(capital.planned)}</strong>
          </p>
          {toPlan !== null && (
            <p className={cn(toPlan < 0 && 'text-[#ffcb8f]')}>
              {toPlan < 0 ? 'Posés en trop : ' : 'Encore à poser : '}
              <strong className="font-semibold">{formatWeeksDays(toPlan)}</strong>
            </p>
          )}
          {isAdmin && (
            <label className="flex items-center gap-2 sm:ml-auto">
              Quota annuel
              <select value={quota ?? ''} disabled={saving} onChange={(e) => void changeQuota(e.target.value)} className={selectClass}>
                <option value="">À configurer</option>
                {LEAVE_QUOTA_CHOICES.map((q) => (
                  <option key={q} value={q}>
                    {q} semaines
                  </option>
                ))}
              </select>
            </label>
          )}
          {error && (
            <p role="alert" className="w-full font-medium text-[#ffd0cb]">
              {error}
            </p>
          )}
          <p className="w-full text-xs text-white/85">
            1 semaine = 5 jours ouvrés, hors week-ends et jours fériés.
            {firstRecord && firstRecord.slice(0, 4) >= String(year) && firstRecord.slice(5, 7) !== '01' && (
              <>
                {' '}
                Aucun congé n’est enregistré avant le {new Date(`${firstRecord}T12:00:00`).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })} : le
                solde {year} peut être surestimé.
              </>
            )}
          </p>
        </div>
      )}
    </section>
  )
}
