"use server"

import { unstable_noStore as noStore } from "next/cache"
import {
  isLeaveQuota,
  LEAVE_BALANCE_DOCTORS,
  LEAVE_QUOTAS_SETTING_KEY,
  parseLeaveQuotas,
  type LeaveQuotas,
} from "@/lib/leave-balance"
import { getCaller } from "@/lib/server-auth"
import { createClient } from "@/lib/supabase/server"

type QuotaResult = { success: true; quotas: LeaveQuotas } | { success: false; error: string }

async function readQuotas(supabase: Awaited<ReturnType<typeof createClient>>): Promise<LeaveQuotas> {
  const { data, error } = await supabase.from("settings").select("value").eq("key", LEAVE_QUOTAS_SETTING_KEY).maybeSingle()
  if (error) throw new Error(error.message)
  return parseLeaveQuotas(data?.value)
}

/** Quotas annuels de congés par praticien. Un échec est signalé, jamais remplacé par une valeur supposée. */
export async function loadLeaveQuotas(): Promise<QuotaResult> {
  noStore()
  try {
    if (!(await getCaller())) return { success: false, error: "Non connecté" }
    return { success: true, quotas: await readQuotas(await createClient()) }
  } catch (error) {
    console.warn("[loadLeaveQuotas]", error)
    return { success: false, error: "Quotas de congés non chargés" }
  }
}

/** Quota d'un praticien (8, 9, ou `null` = à configurer) — admin uniquement. */
export async function saveLeaveQuota(doctor: string, quota: number | null): Promise<QuotaResult> {
  try {
    const caller = await getCaller()
    if (!caller?.isAdmin) return { success: false, error: "Seul un admin peut modifier les quotas de congés" }
    if (!(LEAVE_BALANCE_DOCTORS as readonly string[]).includes(doctor)) return { success: false, error: "Praticien non concerné" }
    if (quota !== null && !isLeaveQuota(quota)) return { success: false, error: "Le quota doit être de 8 ou 9 semaines" }

    const supabase = await createClient()
    const quotas: LeaveQuotas = { ...(await readQuotas(supabase)), [doctor]: quota }
    const { error } = await supabase
      .from("settings")
      .upsert({ key: LEAVE_QUOTAS_SETTING_KEY, value: JSON.stringify(quotas) }, { onConflict: "key" })
    if (error) return { success: false, error: error.message }
    return { success: true, quotas }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : "Erreur inconnue" }
  }
}
