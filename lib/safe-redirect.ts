/**
 * Chemin interne sûr pour une redirection après connexion.
 * `${origin}${next}` avec next = « @site.com » ou « .site.com » envoyait vers un autre site.
 */
export function safeInternalPath(next: string | null | undefined, fallback = "/"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || /[\\\u0000-\u001f]/.test(next)) return fallback
  try {
    const base = "https://interne.invalid"
    const url = new URL(next, base)
    return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : fallback
  } catch {
    return fallback
  }
}
