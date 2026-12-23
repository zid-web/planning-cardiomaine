"use client"

import { useMemo, useState } from "react"
import { Search } from "lucide-react"
import { DAYS, DOCTOR_METADATA, NURSES } from "@/lib/constants"
import { doctorHex } from "@/lib/doctor-colors"
import { dateStrForWeekDay } from "@/lib/fixed-assignments"
import { doctorSlots, emptyLoad, loadByDoctor, monthRange, specialtiesOf, type SlotState } from "@/lib/planning-insights"
import type { DoctorVacation, FullSchedule, ScheduleData } from "@/lib/types"
import { cn } from "@/lib/utils"
import { SLOT_LABEL, statusLabel } from "@/components/premium/doctor-sheet"
import { DoctorAvatar, Segmented, TiltCard } from "@/components/premium/tilt-card"

const DOT: Record<SlotState, string> = {
  libre: "border border-teal-600",
  occupe: "bg-blue-600",
  repos: "bg-slate-300",
  absent: "bg-[repeating-linear-gradient(45deg,#64748b_0_2px,transparent_2px_4px)] border border-slate-500",
}
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase()

export function TeamView({
  schedule, fullSchedule, weekKey, currentDate, currentDayIndex, vacations, isAdmin, doctorCode, onOpenDoctor,
}: {
  schedule: ScheduleData
  fullSchedule: FullSchedule
  weekKey: string
  currentDate: Date
  currentDayIndex: number
  vacations: DoctorVacation[]
  isAdmin: boolean
  doctorCode: string
  onOpenDoctor: (code: string) => void
}) {
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<"tous" | "libres" | "absents">("tous")
  const day = DAYS[currentDayIndex]

  const people = useMemo(() => {
    const r = monthRange(currentDate.getFullYear(), currentDate.getMonth() + 1)
    const load = loadByDoctor(fullSchedule, r.from, r.to)
    const codes = [...new Set([...Object.keys(DOCTOR_METADATA), ...NURSES])].filter((c) => !["CH", "I", "Y"].includes(c))
    return codes.map((code) => ({
      code,
      name: DOCTOR_METADATA[code]?.name ?? code,
      skills: specialtiesOf(code).join(", ") || statusLabel(code),
      load: load[code] ?? emptyLoad(),
      week: DAYS.map((d) => doctorSlots(schedule, code, d, dateStrForWeekDay(weekKey, d), vacations)),
    }))
  }, [schedule, fullSchedule, weekKey, vacations, currentDate])

  const max = Math.max(1, ...people.map((p) => p.load.total))
  const q = norm(query.trim())
  const shown = people.filter((p) => {
    const t = p.week[currentDayIndex]
    if (filter === "libres" && t.matin !== "libre" && t.apm !== "libre") return false
    if (filter === "absents" && t.matin !== "absent") return false
    return !q || norm(`${p.code} ${p.name} ${p.skills}`).includes(q)
  })

  return (
    <div className="mx-auto w-full max-w-[1500px] pb-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="relative min-w-52 flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 size-4 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Nom, initiale ou spécialité"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-base text-slate-900 outline-none focus:border-blue-500 sm:text-sm"
          />
        </label>
        <Segmented
          label="Filtrer l'équipe"
          value={filter}
          onChange={setFilter}
          options={[
            { value: "tous", label: "Tous" },
            { value: "libres", label: `Libres ${day.toLowerCase()}` },
            { value: "absents", label: `Absents ${day.toLowerCase()}` },
          ]}
        />
        <ul className="ml-auto flex gap-3 text-xs text-slate-600">
          {(Object.keys(DOT) as SlotState[]).map((s) => (
            <li key={s} className="flex items-center gap-1.5"><span className={cn("size-2.5 rounded-[3px]", DOT[s])} />{SLOT_LABEL[s]}</li>
          ))}
        </ul>
      </div>
      <div className="depth-scene grid grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-3">
        {shown.map((p) => {
          const open = isAdmin || p.code === doctorCode
          return (
            <TiltCard key={p.code} onClick={open ? () => onOpenDoctor(p.code) : undefined} title={open ? "Ouvrir la fiche" : undefined}>
              <span className="flex items-center gap-3">
                <DoctorAvatar code={p.code} color={doctorHex(p.code)} size={44} />
                <span className="min-w-0">
                  <span className="block truncate font-bold text-slate-900">{p.name}</span>
                  <span className="block truncate text-xs text-slate-600">{p.skills}</span>
                </span>
              </span>
              <span className="mt-3 grid grid-cols-7 gap-1 text-center text-[11px] text-slate-500">
                {p.week.map((s, i) => (
                  <span key={DAYS[i]} title={`${DAYS[i].toLowerCase()} : matin ${SLOT_LABEL[s.matin].toLowerCase()}, après-midi ${SLOT_LABEL[s.apm].toLowerCase()}`}>
                    <span className={cn(i === currentDayIndex && "font-bold text-slate-900")}>{DAYS[i].charAt(0)}</span>
                    <span className={cn("mt-1 block h-2.5 rounded-[3px]", DOT[s.matin])} />
                    <span className={cn("mt-0.5 block h-2.5 rounded-[3px]", DOT[s.apm])} />
                  </span>
                ))}
              </span>
              {open && (
                <span className="mt-3 block">
                  <span className="block h-1.5 rounded-full bg-slate-200"><span className="block h-full rounded-full bg-blue-600" style={{ width: `${(p.load.total / max) * 100}%` }} /></span>
                  <span className="mt-1 block text-xs text-slate-600">
                    {p.load.total} créneaux ce mois-ci, dont {p.load.gardes} {p.load.gardes > 1 ? "gardes" : "garde"}
                  </span>
                </span>
              )}
            </TiltCard>
          )
        })}
      </div>
      {!shown.length && <p className="py-10 text-center text-sm text-slate-600">Personne ne correspond à ces critères.</p>}
    </div>
  )
}
