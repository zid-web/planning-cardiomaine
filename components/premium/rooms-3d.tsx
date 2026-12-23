"use client"

/**
 * Occupation des salles en 3D pour une demi-journée : qui est où, quelles salles sont libres.
 * Disposition schématique (salles regroupées par activité), pas un plan architectural.
 */
import { useEffect, useState } from "react"
import { useThree } from "@react-three/fiber"
import { doctorHex } from "@/lib/doctor-colors"
import { Label3D, Scene3D, type Tooltip } from "@/components/premium/scene-3d"
import { useIsDark } from "@/components/premium/use-display"

export type RoomState = {
  row: string
  name: string
  doctors: string[]
  closed: boolean
  conflict: string | null
}

const COLS = 4
const SX = 2.7
const SZ = 2.5
const ROOM: [number, number] = [2.35, 1.9]

function Room({
  room, x, z, dark, hovered, onHover, onSelect,
}: {
  room: RoomState
  x: number
  z: number
  dark: boolean
  hovered: boolean
  onHover: (on: boolean) => void
  onSelect: () => void
}) {
  const [w, d] = ROOM
  const occupied = room.doctors.length > 0
  const floor = room.closed
    ? dark ? "#1a2740" : "#cdd5e0"
    : room.conflict
      ? dark ? "#6b1f2c" : "#fbc9cf"
      : occupied
        ? dark ? "#0f5f73" : "#a9e2e4"
        : dark ? "#21406f" : "#f2f6fb"
  const wall = dark ? "#4d74ad" : "#ffffff"
  const ink = room.closed ? (dark ? "#7d90ae" : "#6b7a90") : dark ? "#e6eefb" : "#16263d"
  const shown = room.doctors.slice(0, 4)
  return (
    <group
      position={[x, hovered ? 0.14 : 0, z]}
      onPointerOver={(e) => {
        e.stopPropagation()
        onHover(true)
      }}
      onPointerOut={() => onHover(false)}
      onClick={(e) => {
        if (e.delta > 4) return
        e.stopPropagation()
        onSelect()
      }}
    >
      <mesh receiveShadow>
        <boxGeometry args={[w, 0.14, d]} />
        <meshStandardMaterial color={floor} roughness={0.6} />
      </mesh>
      {/* Murs du fond et de gauche : volume lisible sans masquer l'intérieur */}
      <mesh position={[0, 0.24, -d / 2 + 0.04]} castShadow>
        <boxGeometry args={[w, 0.34, 0.08]} />
        <meshStandardMaterial color={wall} transparent opacity={room.closed ? 0.35 : 0.85} roughness={0.3} />
      </mesh>
      <mesh position={[-w / 2 + 0.04, 0.24, 0]} castShadow>
        <boxGeometry args={[0.08, 0.34, d]} />
        <meshStandardMaterial color={wall} transparent opacity={room.closed ? 0.35 : 0.85} roughness={0.3} />
      </mesh>
      {shown.map((doc, i) => {
        const px = (i - (shown.length - 1) / 2) * 0.56
        return (
          <group key={doc} position={[px, 0.07, -0.05]}>
            <mesh position={[0, 0.27, 0]} castShadow>
              <cylinderGeometry args={[0.13, 0.21, 0.54, 20]} />
              <meshStandardMaterial color={doctorHex(doc)} roughness={0.35} />
            </mesh>
            <mesh position={[0, 0.68, 0]} castShadow>
              <sphereGeometry args={[0.15, 20, 16]} />
              <meshStandardMaterial color={doctorHex(doc)} roughness={0.35} />
            </mesh>
            <Label3D text={doc} position={[0, 1.08, 0]} size={0.42} color={ink} bold onTop />
          </group>
        )
      })}
      <Label3D text={room.name} position={[0, 0.2, d / 2 - 0.22]} size={0.36} color={ink} bold={occupied} onTop />
    </group>
  )
}

function Invalidate({ on }: { on: unknown }) {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [on, invalidate])
  return null
}

const stateText = (r: RoomState) => (r.closed ? "Fermée" : r.doctors.length ? r.doctors.join(", ") : "Libre")

export function Rooms3D({ rooms, label, onSelect }: { rooms: RoomState[]; label: string; onSelect: (row: string) => void }) {
  const dark = useIsDark()
  const [hover, setHover] = useState<string | null>(null)
  const lines = Math.ceil(rooms.length / COLS)
  const h = rooms.find((r) => r.row === hover)
  const tooltip: Tooltip = h ? { title: h.name, lines: [stateText(h), ...(h.conflict ? [h.conflict] : [])] } : null
  return (
    <Scene3D label={label} width={COLS * SX + 0.8} depth={lines * SZ + 0.6} height={1} target={[0, 0.3, 0]} elevation={0.8} tooltip={tooltip} fallback={<RoomsTable rooms={rooms} onSelect={onSelect} />}>
      <Invalidate on={[rooms, hover]} />
      <mesh position={[0, -0.2, 0]} receiveShadow>
        <boxGeometry args={[COLS * SX + 0.5, 0.2, lines * SZ + 0.5]} />
        <meshStandardMaterial color={dark ? "#12294d" : "#dbe5f0"} roughness={0.8} />
      </mesh>
      {rooms.map((r, i) => (
        <Room
          key={r.row}
          room={r}
          dark={dark}
          hovered={hover === r.row}
          x={((i % COLS) - (COLS - 1) / 2) * SX}
          z={(Math.floor(i / COLS) - (lines - 1) / 2) * SZ}
          onHover={(on) => setHover((cur) => (on ? r.row : cur === r.row ? null : cur))}
          onSelect={() => !r.closed && onSelect(r.row)}
        />
      ))}
    </Scene3D>
  )
}

export function RoomsTable({ rooms, onSelect }: { rooms: RoomState[]; onSelect: (row: string) => void }) {
  return (
    <ul className="grid h-full auto-rows-min grid-cols-2 gap-2 overflow-auto sm:grid-cols-3">
      {rooms.map((r) => (
        <li key={r.row}>
          <button
            type="button"
            disabled={r.closed}
            onClick={() => onSelect(r.row)}
            className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-sm disabled:opacity-50"
          >
            <span className="block font-semibold text-slate-900">{r.name}</span>
            <span className={r.conflict ? "text-red-700" : "text-slate-600"}>{stateText(r)}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}
