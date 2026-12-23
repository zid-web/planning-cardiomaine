"use client"

import { useSyncExternalStore } from "react"
import { useTheme } from "next-themes"

function subscribeTo(query: string) {
  return (cb: () => void) => {
    const mq = window.matchMedia(query)
    mq.addEventListener("change", cb)
    return () => mq.removeEventListener("change", cb)
  }
}

const REDUCED = "(prefers-reduced-motion: reduce)"
const subscribeReduced = subscribeTo(REDUCED)

export function useReducedMotion(): boolean {
  return useSyncExternalStore(subscribeReduced, () => window.matchMedia(REDUCED).matches, () => false)
}

export function useIsDark(): boolean {
  return useTheme().resolvedTheme === "dark"
}

let webgl: boolean | null = null
/** WebGL disponible ? Sinon les vues 3D affichent directement leur tableau. */
export function hasWebGL(): boolean {
  if (webgl === null) {
    try {
      const gl = document.createElement("canvas").getContext("webgl2")
      webgl = Boolean(gl)
      gl?.getExtension("WEBGL_lose_context")?.loseContext()
    } catch {
      webgl = false
    }
  }
  return webgl
}
