"use client"

import React, { useRef } from "react"
import { cn } from "@/lib/utils"

/**
 * Carte en relief : s'incline légèrement vers le pointeur et déplace son reflet. Sans effet au
 * doigt ni quand l'utilisateur réduit les animations (voir `.depth-card` dans globals.css).
 */
export function TiltCard({ className, children, onClick, title }: {
  className?: string
  children: React.ReactNode
  onClick?: () => void
  title?: string
}) {
  const ref = useRef<HTMLElement | null>(null)
  const move = (e: React.PointerEvent) => {
    const el = ref.current
    if (!el || e.pointerType !== "mouse") return
    const b = el.getBoundingClientRect()
    const x = (e.clientX - b.left) / b.width
    const y = (e.clientY - b.top) / b.height
    el.style.setProperty("--rx", `${(0.5 - y) * 7}deg`)
    el.style.setProperty("--ry", `${(x - 0.5) * 7}deg`)
    el.style.setProperty("--mx", `${x * 100}%`)
    el.style.setProperty("--my", `${y * 100}%`)
  }
  const leave = () => {
    ref.current?.style.setProperty("--rx", "0deg")
    ref.current?.style.setProperty("--ry", "0deg")
  }
  const props = {
    title,
    onPointerMove: move,
    onPointerLeave: leave,
    className: cn("depth-card relative block w-full rounded-2xl p-4 text-left", className),
  }
  return onClick ? (
    <button type="button" ref={(el) => { ref.current = el }} onClick={onClick} {...props}>{children}</button>
  ) : (
    <div ref={(el) => { ref.current = el }} {...props}>{children}</div>
  )
}

export function Segmented<T extends string>({ value, onChange, options, label }: {
  value: T
  onChange: (v: T) => void
  options: { value: T; label: string }[]
  label: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-md px-2.5 py-1 transition-colors focus-visible:outline-2 focus-visible:outline-blue-500",
            value === o.value ? "bg-white text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function DoctorAvatar({ code, color, size = 36 }: { code: string; color: string; size?: number }) {
  return (
    <span
      className="doctor-orb inline-flex shrink-0 items-center justify-center rounded-full font-bold text-white"
      style={{ width: size, height: size, fontSize: size * (code.length > 2 ? 0.26 : 0.38), backgroundColor: color }}
    >
      {code}
    </span>
  )
}
