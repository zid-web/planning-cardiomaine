'use client'

import React, { useMemo, useState } from 'react'
import { DOCTOR_COLORS } from '@/lib/constants'
import { formatPersonLabel } from '@/lib/doctor-code'
import { computeLeaveBalances, formatWeeksDays } from '@/lib/leave-balance'
import type { DoctorVacation, ScheduleData } from '@/lib/types'
import { cn } from '@/lib/utils'

function Counter({ label, value }: { label: string; value: { allowance: number; taken: number; remaining: number } }) {
  const over = value.remaining < 0
  return (
    <div className="min-w-0 flex-1">
      <div className="text-[11px] text-gray-500">{label}</div>
      <div className={cn('text-sm font-bold', over ? 'text-red-700' : 'text-gray-900')}>
        {formatWeeksDays(value.remaining)}
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-gray-100">
        <div
          className={cn('h-full rounded-full', over ? 'bg-red-500' : 'bg-amber-500')}
          style={{ width: `${Math.max(0, Math.min(100, (value.remaining / value.allowance) * 100))}%` }}
        />
      </div>
      <div className="mt-0.5 text-[11px] text-gray-500">
        {value.taken} j posés sur {value.allowance}
      </div>
    </div>
  )
}

export function LeaveCountdown({
  vacations,
  weeks,
  filterDoctor,
}: {
  vacations: DoctorVacation[]
  weeks?: Record<string, ScheduleData | undefined>
  filterDoctor: string
}) {
  const thisYear = new Date().getFullYear()
  const [year, setYear] = useState(thisYear)
  const balances = useMemo(
    () => computeLeaveBalances(year, vacations, weeks).filter((b) => filterDoctor === 'all' || b.doctor === filterDoctor),
    [year, vacations, weeks, filterDoctor],
  )
  if (!balances.length) return null

  return (
    <section aria-label="Jours restant à poser" className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-gray-900">Reste à poser</h3>
        <select
          aria-label="Année"
          value={year}
          onChange={(e) => setYear(Number(e.target.value))}
          className="rounded-lg border border-gray-300 bg-white px-2 py-1 text-sm"
        >
          {[thisYear - 1, thisYear, thisYear + 1].map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
      </div>
      <ul className="grid gap-2 sm:grid-cols-2">
        {balances.map((b) => (
          <li key={b.doctor} className="flex items-center gap-3 rounded-lg border border-gray-100 p-2">
            <span
              title={formatPersonLabel(b.doctor)}
              className={cn('inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white', DOCTOR_COLORS[b.doctor] || 'bg-slate-500')}
            >
              {b.doctor}
            </span>
            <Counter label="Congés" value={b.leave} />
            <Counter label="Congrès et formations" value={b.training} />
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[11px] text-gray-500">
        Une semaine = 5 jours ouvrés, hors week-ends et jours fériés. Les récupérations ne sont pas décomptées.
      </p>
    </section>
  )
}
