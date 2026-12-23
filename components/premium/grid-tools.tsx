"use client"

import React, { useRef, useState } from "react"
import { AlertTriangle, Eye, Move, PenLine, Trash2, User, X } from "lucide-react"
import { DOCTORS } from "@/lib/constants"
import { ROW_GROUPS, type RowGroupId } from "@/lib/row-groups"
import { cn } from "@/lib/utils"
import {
  ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuLabel, ContextMenuSeparator, ContextMenuTrigger,
} from "@/components/ui/context-menu"

export type GridFilter = { doctor: string; group: RowGroupId | ""; onlyConflicts: boolean }
export const EMPTY_GRID_FILTER: GridFilter = { doctor: "", group: "", onlyConflicts: false }

const GROUP_LABELS: Record<RowGroupId, string> = {
  astreintes: "Astreintes ATL",
  gardes: "Gardes",
  visite: "Visite",
  horsSite: "Hors site",
  matin: "Vacations du matin",
  apm: "Vacations de l'après-midi",
  entrees: "Entrées PSS et pré-op",
  halfOff: "½ journées off",
  absences: "Congrès et congés",
}

const field = "h-8 rounded-lg border border-slate-200 bg-white px-1.5 text-base text-slate-800 outline-none focus:border-blue-500 md:text-xs"

export function GridToolbar({ filter, onChange, conflictCount, moving, onCancelMove }: {
  filter: GridFilter
  onChange: (f: GridFilter) => void
  conflictCount: number
  moving: string | null
  onCancelMove: () => void
}) {
  if (moving) {
    return (
      <div role="status" className="flex shrink-0 items-center gap-2 rounded-lg bg-blue-600 px-3 py-1.5 text-sm text-white">
        <Move className="size-4 shrink-0" />
        <span className="flex-1">Déplacer {moving} : choisissez une case cerclée de turquoise.</span>
        <button type="button" onClick={onCancelMove} className="rounded-md bg-white/20 px-2 py-1 text-xs font-semibold hover:bg-white/30">Annuler</button>
      </div>
    )
  }
  const active = filter.doctor || filter.group || filter.onlyConflicts
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1.5 px-0.5">
      <select aria-label="Mettre un médecin en évidence" className={cn(field, "max-w-36")} value={filter.doctor} onChange={(e) => onChange({ ...filter, doctor: e.target.value })}>
        <option value="">Toute l&apos;équipe</option>
        {DOCTORS.map((d) => <option key={d} value={d}>{d}</option>)}
      </select>
      <select aria-label="Filtrer les activités" className={cn(field, "max-w-44")} value={filter.group} onChange={(e) => onChange({ ...filter, group: e.target.value as RowGroupId | "" })}>
        <option value="">Toutes les activités</option>
        {(Object.keys(ROW_GROUPS) as RowGroupId[]).map((g) => <option key={g} value={g}>{GROUP_LABELS[g]}</option>)}
      </select>
      {(conflictCount > 0 || filter.onlyConflicts) && (
        <button
          type="button"
          aria-pressed={filter.onlyConflicts}
          onClick={() => onChange({ ...filter, onlyConflicts: !filter.onlyConflicts })}
          className={cn("flex h-8 items-center gap-1.5 rounded-lg border px-2 text-xs font-semibold", filter.onlyConflicts ? "border-red-600 bg-red-600 text-white" : "border-red-200 bg-red-50 text-red-700")}
        >
          <AlertTriangle className="size-3.5" />
          {conflictCount} {conflictCount > 1 ? "conflits" : "conflit"}
        </button>
      )}
      {active && (
        <button type="button" onClick={() => onChange(EMPTY_GRID_FILTER)} className="flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-semibold text-slate-600 hover:bg-slate-100">
          <X className="size-3.5" /> Effacer les filtres
        </button>
      )}
      <div className="ml-auto hidden items-center gap-3 text-[11px] text-slate-600 sm:flex">
        <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm border border-rose-300 bg-rose-100" /> Férié</span>
        <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm border border-amber-200 bg-amber-100" /> Vacances (zone B)</span>
      </div>
    </div>
  )
}

