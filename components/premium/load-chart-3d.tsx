"use client"

/** Histogramme 3D interactif : une rangée par médecin (ou par mois), une profondeur par activité. */
import { useEffect, useMemo, useRef, useState } from "react"
import { useFrame, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js"
import { LOAD_CATEGORIES, type LoadCategory, type LoadCounts } from "@/lib/planning-insights"
import { Label3D, Scene3D, type Tooltip } from "@/components/premium/scene-3d"
import { useIsDark, useReducedMotion } from "@/components/premium/use-display"

export type LoadRow = { id: string; label: string; title: string; load: LoadCounts }

const STEP_X = 1
const STEP_Z = 0.95
const BAR = 0.62

/** Échelle « ronde » : trois ou quatre graduations entières. */
function niceMax(max: number): { top: number; step: number } {
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => max / s <= 4) ?? Math.ceil(max / 4)
  return { top: Math.max(step, Math.ceil(max / step) * step), step }
}

function Bar({
  geometry,
  x,
  z,
  height,
  color,
  dim,
  active,
  delay,
  onHover,
  onSelect,
}: {
  geometry: THREE.BufferGeometry
  x: number
  z: number
  height: number
  color: string
  dim: boolean
  active: boolean
  delay: number
  onHover: (on: boolean) => void
  onSelect?: () => void
}) {
  const mesh = useRef<THREE.Mesh>(null)
  const wait = useRef(delay)
  const reduced = useReducedMotion()
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [height, dim, active, color, invalidate])
  useFrame((_, dt) => {
    const m = mesh.current
    if (!m) return
    if (!reduced && wait.current > 0) {
      wait.current -= Math.min(dt, 0.05)
      invalidate()
      return
    }
    const gap = height - m.scale.y
    const next = reduced || Math.abs(gap) < 0.004 ? height : m.scale.y + gap * Math.min(1, dt * 9)
    m.scale.y = Math.max(0.001, next)
    m.position.y = m.scale.y / 2
    if (next !== height) invalidate()
  })
  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      position={[x, 0, z]}
      scale={[1, 0.001, 1]}
      castShadow
      onPointerOver={(e) => {
        e.stopPropagation()
        onHover(true)
      }}
      onPointerOut={() => onHover(false)}
      onClick={(e) => {
        if (e.delta > 4) return // fin de rotation, pas un clic
        e.stopPropagation()
        onSelect?.()
      }}
    >
      <meshStandardMaterial
        color={color}
        roughness={0.32}
        metalness={0.12}
        emissive={color}
        emissiveIntensity={active ? 0.45 : 0.06}
        transparent
        opacity={dim ? 0.2 : 1}
      />
    </mesh>
  )
}

