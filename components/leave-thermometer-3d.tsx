'use client'

import React, { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'

const TUBE_BOTTOM = -1.35
const TUBE_TOP = 2.35
const LEVEL_MIN = TUBE_BOTTOM + 0.12
const LEVEL_MAX = 2.05
const BULB_Y = -1.95
const FRAME_MS = 1000 / 40

export type ThermometerTick = { level: number; label: string }

/** Profil de révolution : réservoir sphérique, raccord galbé, tube, bout arrondi. */
function profile(bulbR: number, tubeR: number, top: number): THREE.Vector2[] {
  const points: THREE.Vector2[] = []
  const joinAngle = Math.PI - Math.asin(Math.min(0.99, (tubeR * 1.35) / bulbR))
  for (let i = 0; i <= 40; i++) {
    const a = (i / 40) * joinAngle
    points.push(new THREE.Vector2(Math.sin(a) * bulbR, BULB_Y - Math.cos(a) * bulbR))
  }
  const join = points[points.length - 1]
  for (let i = 1; i <= 10; i++) {
    const t = i / 10
    points.push(new THREE.Vector2(tubeR + (join.x - tubeR) * (1 - t) ** 2, join.y + 0.28 * t))
  }
  for (let i = 0; i <= 20; i++) {
    const a = (i / 20) * (Math.PI / 2)
    points.push(new THREE.Vector2(Math.max(0.0001, Math.cos(a) * tubeR), top - tubeR + Math.sin(a) * tubeR))
  }
  return points
}

/** Décor : lagon au crépuscule, lumières floues. Dessiné une fois, réfracté par le verre. */
function backdrop(width: number, height: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(2, Math.round(width))
  canvas.height = Math.max(2, Math.round(height))
  const g = canvas.getContext('2d')!
  const sky = g.createLinearGradient(0, 0, 0, canvas.height)
  sky.addColorStop(0, '#0d3345')
  sky.addColorStop(0.55, '#1d5f70')
  sky.addColorStop(0.8, '#3f8c90')
  sky.addColorStop(1, '#174b5b')
  g.fillStyle = sky
  g.fillRect(0, 0, canvas.width, canvas.height)
  const glow = (x: number, y: number, r: number, color: string) => {
    const radial = g.createRadialGradient(x * canvas.width, y * canvas.height, 0, x * canvas.width, y * canvas.height, r * canvas.height)
    radial.addColorStop(0, color)
    radial.addColorStop(1, 'rgba(0,0,0,0)')
    g.fillStyle = radial
    g.fillRect(0, 0, canvas.width, canvas.height)
  }
  glow(0.76, 0.42, 0.75, 'rgba(160,226,222,0.42)')
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

function labelSprite(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 64
  const g = canvas.getContext('2d')!
  g.font = `500 40px ${getComputedStyle(document.body).fontFamily}`
  g.fillStyle = '#ffffff'
  g.textBaseline = 'middle'
  g.fillText(text, 2, 34)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, opacity: 0.88, depthWrite: false, toneMapped: false }))
  sprite.center.set(0, 0.5)
  sprite.scale.set(1.12, 0.28, 1)
  return sprite
}

function disposeTree(root: THREE.Object3D) {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh
    if (!(o as THREE.Sprite).isSprite) mesh.geometry?.dispose()
    const material = mesh.material as (THREE.Material & { map?: THREE.Texture | null }) | undefined
    material?.map?.dispose()
    material?.dispose()
  })
}

type SceneApi = { setLevel: (level: number, planned: number | null, over: boolean) => void; setTicks: (ticks: ThermometerTick[], minorMarks: number) => void; dispose: () => void }

