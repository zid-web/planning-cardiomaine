"use client"

import { useEffect, useRef } from "react"
import { toast } from "sonner"
import { isAppBusy } from "@/lib/app-busy"

/**
 * Surveille l'arrivée d'une nouvelle version de l'application et évite
 * l'écran blanc après un déploiement.
 *
 * Deux problèmes distincts, deux traitements :
 *
 * 1. Un onglet PWA resté ouvert continue de tourner sur l'ancien code.
 *    `schedule-app.tsx` charge plusieurs composants en `lazy()` (modale
 *    Congés, génération des gardes, import d'historique) : leur chunk n'est
 *    demandé qu'au moment du clic. Si un déploiement est passé entre-temps,
 *    le fichier n'existe plus et l'import échoue. Sans error boundary, React
 *    démonte l'arbre entier — écran blanc. On recharge alors une seule fois,
 *    ce qui suffit puisque le nouveau HTML référence les nouveaux chunks.
 *
 * 2. Détection proactive (vérification toutes les 30 s, au retour dans l'app et
 *    à l'ouverture) : on compare la version qui a rendu la page à celle
 *    servie par `/api/version`, et l'app **se recharge toute seule** (consigne
 *    utilisateur 12/2026 : chaque nouvelle version fusionnée s'applique sans clic). La comparaison ne
 *    passe pas par le service worker : `sw.js` est statique, un déploiement
 *    qui ne le modifie pas ne déclenche aucune mise à jour côté navigateur.
 *    Le worker en attente reste néanmoins un signal complémentaire.
 *
 * Rechargement automatique, mais jamais au mauvais moment : on attend qu'aucune
 * fenêtre (modale) ne soit ouverte, qu'aucun champ de saisie n'ait le focus et
 * qu'aucun enregistrement / génération ne soit en cours (`lib/app-busy.ts`).
 * Un bandeau « Mise à jour… » prévient juste avant, avec « Maintenant ».
 */

const VERSION_ENDPOINT = "/api/version"
const POLL_INTERVAL_MS = 30 * 1000
/** Délai d'affichage du bandeau avant le rechargement automatique. */
const AUTO_RELOAD_DELAY_MS = 5 * 1000
/** Re-vérifie si l'utilisateur est disponible (modale fermée, saisie terminée…). */
const BUSY_RETRY_MS = 3 * 1000
/** Première vérification peu après l'ouverture (app installée relancée depuis l'état gelé). */
const INITIAL_CHECK_DELAY_MS = 3 * 1000
const CHUNK_RELOAD_KEY = "pwa:chunk-reload-at"
const CHUNK_RELOAD_COOLDOWN_MS = 60 * 1000

function isChunkLoadError(value: unknown): boolean {
  if (!value) return false
  const err = value as { name?: string; message?: string }
  const name = typeof err.name === "string" ? err.name : ""
  const message = typeof err.message === "string" ? err.message : String(value)
  return (
    name === "ChunkLoadError" ||
    /Loading chunk [^\s]+ failed/i.test(message) ||
    /Loading CSS chunk/i.test(message) ||
    /Failed to fetch dynamically imported module/i.test(message) ||
    /error loading dynamically imported module/i.test(message)
  )
}

/** Champ de saisie actif (pas un bouton / une case à cocher). */
function isTypingTarget(el: Element | null): boolean {
  if (!el) return false
  const h = el as HTMLElement
  if (h.isContentEditable) return true
  if (el.tagName === "TEXTAREA" || el.tagName === "SELECT") return true
  if (el.tagName !== "INPUT") return false
  const type = ((el as HTMLInputElement).type || "text").toLowerCase()
  return !["button", "submit", "reset", "checkbox", "radio", "range", "color", "file", "image"].includes(type)
}

/**
 * L'utilisateur est-il en train de faire quelque chose qu'un rechargement
 * interromprait ? Modale ouverte (Radix `role=dialog` ou nos fenêtres
 * `fixed inset-0`), saisie en cours, enregistrement ou génération en vol.
 */
function isUserBusy(): boolean {
  if (isAppBusy()) return true
  if (isTypingTarget(document.activeElement)) return true
  return Boolean(
    document.querySelector('[role="dialog"], [role="alertdialog"], [aria-modal="true"], .fixed.inset-0'),
  )
}

