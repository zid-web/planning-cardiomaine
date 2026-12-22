"use server"

import { createClient } from "@/lib/supabase/server"
import type { ScheduleData } from "@/lib/types"
import { revalidatePath } from "next/cache"
import { diffScheduleCells, type ScheduleSaveSource } from "@/lib/schedule-diff"
import { getCaller } from "@/lib/server-auth"
import { stripRetiredRows } from "@/lib/schedule-utils"

export type SaveScheduleOptions = {
  source?: ScheduleSaveSource
  /** When true (default), also merge this week into the full_schedule blob */
  syncFullBlob?: boolean
}

export async function saveScheduleToDb(
  weekKey: string,
  scheduleData: ScheduleData,
  updatedBy: string,
  options?: SaveScheduleOptions,
) {
  try {
    return await saveScheduleToDbUnsafe(weekKey, scheduleData, updatedBy, options)
  } catch (err) {
    // Ne jamais laisser l'action lever : Next masque le message en production.
    console.error("[app] saveScheduleToDb threw:", err)
    return { data: null, error: err instanceof Error ? err.message : "Erreur serveur inattendue" }
  }
}

async function saveScheduleToDbUnsafe(
  weekKey: string,
  scheduleData: ScheduleData,
  updatedBy: string,
  options?: SaveScheduleOptions,
) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // Action appelable directement (y compris sans session) : personne de non connecté
  // n'écrit dans le planning.
  if (!user) {
    return { data: null, error: "Non authentifié" }
  }

  const source = options?.source || "ui"
  const syncFullBlob = options?.syncFullBlob !== false

  // Load previous week row for diff + version (skip blob key)
  let prev: ScheduleData | null = null
  let prevVersion = 0
  if (weekKey !== "full_schedule") {
    const { data: existing } = await supabase
      .from("schedules")
      .select("schedule_data, version")
      .eq("week_key", weekKey)
      .maybeSingle()
    prev = (existing?.schedule_data as ScheduleData) || null
    prevVersion = typeof existing?.version === "number" ? existing.version : 0
  }

  let { data, error } = await supabase
    .from("schedules")
    .upsert(
      {
        week_key: weekKey,
        schedule_data: weekKey === "full_schedule" ? scheduleData : stripRetiredRows(scheduleData),
        updated_by: updatedBy,
        updated_at: new Date().toISOString(),
        ...(weekKey !== "full_schedule" ? { version: prevVersion + 1 } : {}),
      },
      {
        onConflict: "week_key",
      },
    )
    .select()
    .single()

  // Repli service_role (contourne la sécurité de la base) : réservé aux admins. Avant,
  // n'importe quel appelant refusé par la base passait par ce repli et écrivait quand même.
  if (error && process.env.SUPABASE_SERVICE_ROLE_KEY && (await getCaller())?.isAdmin) {
    try {
      const { createAdminClient } = await import("@/lib/supabase/admin")
      const adminClient = createAdminClient()
      const adminRes = await adminClient
        .from("schedules")
        .upsert(
          {
            week_key: weekKey,
            schedule_data: scheduleData,
            updated_by: updatedBy,
            updated_at: new Date().toISOString(),
            ...(weekKey !== "full_schedule" ? { version: prevVersion + 1 } : {}),
          },
          {
            onConflict: "week_key",
          },
        )
        .select()
        .single()
      if (!adminRes.error) {
        data = adminRes.data
        error = null
      }
    } catch (adminErr) {
      console.error("[app] Admin fallback save failed:", adminErr)
    }
  }

  if (error) {
    console.error("[app] Error saving schedule to Supabase:", error)
    return { data: null, error: error.message }
  }

  // Pas de snapshot d'équité : `doctor_equity_weekly` n'accepte que le service_role (refus RLS
  // à chaque sauvegarde) et doit rester vide — une table remplie partiellement remplacerait le
  // recalcul sur l'historique complet des plannings (calculateEquityPoints) et fausserait l'équité.

  // G2: cell-level history (never for the mega-blob)
  if (weekKey !== "full_schedule") {
    const changes = diffScheduleCells(prev, scheduleData)
    if (changes.length > 0) {
      const rows = changes.map((c) => ({
        week_key: weekKey,
        row_key: c.row_key,
        day_name: c.day_name,
        old_value: c.old_value,
        new_value: c.new_value,
        changed_by: updatedBy,
        changed_by_user_id: user?.id ?? null,
        source,
      }))
      // Chunk large solver diffs
      const chunkSize = 200
      for (let i = 0; i < rows.length; i += chunkSize) {
        const { error: hErr } = await supabase
          .from("schedule_history")
          .insert(rows.slice(i, i + chunkSize))
        if (hErr) {
          console.error("[history] insert failed:", hErr)
        }
      }
    }

    if (syncFullBlob) {
      try {
        // Mise à jour d'une seule semaine dans le blob (SQL) ; repli sur
        // l'ancienne réécriture complète si la fonction n'est pas installée.
        const { error: rpcErr } = await supabase.rpc("schedule_blob_set_week", {
          p_week: weekKey,
          p_data: scheduleData,
        })
        if (rpcErr) {
          const full = ((await loadFullScheduleFromDb()) as Record<string, unknown>) || {}
          await saveFullScheduleToDb({ ...full, [weekKey]: scheduleData })
        }
      } catch (blobErr) {
        console.error("[app] full_schedule sync failed:", blobErr)
      }
    }
  }

  revalidatePath("/")
  revalidatePath("/protected/planning")
  return { data, error: null }
}

