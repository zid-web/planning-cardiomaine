/**
 * Lignes « garde » et « astreinte », sans dépendance serveur : `lib/equity-tracking.ts`
 * importe le client Supabase serveur et ne peut pas être chargé dans le navigateur.
 */
export const ASTREINTE_ROWS = new Set(["Astreintes ATL Matin", "Astreintes ATL Midi", "Astreintes ATL Nuit"])
export const GARDE_ROWS = new Set(["Garde Matin", "Garde Midi", "Garde Nuit"])