export function LoadChart3D({
  rows,
  label,
  onSelect,
  categories = LOAD_CATEGORIES.map((c) => c.id),
}: {
  rows: LoadRow[]
  label: string
  onSelect?: (id: string) => void
  categories?: LoadCategory[]
}) {
  const dark = useIsDark()
  const [hover, setHover] = useState<{ row: number; cat: LoadCategory } | null>(null)
  const cats = LOAD_CATEGORIES.filter((c) => categories.includes(c.id))
  const { top, step } = niceMax(Math.max(1, ...rows.flatMap((r) => cats.map((c) => r.load[c.id]))))
  const ink = dark ? "#cfdcf0" : "#33445c"
  const geometry = useMemo(() => new RoundedBoxGeometry(BAR, 1, BAR, 3, 0.06), [])
  useEffect(() => () => geometry.dispose(), [geometry])

  const x = (i: number) => (i - (rows.length - 1) / 2) * STEP_X
  const z = (i: number) => (i - (cats.length - 1) / 2) * STEP_Z
  const w = rows.length * STEP_X + 0.4
  const d = cats.length * STEP_Z + 0.4
  // Barres proportionnées à la largeur : lisibles avec 6 mois comme avec 20 médecins
  const maxHeight = Math.min(6.5, Math.max(2.6, w * 0.32))
  const row = hover ? rows[hover.row] : null
  const tooltip: Tooltip = row
    ? { title: row.title, lines: [...cats.map((c) => `${c.label} : ${row.load[c.id]}`), ...(onSelect ? ["Cliquer pour ouvrir la fiche"] : [])] }
    : null

  return (
    <Scene3D label={label} width={w + 1.6} depth={d + 1} height={maxHeight + 1} target={[0, maxHeight * 0.42, 0]} elevation={0.42} tooltip={tooltip} fallback={<LoadTable rows={rows} />}>
      <mesh position={[0, -0.08, 0]} receiveShadow>
        <boxGeometry args={[w, 0.16, d]} />
        <meshStandardMaterial color={dark ? "#16305a" : "#e6edf6"} roughness={0.7} />
      </mesh>
      {Array.from({ length: Math.round(top / step) }, (_, i) => (i + 1) * step).map((v) => {
        const y = (v / top) * maxHeight
        return (
          <group key={v}>
            <mesh position={[0, y, -d / 2]}>
              <boxGeometry args={[w, 0.012, 0.012]} />
              <meshBasicMaterial color={dark ? "#35507c" : "#c5d1e1"} />
            </mesh>
            <Label3D text={String(v)} position={[-w / 2 - 0.4, y, -d / 2]} size={Math.max(0.36, w * 0.026)} color={ink} />
          </group>
        )
      })}
      {rows.map((r, i) => (
        <group key={r.id}>
          {cats.map((c, k) =>
            r.load[c.id] > 0 ? (
              <Bar
                key={c.id}
                geometry={geometry}
                x={x(i)}
                z={z(k)}
                height={(r.load[c.id] / top) * maxHeight}
                color={dark ? c.dark : c.light}
                dim={hover !== null && hover.row !== i}
                active={hover?.row === i && hover.cat === c.id}
                delay={i * 0.025}
                onHover={(on) =>
                  setHover((h) => (on ? { row: i, cat: c.id } : h?.row === i && h.cat === c.id ? null : h))
                }
                onSelect={onSelect ? () => onSelect(r.id) : undefined}
              />
            ) : null,
          )}
          <Label3D text={r.label} position={[x(i), 0.1, d / 2 + 0.4]} size={Math.min(0.5, 0.36 + w * 0.007)} color={ink} bold />
        </group>
      ))}
    </Scene3D>
  )
}

/** Mêmes données en tableau : valeurs exactes, lecteurs d'écran, appareils sans WebGL. */
export function LoadTable({ rows, onSelect }: { rows: LoadRow[]; onSelect?: (id: string) => void }) {
  return (
    <div className="h-full overflow-auto">
      <table className="w-full text-sm">
        <thead className="sticky top-0 bg-white text-left text-xs text-slate-500">
          <tr>
            <th className="py-2 pr-2 font-medium">Nom</th>
            {LOAD_CATEGORIES.map((c) => (
              <th key={c.id} className="px-2 py-2 text-right font-medium">{c.label}</th>
            ))}
            <th className="py-2 pl-2 text-right font-medium">Total</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-t border-slate-100 tabular-nums text-slate-700">
              <td className="py-1.5 pr-2 font-semibold text-slate-900">
                {onSelect ? (
                  <button type="button" className="text-left hover:underline" onClick={() => onSelect(r.id)}>{r.title}</button>
                ) : (
                  r.title
                )}
              </td>
              {LOAD_CATEGORIES.map((c) => (
                <td key={c.id} className="px-2 py-1.5 text-right">{r.load[c.id]}</td>
              ))}
              <td className="py-1.5 pl-2 text-right font-semibold text-slate-900">{r.load.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function LoadLegend() {
  const dark = useIsDark()
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
      {LOAD_CATEGORIES.map((c) => (
        <li key={c.id} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-[3px]" style={{ background: dark ? c.dark : c.light }} />
          {c.label}
        </li>
      ))}
    </ul>
  )
}
