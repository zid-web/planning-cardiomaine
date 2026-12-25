"use client"

import { absentOnPlanning } from "@/lib/absence-rows"
import { useMemo, useState } from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { DAYS, DOCTORS } from "@/lib/constants"
import { byDoctorCode, getCellDisplayAssignees, isListedDoctor } from "@/lib/doctor-code"
import { doctorHex } from "@/lib/doctor-colors"
import { publicHolidayName, schoolHolidayZoneB } from "@/lib/french-calendar"
import { dayNameOfDate, isoWeekKeyOfDate } from "@/lib/atl-night-calendar"
import { addDaysIso, monthRange } from "@/lib/planning-insights"
import { kindOf, shortLabel } from "@/lib/planning-periods"
import type { DoctorVacation, FullSchedule } from "@/lib/types"
import { cn } from "@/lib/utils"
import { LONG_MONTHS } from "@/components/premium/dashboard-view"

const GUARDS: [string, string][] = [["Garde Matin", "Matin"], ["Garde Midi", "Midi"], ["Garde Nuit", "Nuit"], ["Astreintes ATL Nuit", "ATL nuit"]]

export function MonthView({
  fullSchedule, currentDate, vacations, doctorCode, onSelectDate, onShiftMonth,
}: {
  fullSchedule: FullSchedule
  currentDate: Date
  vacations: DoctorVacation[]
  doctorCode: string
  onSelectDate: (iso: string) => void
  onShiftMonth: (delta: -1 | 1) => void
}) {
  const [person, setPerson] = useState("")
  const year = currentDate.getFullYear()
  const month = currentDate.getMonth() + 1
  const today = new Date().toLocaleDateString("sv-SE")

  const cells = useMemo(() => {
    const { from, to } = monthRange(year, month)
    const start = addDaysIso(from, -DAYS.indexOf(dayNameOfDate(from)))
    const out = []
    for (let date = start; date <= to || DAYS.indexOf(dayNameOfDate(date)) !== 0; date = addDaysIso(date, 1)) {
      const day = dayNameOfDate(date)
      const week = fullSchedule[isoWeekKeyOfDate(date)]
      const away = new Set(vacations.filter((v) => v.start_date <= date && date <= v.end_date).map((v) => v.doctor_id))
      for (const d of absentOnPlanning(week, day)) away.add(d)
      out.push({
        date,
        inMonth: date >= from && date <= to,
        planned: Boolean(week),
        holiday: publicHolidayName(date),
        school: schoolHolidayZoneB(date)?.name ?? null,
        away: [...away].sort(byDoctorCode),
        guards: GUARDS.map(([row, label]) => ({ label, docs: getCellDisplayAssignees(week?.[row]?.[day]) })).filter((g) => g.docs.length),
        mine: person ? Object.keys(week ?? {}).filter((r) => r !== "Notes du jour" && (week[r]?.[day]?.value ?? []).includes(person)) : [],
      })
    }
    return out
  }, [fullSchedule, vacations, year, month, person])

  return (
    <div className="mx-auto w-full max-w-[1500px] pb-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <button type="button" aria-label="Mois précédent" onClick={() => onShiftMonth(-1)} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"><ChevronLeft className="size-4" /></button>
        <button type="button" aria-label="Mois suivant" onClick={() => onShiftMonth(1)} className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-slate-100"><ChevronRight className="size-4" /></button>
        <h2 className="text-xl font-bold text-slate-900 first-letter:uppercase">{LONG_MONTHS[month - 1]} {year}</h2>
        <select
          value={person}
          onChange={(e) => setPerson(e.target.value)}
          aria-label="Planning affiché"
          className="ml-auto h-9 rounded-lg border border-slate-200 bg-white px-2 text-base text-slate-900 sm:text-sm"
        >
          <option value="">Gardes de l&apos;équipe</option>
          {doctorCode && <option value={doctorCode}>Mon planning ({doctorCode})</option>}
          {DOCTORS.filter((d) => d !== doctorCode && d !== "I" && d !== "Y").map((d) => <option key={d} value={d}>Planning de {d}</option>)}
        </select>
      </div>
      <div className="surface-panel overflow-hidden rounded-2xl">
        <div className="grid grid-cols-7 border-b border-slate-200 text-center text-xs font-semibold text-slate-600">
          {DAYS.map((d) => <span key={d} className="py-2">{d.charAt(0) + d.slice(1, 3).toLowerCase()}</span>)}
        </div>
        <div className="grid grid-cols-7">
          {cells.map((c) => (
            <button
              key={c.date}
              type="button"
              onClick={() => onSelectDate(c.date)}
              title={[c.holiday && `Férié : ${c.holiday}`, c.school && `Vacances scolaires : ${c.school}`].filter(Boolean).join(", ") || undefined}
              className={cn(
                "flex min-h-20 flex-col items-stretch gap-0.5 border-b border-r border-slate-200 p-1 text-left align-top transition-colors hover:bg-blue-50 md:min-h-28 md:p-1.5",
                !c.inMonth && "opacity-40",
                c.holiday ? "bg-rose-50" : c.school ? "bg-amber-50" : undefined,
              )}
            >
              <span className={cn("mb-0.5 flex size-6 items-center justify-center rounded-full text-xs font-bold text-slate-900", c.date === today && "bg-blue-600 text-white")}>
                {Number(c.date.slice(8))}
              </span>
              {person
                ? c.mine.map((r) => (
                    <span
                      key={r}
                      className={cn(
                        "truncate rounded px-1 py-0.5 text-[10px] font-semibold md:text-xs",
                        ["garde", "astreinte"].includes(kindOf(r)) ? "bg-violet-600 text-white" : kindOf(r) === "absence" ? "bg-slate-200 text-slate-700" : "bg-blue-100 text-blue-900",
                      )}
                    >
                      {shortLabel(r)}
                    </span>
                  ))
                : c.guards.map((g) => (
                    <span key={g.label} className="flex items-center gap-1 text-[10px] text-slate-600 md:text-xs">
                      <span className="hidden w-12 shrink-0 md:inline">{g.label}</span>
                      {g.docs.map((d) => (
                        <span key={d} className="truncate rounded px-1 font-bold text-white" style={{ backgroundColor: isListedDoctor(d) ? doctorHex(d) : "#b45309" }}>{d}</span>
                      ))}
                    </span>
                  ))}
              {!person && c.away.length > 0 && <span className="mt-auto truncate text-[10px] text-slate-500 md:text-xs">Absents : {c.away.join(", ")}</span>}
              {!c.planned && c.inMonth && <span className="mt-auto text-[10px] text-slate-400">Pas de planning</span>}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