export default function AppUpdateWatcher({ buildId }: { buildId: string }) {
  // Refs : ces valeurs ne doivent jamais provoquer de rendu.
  const promptShownRef = useRef(false)
  const reloadingRef = useRef(false)

  useEffect(() => {
    let cancelled = false

    const reloadNow = () => {
      if (reloadingRef.current) return
      reloadingRef.current = true
      window.location.reload()
    }

    // ── 1. Filet anti-écran blanc sur chunk manquant ────────────────────────
    const handleChunkFailure = (value: unknown) => {
      if (!isChunkLoadError(value)) return

      // Garde-fou anti-boucle : si l'échec persiste après un rechargement, le
      // problème n'est pas la version — on n'insiste pas et on le dit.
      let last = 0
      try {
        last = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY)) || 0
      } catch {
        // sessionStorage indisponible (mode privé strict) : on tente quand même.
      }

      if (last && Date.now() - last < CHUNK_RELOAD_COOLDOWN_MS) {
        toast.error("Une ressource de l'application n'a pas pu être chargée.", {
          description: "Vérifiez votre connexion, puis rechargez la page.",
          duration: Infinity,
          action: { label: "Recharger", onClick: reloadNow },
        })
        return
      }

      try {
        window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()))
      } catch {
        // idem
      }
      reloadNow()
    }

    const onError = (e: ErrorEvent) => handleChunkFailure(e.error ?? e.message)
    const onRejection = (e: PromiseRejectionEvent) => handleChunkFailure(e.reason)

    window.addEventListener("error", onError)
    window.addEventListener("unhandledrejection", onRejection)

    // ── 2. Détection d'une nouvelle version ─────────────────────────────────
    const applyUpdate = async () => {
      // Si un service worker attend, on le laisse prendre la main avant de
      // recharger, sinon la page rechargée resterait pilotée par l'ancien.
      try {
        const reg = await navigator.serviceWorker?.getRegistration()
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: "SKIP_WAITING" })
          // `controllerchange` peut ne jamais arriver : on ne bloque pas dessus.
          window.setTimeout(reloadNow, 1500)
          return
        }
      } catch {
        // Service worker indisponible : le rechargement seul suffit.
      }
      reloadNow()
    }

    // Nouvelle version : rechargement automatique dès que l'utilisateur est
    // disponible (pas de modale, pas de saisie, rien en cours d'enregistrement).
    let autoTimer: number | null = null
    const tryAutoUpdate = () => {
      if (cancelled || reloadingRef.current) return
      if (isUserBusy()) {
        autoTimer = window.setTimeout(tryAutoUpdate, BUSY_RETRY_MS)
        return
      }
      void applyUpdate()
    }
    const promptUpdate = () => {
      if (promptShownRef.current || reloadingRef.current) return
      promptShownRef.current = true
      toast("Mise à jour de l'application…", {
        description: "Nouvelle version : rechargement automatique dans quelques secondes.",
        duration: Infinity,
        action: { label: "Maintenant", onClick: () => void applyUpdate() },
      })
      autoTimer = window.setTimeout(tryAutoUpdate, AUTO_RELOAD_DELAY_MS)
    }

    const checkVersion = async () => {
      if (cancelled || document.visibilityState !== "visible") return
      try {
        const res = await fetch(VERSION_ENDPOINT, { cache: "no-store" })
        if (!res.ok) return
        const data = (await res.json()) as { buildId?: string }
        if (!cancelled && data.buildId && data.buildId !== buildId) promptUpdate()
      } catch {
        // Hors ligne ou endpoint injoignable : sans conséquence, on retentera.
      }
    }

    const interval = window.setInterval(() => {
      void checkVersion()
      // Le navigateur ne revérifie sw.js qu'à la navigation : on le force aussi.
      void navigator.serviceWorker?.getRegistration().then((reg) => reg?.update().catch(() => {}))
    }, POLL_INTERVAL_MS)
    const initialCheck = window.setTimeout(() => void checkVersion(), INITIAL_CHECK_DELAY_MS)

    const onVisibility = () => {
      if (document.visibilityState !== "visible") return
      void checkVersion()
      // Une vérification du service worker n'a lieu qu'à la navigation : on la
      // déclenche explicitement au retour sur l'onglet.
      void navigator.serviceWorker?.getRegistration().then((reg) => reg?.update().catch(() => {}))
    }

    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("online", onVisibility)
    // iOS : une PWA reprise depuis le bfcache ne déclenche pas toujours
    // visibilitychange ; `pageshow` et `focus` couvrent ces cas.
    window.addEventListener("pageshow", onVisibility)
    window.addEventListener("focus", onVisibility)

    // ── 3. Service worker en attente = signal complémentaire ────────────────
    let onControllerChange: (() => void) | null = null

    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      onControllerChange = () => reloadNow()
      navigator.serviceWorker.addEventListener("controllerchange", onControllerChange)

      navigator.serviceWorker
        .getRegistration()
        .then((reg) => {
          if (!reg || cancelled) return

          // Un worker déjà en attente au montage : mise à jour installée avant
          // que ce composant n'existe.
          if (reg.waiting && navigator.serviceWorker.controller) promptUpdate()

          reg.addEventListener("updatefound", () => {
            const installing = reg.installing
            if (!installing) return
            installing.addEventListener("statechange", () => {
              // `controller` absent = toute première installation, pas une
              // mise à jour : rien à signaler à l'utilisateur.
              if (installing.state === "installed" && navigator.serviceWorker.controller) {
                promptUpdate()
              }
            })
          })
        })
        .catch(() => {
          // Enregistrement indisponible : la détection par /api/version reste.
        })
    }

    return () => {
      cancelled = true
      if (autoTimer) window.clearTimeout(autoTimer)
      window.clearInterval(interval)
      window.clearTimeout(initialCheck)
      window.removeEventListener("pageshow", onVisibility)
      window.removeEventListener("focus", onVisibility)
      window.removeEventListener("error", onError)
      window.removeEventListener("unhandledrejection", onRejection)
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("online", onVisibility)
      if (onControllerChange) {
        navigator.serviceWorker?.removeEventListener("controllerchange", onControllerChange)
      }
    }
  }, [buildId])

  return null
}
