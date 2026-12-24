/**
 * Envoi d'un planning PDF, toujours par le serveur de l'appli (`/api/upload-pdf`) : la clé du
 * solveur n'est jamais dans le navigateur.
 */

/** Vercel refuse les requêtes de plus de 4,5 Mo. */
export const MAX_PDF_BYTES = 4 * 1024 * 1024

export type PdfUploadResult = Record<string, unknown>

export async function uploadPlanningPdf(file: File, opts?: { signal?: AbortSignal }): Promise<PdfUploadResult> {
  const formData = new FormData()
  formData.append("file", file, file.name || "planning.pdf")
  const response = await fetch("/api/upload-pdf", { method: "POST", body: formData, signal: opts?.signal })

  const raw = await response.text()
  let payload: (PdfUploadResult & { error?: unknown }) | null = null
  try {
    payload = JSON.parse(raw)
  } catch {
    /* page d'erreur HTML */
  }
  if (response.ok && payload) return payload
  if (typeof payload?.error === "string") throw new Error(payload.error)
  if (response.status === 413) throw new Error("PDF trop volumineux (4 Mo maximum).")
  if (response.status === 504) throw new Error("La lecture du PDF a dépassé 5 minutes. Importez une page à la fois.")
  throw new Error(`Erreur pendant l'import du PDF (${response.status}).`)
}