function createScene(host: HTMLElement, onLost: () => void): SceneApi {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%'
  host.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  const room = new RoomEnvironment()
  const environment = pmrem.fromScene(room, 0.03)
  scene.environment = environment.texture
  scene.environmentIntensity = 0.75
  room.dispose()
  pmrem.dispose()

  const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 50)
  const key = new THREE.DirectionalLight('#fff3e2', 2.4)
  key.position.set(-3, 4, 5)
  const rim = new THREE.PointLight('#8ff0ea', 22, 12)
  rim.position.set(2.6, 1.5, -1.6)
  scene.add(key, rim)

  const body = new THREE.Group()
  scene.add(body)

  const glass = new THREE.Mesh(
    new THREE.LatheGeometry(profile(0.72, 0.33, TUBE_TOP), 72),
    new THREE.MeshPhysicalMaterial({
      color: '#f4ffff', roughness: 0.02, metalness: 0, transmission: 1, ior: 1.3, thickness: 0.16,
      attenuationColor: new THREE.Color('#bfeeee'), attenuationDistance: 3.5,
      clearcoat: 1, clearcoatRoughness: 0.03, specularIntensity: 1, envMapIntensity: 0.9,
    }),
  )
  body.add(glass)

  const mercury = new THREE.MeshPhysicalMaterial({
    color: '#b80a26', metalness: 0.6, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05,
    emissive: '#8d0018', emissiveIntensity: 0.3, envMapIntensity: 0.95,
  })
  const TUBE_R = 0.15
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.56, 56, 40), mercury)
  bulb.position.y = BULB_Y
  const columnGeometry = new THREE.CylinderGeometry(TUBE_R, TUBE_R, 1, 40, 1, true)
  columnGeometry.translate(0, 0.5, 0)
  const column = new THREE.Mesh(columnGeometry, mercury)
  column.position.y = BULB_Y + 0.3
  const meniscus = new THREE.Mesh(new THREE.SphereGeometry(TUBE_R, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), mercury)
  body.add(bulb, column, meniscus)

  // Anneau repère : niveau atteint une fois pris les congés déjà posés
  const ringMaterial = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.25, metalness: 0.1, emissive: '#ffffff', emissiveIntensity: 0.35 })
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.37, 0.022, 16, 72), ringMaterial)
  ring.rotation.x = Math.PI / 2
  ring.visible = false
  body.add(ring)

  // Ombre douce au sol
  const shadowCanvas = document.createElement('canvas')
  shadowCanvas.width = shadowCanvas.height = 128
  const sg = shadowCanvas.getContext('2d')!
  const sr = sg.createRadialGradient(64, 64, 4, 64, 64, 64)
  sr.addColorStop(0, 'rgba(3,18,26,0.6)')
  sr.addColorStop(1, 'rgba(3,18,26,0)')
  sg.fillStyle = sr
  sg.fillRect(0, 0, 128, 128)
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(3, 2.2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false, toneMapped: false }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = BULB_Y - 0.78
  scene.add(shadow)

  let scale = new THREE.Group()
  body.add(scale)

  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  let target = 0
  let level = calm ? 0 : -0.02
  let speed = 0
  let over = false
  let tiltX = 0
  let tiltY = 0
  let frame = 0
  let last = 0
  let visible = true

  const draw = (time: number, dt: number) => {
    if (calm) level = target
    else {
      // Ressort amorti : le mercure monte, dépasse à peine, puis se pose
      speed += ((target - level) * 9 - speed * 4.2) * dt
      level += speed * dt
    }
    const t = time / 1000
    // Le sommet du ménisque, et non sa base, donne la lecture
    const y = LEVEL_MIN + (LEVEL_MAX - LEVEL_MIN) * Math.max(0, level) - TUBE_R * 0.62
    column.scale.y = y - column.position.y
    meniscus.position.y = y
    meniscus.scale.y = 0.62 + Math.max(-0.25, Math.min(0.35, speed * 0.9))
    if (!calm) {
      body.rotation.y += (tiltX * 0.35 + Math.sin(t * 0.5) * 0.06 - body.rotation.y) * Math.min(1, dt * 4)
      body.rotation.x += (tiltY * 0.1 - body.rotation.x) * Math.min(1, dt * 4)
      key.position.x = -3 + Math.sin(t * 0.45) * 1.4
      rim.position.y = 1 + Math.sin(t * 0.6) * 1.6
    }
    // Quota dépassé : le mercure rougeoie et pulse
    const pulse = calm ? 0.6 : 0.5 + 0.5 * Math.sin(t * 3.2)
    mercury.emissive.set(over ? '#ff3b1f' : '#8d0018')
    mercury.emissiveIntensity = over ? 0.25 + 0.6 * pulse : 0.3
    renderer.render(scene, camera)
  }

  const loop = (time: number) => {
    frame = requestAnimationFrame(loop)
    if (time - last < FRAME_MS) return
    const dt = Math.min(0.05, (time - last) / 1000)
    last = time
    draw(time, dt)
  }
  const refresh = () => {
    cancelAnimationFrame(frame)
    if (calm) draw(0, 0)
    else if (visible && !document.hidden) frame = requestAnimationFrame(loop)
  }

  const resize = () => {
    const { clientWidth: w, clientHeight: h } = host
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    // Le thermomètre occupe toute la hauteur, à droite du texte
    camera.position.set(0, 0.5, 12.6)
    camera.lookAt(0, -0.1, 0)
    const anchor = w < 560 ? w - 104 : w * 0.74
    camera.setViewOffset(w, h, w / 2 - anchor, 0, w, h)
    ;(scene.background as THREE.Texture | null)?.dispose()
    scene.background = backdrop(w, h)
    refresh()
  }

  const onPointer = (e: PointerEvent) => {
    const r = host.getBoundingClientRect()
    tiltX = ((e.clientX - r.left) / r.width) * 2 - 1
    tiltY = ((e.clientY - r.top) / r.height) * 2 - 1
  }
  const onLeave = () => {
    tiltX = tiltY = 0
  }
  const onContextLost = (e: Event) => {
    e.preventDefault()
    onLost()
  }
  const sizes = new ResizeObserver(resize)
  sizes.observe(host)
  const views = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    refresh()
  })
  views.observe(host)
  const zone = host.parentElement ?? host
  zone.addEventListener('pointermove', onPointer)
  zone.addEventListener('pointerleave', onLeave)
  document.addEventListener('visibilitychange', refresh)
  renderer.domElement.addEventListener('webglcontextlost', onContextLost)
  resize()

  return {
    setLevel(next, planned, isOver) {
      target = Math.max(0, Math.min(1, next))
      over = isOver
      ring.visible = planned !== null
      if (planned !== null) {
        ring.position.y = LEVEL_MIN + (LEVEL_MAX - LEVEL_MIN) * Math.min(1, planned)
        const color = planned > 1 ? '#ffb45c' : '#ffffff'
        ringMaterial.color.set(color)
        ringMaterial.emissive.set(color)
      }
      refresh()
    },
    setTicks(ticks, minorMarks) {
      body.remove(scale)
      disposeTree(scale)
      scale = new THREE.Group()
      const etched = () => new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.8, toneMapped: false })
      const mark = (levelAt: number, width: number) => {
        const line = new THREE.Mesh(new THREE.BoxGeometry(width, 0.014, 0.01), etched())
        line.position.set(0.45 + width / 2, LEVEL_MIN + (LEVEL_MAX - LEVEL_MIN) * levelAt, 0)
        scale.add(line)
        return line.position.y
      }
      if (minorMarks) for (let i = 0; i <= minorMarks; i++) mark(i / minorMarks, 0.05)
      for (const tick of ticks) {
        const sprite = labelSprite(tick.label)
        sprite.position.set(0.76, mark(tick.level, 0.2), 0)
        scale.add(sprite)
      }
      body.add(scale)
      refresh()
    },
    dispose() {
      cancelAnimationFrame(frame)
      sizes.disconnect()
      views.disconnect()
      zone.removeEventListener('pointermove', onPointer)
      zone.removeEventListener('pointerleave', onLeave)
      document.removeEventListener('visibilitychange', refresh)
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost)
      disposeTree(scene)
      ;(scene.background as THREE.Texture | null)?.dispose()
      environment.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      renderer.domElement.remove()
    },
  }
}

