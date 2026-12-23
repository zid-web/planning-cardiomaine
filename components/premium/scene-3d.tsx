"use client"

/**
 * Socle commun des vues 3D : éclairage, caméra orbitale bornée, étiquettes, repli sans WebGL.
 * Rendu à la demande (`frameloop="demand"`) : aucune image calculée quand rien ne bouge.
 */
import React, { useEffect, useMemo, useRef, useState } from "react"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import * as THREE from "three"
import { RotateCcw, RotateCw } from "lucide-react"
import { hasWebGL, useIsDark, useReducedMotion } from "@/components/premium/use-display"

export type Tooltip = { title: string; lines: string[] } | null

class SceneBoundary extends React.Component<{ fallback: React.ReactNode; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

const DEFAULT_ANGLE = -0.24

type Framing = { target: [number, number, number]; width: number; depth: number; height: number; elevation: number }

function CameraRig({ angle, target, width, depth, height, elevation }: Framing & { angle: number }) {
  const { camera, size, invalidate } = useThree()
  const current = useRef(angle)
  const reduced = useReducedMotion()
  useEffect(() => invalidate(), [angle, size, width, height, invalidate])
  useFrame(() => {
    const gap = angle - current.current
    current.current = reduced || Math.abs(gap) < 0.002 ? angle : current.current + gap * 0.18
    // Distance choisie pour que toute la largeur de la scène tienne, quel que soit l'écran
    const cam = camera as THREE.PerspectiveCamera
    const half = Math.tan((cam.fov * Math.PI) / 360)
    const a = current.current
    const sin = Math.abs(Math.sin(a))
    const cos = Math.cos(a)
    const near = (width * sin + depth * cos) / 2 // le bord le plus proche paraît plus grand
    const wide = (width * cos + depth * sin) / 2 / (half * (size.width / size.height))
    const high = (height * Math.cos(elevation) + (depth * cos + width * sin) * Math.sin(elevation)) / 2 / half
    const dist = Math.max(wide, high) + near * 0.55
    camera.position.set(
      target[0] + Math.sin(a) * Math.cos(elevation) * dist,
      target[1] + Math.sin(elevation) * dist,
      target[2] + Math.cos(a) * Math.cos(elevation) * dist,
    )
    camera.lookAt(...target)
    if (current.current !== angle) invalidate()
  })
  return null
}

export function Scene3D({
  label,
  width,
  depth,
  height,
  target,
  elevation,
  tooltip,
  fallback,
  children,
}: {
  /** Description pour les lecteurs d'écran */
  label: string
  tooltip: Tooltip
  fallback: React.ReactNode
  children: React.ReactNode
} & Framing) {
  const dark = useIsDark()
  const [supported] = useState(hasWebGL)
  const [angle, setAngle] = useState(DEFAULT_ANGLE)
  const [pointer, setPointer] = useState({ x: 0, y: 0 })
  const drag = useRef<{ x: number; angle: number } | null>(null)
  const turn = (delta: number) => setAngle((a) => Math.max(-1.1, Math.min(1.1, a + delta)))

  if (!supported) return <>{fallback}</>
  return (
    <SceneBoundary fallback={fallback}>
      <div
        className="relative h-full w-full cursor-grab touch-pan-y select-none active:cursor-grabbing"
        role="img"
        aria-label={label}
        onPointerDown={(e) => {
          if (e.pointerType !== "touch") drag.current = { x: e.clientX, angle }
        }}
        onPointerMove={(e) => {
          const box = e.currentTarget.getBoundingClientRect()
          setPointer({ x: e.clientX - box.left, y: e.clientY - box.top })
          if (drag.current && e.buttons) {
            const next = drag.current.angle - (e.clientX - drag.current.x) * 0.006
            setAngle(Math.max(-1.1, Math.min(1.1, next)))
          }
        }}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => (drag.current = null)}
      >
        <Canvas frameloop="demand" dpr={[1, 2]} shadows="percentage" camera={{ fov: 32, near: 0.1, far: 200 }} gl={{ antialias: true, alpha: true }}>
          <hemisphereLight args={[dark ? "#9cc4ff" : "#ffffff", dark ? "#08152b" : "#c9d5e6", dark ? 1.1 : 1.7]} />
          <directionalLight
            position={[6, 11, 7]}
            intensity={dark ? 1.9 : 2.1}
            castShadow
            shadow-mapSize={[1024, 1024]}
            shadow-camera-left={-width}
            shadow-camera-right={width}
            shadow-camera-top={width}
            shadow-camera-bottom={-width}
          />
          <directionalLight position={[-8, 4, -4]} intensity={0.5} color="#2dd4bf" />
          <CameraRig angle={angle} {...{ target, width, depth, height, elevation }} />
          {children}
        </Canvas>
        {tooltip && (
          <div
            className="pointer-events-none absolute z-10 max-w-56 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 shadow-lg"
            style={{ left: `clamp(0px, ${pointer.x + 14}px, calc(100% - 13rem))`, top: Math.max(0, pointer.y - 12) }}
          >
            <p className="font-bold text-slate-900">{tooltip.title}</p>
            {tooltip.lines.map((l) => (
              <p key={l}>{l}</p>
            ))}
          </div>
        )}
        <div className="absolute bottom-2 right-2 flex gap-1">
          {[
            { icon: RotateCcw, delta: 0.35, title: "Tourner vers la gauche" },
            { icon: RotateCw, delta: -0.35, title: "Tourner vers la droite" },
          ].map(({ icon: Icon, delta, title }) => (
            <button
              key={title}
              type="button"
              title={title}
              aria-label={title}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => turn(delta)}
              className="flex size-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-blue-500"
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
      </div>
    </SceneBoundary>
  )
}

/** Texte toujours face à la caméra, dessiné dans un canvas (aucune police à télécharger). */
export function Label3D({
  text,
  position,
  size = 0.42,
  color,
  bold = false,
  onTop = false,
}: {
  text: string
  position: [number, number, number]
  size?: number
  color: string
  bold?: boolean
  /** Reste lisible devant les volumes */
  onTop?: boolean
}) {
  const { texture, ratio } = useMemo(() => {
    const canvas = document.createElement("canvas")
    const ctx = canvas.getContext("2d")!
    const font = `${bold ? 700 : 500} 56px ${getComputedStyle(document.body).fontFamily || "sans-serif"}`
    ctx.font = font
    canvas.width = Math.ceil(ctx.measureText(text).width) + 16
    canvas.height = 76
    ctx.font = font
    ctx.fillStyle = color
    ctx.textBaseline = "middle"
    ctx.fillText(text, 8, 40)
    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 4
    return { texture: tex, ratio: canvas.width / canvas.height }
  }, [text, color, bold])
  useEffect(() => () => texture.dispose(), [texture])
  return (
    <sprite position={position} scale={[size * ratio, size, 1]} raycast={() => null} renderOrder={onTop ? 10 : 0}>
      <spriteMaterial map={texture} transparent depthWrite={false} depthTest={!onTop} />
    </sprite>
  )
}
