/**
 * Compteur global des opérations en cours (enregistrement du planning,
 * génération solveur…). La mise à jour automatique de l'app
 * (`components/app-update-watcher.tsx`) attend qu'il retombe à zéro avant de
 * recharger, pour ne jamais couper une sauvegarde ou une génération.
 */
let inFlight = 0

export function isAppBusy(): boolean {
  return inFlight > 0
}

/** Marque l'app occupée le temps de la promesse. */
export function trackBusy<T>(promise: Promise<T>): Promise<T> {
  inFlight++
  return promise.finally(() => {
    inFlight = Math.max(0, inFlight - 1)
  })
}
