/**
 * Appels au solveur (Render), côté serveur uniquement : un seul endroit pour l'adresse, la clé,
 * les délais, les nouvelles tentatives et les messages d'erreur.
 */

export const SOLVER_URL = (
  process.env.GUARD_API_BASE_URL ||
  process.env.GUARD_API_URL ||
  "https://guard-api-cardiomaine.onrender.com"
).replace(/\/$/, "")

export type SolverResult<T> =
  | { ok: true; data: T; status: number }
  | { ok: false; error: string; status: number; retryable: boolean }

export type SolverCallOptions = {
  /** Durée totale autorisée, nouvelles tentatives comprises (les fonctions Vercel s'arrêtent à 300 s). */
  budgetMs?: number
  /** Attentes entre tentatives ; leur nombre fixe celui des nouvelles tentatives. */
  retryDelaysMs?: number[]
  fetchImpl?: typeof fetch
}

/** Render redémarre ou s'éveille : réessayer a un sens. Les autres erreurs se répéteraient. */
const isTransient = (status: number) => status === 502 || status === 503 || status === 504

function upstreamDetail(raw: string): string | null {
  try {
    const data = JSON.parse(raw) as { detail?: unknown; error?: unknown; message?: unknown }
    const detail = data?.detail ?? data?.error ?? data?.message
    if (typeof detail === "string") return detail.slice(0, 600)
    if (Array.isArray(detail)) {
      return detail
        .map((d) => {
          if (typeof d === "string") return d
          const item = d as { msg?: unknown; loc?: unknown[] }
          return [Array.isArray(item?.loc) ? item.loc.slice(1).join(".") : "", String(item?.msg ?? "")]
            .filter(Boolean)
            .join(" : ")
        })
        .join(" ; ")
        .slice(0, 600)
    }
  } catch {
    /* page HTML de Render ou réponse vide : jamais montrée telle quelle */
  }
  return null
}

export function solverErrorMessage(status: number, raw: string): string {
  if (status === 401 || status === 403) {
    return "Le solveur refuse la clé de l'appli : GUARD_API_KEY doit être identique dans Vercel et dans Render."
  }
  const detail = upstreamDetail(raw)
  if (detail) return detail
  if (isTransient(status)) return "Le solveur est en cours de démarrage ou surchargé. Réessayez dans une minute."
  if (status === 413) return "Fichier trop volumineux pour le solveur."
  return `Le solveur a répondu par une erreur (${status}).`
}

export async function callSolver<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown> | FormData,
  { budgetMs = 240_000, retryDelaysMs = [4_000, 15_000], fetchImpl = fetch }: SolverCallOptions = {},
): Promise<SolverResult<T>> {
  const deadline = Date.now() + budgetMs
  const key = process.env.GUARD_API_KEY
  const isForm = body instanceof FormData
  const headers: Record<string, string> = {
    ...(isForm ? {} : { "Content-Type": "application/json" }),
    ...(key ? { "X-API-Key": key } : {}),
  }

  for (let attempt = 0; ; attempt++) {
    let failure: Extract<SolverResult<T>, { ok: false }>
    try {
      const response = await fetchImpl(`${SOLVER_URL}${path}`, {
        method: "POST",
        headers,
        body: isForm ? body : JSON.stringify(body),
        cache: "no-store",
        signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
      })
      // Corps lu une seule fois : json() puis text() échouait sur une page d'erreur HTML.
      const raw = await response.text()
      if (response.ok) {
        try {
          return { ok: true, data: JSON.parse(raw) as T, status: response.status }
        } catch {
          return { ok: false, error: "Réponse illisible du solveur.", status: 502, retryable: true }
        }
      }
      console.error(`[solver] ${path} → ${response.status}`, raw.slice(0, 300))
      failure = {
        ok: false,
        error: solverErrorMessage(response.status, raw),
        status: response.status,
        retryable: isTransient(response.status),
      }
    } catch (err) {
      const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError")
      console.error(`[solver] ${path} injoignable`, err)
      if (timedOut) {
        return { ok: false, error: "Le solveur n'a pas répondu à temps. Réessayez.", status: 504, retryable: true }
      }
      failure = {
        ok: false,
        error: "Solveur injoignable (serveur Render arrêté ou réseau coupé). Réessayez dans une minute.",
        status: 502,
        retryable: true,
      }
    }

    const wait = retryDelaysMs[attempt]
    if (!failure.retryable || wait === undefined || Date.now() + wait >= deadline) return failure
    await new Promise((resolve) => setTimeout(resolve, wait))
  }
}

/** Le solveur a répondu, mais sans aucune affectation : règles contradictoires ou manque de temps. */
export function solverFoundNothing(data: { assignments?: unknown[]; solve_status?: string; warnings?: unknown[] }): boolean {
  if (data.solve_status) return data.solve_status !== "OPTIMAL" && data.solve_status !== "FEASIBLE"
  return !data.assignments?.length && Boolean(data.warnings?.some((w) => /aucune solution trouvée/i.test(String(w))))
}