/** Clic droit (ou appui long) sur une case : actions rapides. Un seul menu pour toute la grille. */
export function GridContextMenu({
  children, isAdmin, ownCode, chipsOf, isClosed, canUse, canMove, onEdit, onMove, onRemove, onFocus, onOpenDoctor,
}: {
  children: React.ReactElement
  isAdmin: boolean
  ownCode: string
  chipsOf: (row: string, day: string) => string[]
  isClosed: (row: string, day: string) => boolean
  canUse: (row: string, day: string) => boolean
  canMove: (row: string, doctor: string) => boolean
  onEdit: (row: string, day: string) => void
  onMove: (doctor: string, row: string, day: string) => void
  onRemove: (row: string, day: string, doctor: string) => void
  onFocus: (doctor: string) => void
  onOpenDoctor: (doctor: string) => void
}) {
  const [cell, setCell] = useState<{ row: string; day: string; doctor: string | null } | null>(null)
  const pending = useRef<typeof cell>(null)
  const pressed = useRef(false)
  const locate = (target: EventTarget) => {
    const td = (target as HTMLElement).closest<HTMLElement>("td[data-day]")
    if (!td) return null
    const chip = (target as HTMLElement).closest<HTMLElement>("[data-doc]")
    return { row: td.dataset.row!, day: td.dataset.day!, doctor: chip?.dataset.doc ?? null }
  }
  const docs = cell ? (cell.doctor ? [cell.doctor] : chipsOf(cell.row, cell.day)) : []
  const usable = cell ? canUse(cell.row, cell.day) : false
  return (
    <ContextMenu
      onOpenChange={(o) => {
        if (!o) return
        pressed.current = false
        setCell(pending.current)
      }}
    >
      {/* Enregistré à l'appui : au doigt, l'ouverture vient d'un appui long sans événement contextmenu */}
      <ContextMenuTrigger asChild onPointerDownCapture={(e) => { pending.current = locate(e.target) }}>
        {children}
      </ContextMenuTrigger>
      {/* Près du bord, le menu s'ouvre sous le pointeur : relâcher le clic droit ne doit rien valider */}
      <ContextMenuContent
        className="glass-panel z-[60] w-60"
        onPointerDownCapture={() => { pressed.current = true }}
        onPointerUpCapture={(e) => { if (!pressed.current) e.stopPropagation() }}
      >
        {cell ? (
          <>
            <ContextMenuLabel className="text-xs">{cell.row}, {cell.day.toLowerCase()}</ContextMenuLabel>
            {usable && (isAdmin || docs.includes(ownCode)) && (
              <ContextMenuItem onSelect={() => onEdit(cell.row, cell.day)}>
                <PenLine />{isAdmin ? (isClosed(cell.row, cell.day) ? "Rouvrir ou modifier" : "Modifier la case") : "Demander un changement"}
              </ContextMenuItem>
            )}
            {docs.map((d) => (
              <React.Fragment key={d}>
                <ContextMenuSeparator />
                {isAdmin && usable && canMove(cell.row, d) && (
                  <ContextMenuItem onSelect={() => onMove(d, cell.row, cell.day)}><Move />Déplacer {d}</ContextMenuItem>
                )}
                {DOCTORS.includes(d) && <ContextMenuItem onSelect={() => onFocus(d)}><Eye />Mettre {d} en évidence</ContextMenuItem>}
                {DOCTORS.includes(d) && (isAdmin || d === ownCode) && (
                  <ContextMenuItem onSelect={() => onOpenDoctor(d)}><User />Fiche de {d}</ContextMenuItem>
                )}
                {isAdmin && usable && canMove(cell.row, d) && (
                  <ContextMenuItem variant="destructive" onSelect={() => onRemove(cell.row, cell.day, d)}><Trash2 />Retirer {d}</ContextMenuItem>
                )}
              </React.Fragment>
            ))}
          </>
        ) : (
          <ContextMenuLabel className="text-xs">Clic droit sur une case pour agir dessus</ContextMenuLabel>
        )}
      </ContextMenuContent>
    </ContextMenu>
  )
}
