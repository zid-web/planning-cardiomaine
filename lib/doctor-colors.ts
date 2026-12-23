import { DOCTOR_COLORS } from "@/lib/constants"

/** Équivalents hexadécimaux des classes de `DOCTOR_COLORS` : WebGL ne lit pas les classes CSS. */
const HEX: Record<string, string> = {
  "bg-blue-500": "#3b82f6",
  "bg-emerald-500": "#10b981",
  "bg-red-500": "#ef4444",
  "bg-yellow-500": "#eab308",
  "bg-purple-500": "#a855f7",
  "bg-pink-500": "#ec4899",
  "bg-indigo-500": "#6366f1",
  "bg-orange-500": "#f97316",
  "bg-teal-500": "#14b8a6",
  "bg-cyan-500": "#06b6d4",
  "bg-lime-600": "#65a30d",
  "bg-fuchsia-500": "#d946ef",
  "bg-rose-500": "#f43f5e",
  "bg-violet-500": "#8b5cf6",
  "bg-sky-500": "#0ea5e9",
  "bg-amber-500": "#f59e0b",
  "bg-stone-500": "#78716c",
  "bg-slate-500": "#64748b",
  "bg-fuchsia-700": "#a21caf",
  "bg-rose-700": "#be123c",
  "bg-red-700": "#b91c1c",
  "bg-emerald-700": "#047857",
  "bg-sky-700": "#0369a1",
  "bg-teal-600": "#0d9488",
}

export function doctorHex(code: string): string {
  return HEX[DOCTOR_COLORS[code]] ?? "#64748b"
}