export async function getScheduleFromDb(weekKey: string) {
  const supabase = await createClient()

  const { data, error } = await supabase.from("schedules").select("*").eq("week_key", weekKey).single()

  if (error && error.code !== "PGRST116") {
    console.error("[app] Error fetching schedule from Supabase:", error)
    return null
  }

  return data
}

export async function getAllSchedulesFromDb() {
  const supabase = await createClient()

  const { data, error } = await supabase.from("schedules").select("*").order("week_key", { ascending: true })

  if (error) {
    console.error("[app] Error fetching all schedules from Supabase:", error)
    return []
  }

  return data || []
}

export async function saveFullScheduleToDb(fullSchedule: Record<string, unknown>) {
  if (!(await getCaller())?.isAdmin) throw new Error("Droits administrateur requis")
  const supabase = await createClient()

  const scheduleKey = "full_schedule"

  const { data, error } = await supabase
    .from("schedules")
    .upsert(
      {
        week_key: scheduleKey,
        schedule_data: fullSchedule,
        updated_at: new Date().toISOString(),
      },
      {
        onConflict: "week_key",
      },
    )
    .select()
    .single()

  if (error) {
    console.error("[app] Error saving full schedule to Supabase:", error)
    throw new Error(`Failed to save full schedule: ${error.message}`)
  }

  revalidatePath("/")
  return data
}

/**
 * Charge le planning : blob `full_schedule` comme base, puis les lignes
 * semaine (`YYYY-Www`) écrasent le blob (source de vérité).
 */
export async function loadFullScheduleFromDb() {
  const supabase = await createClient()

  // Lignes semaine uniquement (source de vérité) : le blob `full_schedule`
  // duplique toutes les semaines et doublait le volume téléchargé.
  const { data: rows, error } = await supabase
    .from("schedules")
    .select("week_key, schedule_data")
    .neq("week_key", "full_schedule")

  if (error) {
    console.error("[app] Load error:", error)
    return null
  }

  const assembled: Record<string, unknown> = {}

  // Semaines présentes seulement dans le blob (héritage) : fonction SQL dédiée
  // (migration 20261009000000) ; repli sur la lecture complète du blob tant
  // qu'elle n'est pas installée.
  const legacy = await supabase.rpc("schedule_blob_only_weeks")
  if (!legacy.error) {
    for (const r of (legacy.data as Array<{ week_key: string; schedule_data: unknown }>) || []) {
      assembled[r.week_key] = r.schedule_data
    }
  } else {
    const { data: blobRow } = await supabase
      .from("schedules")
      .select("schedule_data")
      .eq("week_key", "full_schedule")
      .maybeSingle()
    if (blobRow?.schedule_data && typeof blobRow.schedule_data === "object") {
      Object.assign(assembled, blobRow.schedule_data as Record<string, unknown>)
    }
  }

  if (!rows?.length && Object.keys(assembled).length === 0) return null

  for (const row of rows || []) {
    assembled[row.week_key] = row.schedule_data
  }

  return assembled
}

export type ScheduleHistoryRow = {
  id: string
  week_key: string
  row_key: string
  day_name: string
  old_value: string[]
  new_value: string[]
  changed_by: string | null
  source: string | null
  changed_at: string
}

/** Admin-only history for a week (RLS also enforces is_admin). */
export async function getScheduleHistory(weekKey: string, limit = 50) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { success: false as const, error: "Non authentifié", rows: [] as ScheduleHistoryRow[] }

  const { data: profile } = await supabase.from("profiles").select("role").eq("id", user.id).single()
  if (profile?.role !== "admin") {
    return { success: false as const, error: "Admin requis", rows: [] as ScheduleHistoryRow[] }
  }

  const { data, error } = await supabase
    .from("schedule_history")
    .select("id, week_key, row_key, day_name, old_value, new_value, changed_by, source, changed_at")
    .eq("week_key", weekKey)
    .order("changed_at", { ascending: false })
    .limit(limit)

  if (error) {
    return { success: false as const, error: error.message, rows: [] as ScheduleHistoryRow[] }
  }

  return { success: true as const, rows: (data || []) as ScheduleHistoryRow[] }
}