/** Repli sans WebGL : même lecture, en dessin simple. */
function FlatThermometer({ level }: { level: number }) {
  const height = 180 * Math.max(0.03, Math.min(1, level))
  return (
    <svg viewBox="0 0 60 260" className="absolute right-8 top-6 h-[calc(100%-3rem)] sm:right-[20%]">
      <rect x="19" y="8" width="22" height="215" rx="11" fill="#e6f6f6" opacity="0.35" />
      <circle cx="30" cy="226" r="25" fill="#e6f6f6" opacity="0.35" />
      <rect x="24" y={200 - height} width="12" height={height + 20} rx="6" fill="#d3122f" />
      <circle cx="30" cy="226" r="19" fill="#d3122f" />
    </svg>
  )
}

export default function LeaveThermometer3D({
  level,
  planned,
  over,
  ticks,
  minorMarks,
}: {
  level: number
  /** Niveau avec les congés à venir ; `null` = pas de repère. */
  planned: number | null
  over: boolean
  ticks: ThermometerTick[]
  minorMarks: number
}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const apiRef = useRef<SceneApi | null>(null)
  const [flat, setFlat] = useState(false)
  const ticksKey = JSON.stringify(ticks)

  useEffect(() => {
    if (flat || !hostRef.current) return
    try {
      apiRef.current = createScene(hostRef.current, () => setFlat(true))
    } catch (err) {
      console.warn('[app] 3D indisponible, thermomètre simplifié :', err)
      setFlat(true)
    }
    return () => {
      apiRef.current?.dispose()
      apiRef.current = null
    }
  }, [flat])

  useEffect(() => {
    apiRef.current?.setTicks(JSON.parse(ticksKey) as ThermometerTick[], minorMarks)
  }, [ticksKey, minorMarks, flat])

  useEffect(() => {
    apiRef.current?.setLevel(level, planned, over)
  }, [level, planned, over, flat])

  return (
    <div aria-hidden="true" className="absolute inset-0">
      {flat ? <FlatThermometer level={level} /> : <div ref={hostRef} className="absolute inset-0" />}
    </div>
  )
}
