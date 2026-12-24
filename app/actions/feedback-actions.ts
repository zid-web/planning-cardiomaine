"use server"

import { createClient } from "@/lib/supabase/server"

export async function listFeedback(limit = 50) {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { success: false as const, error: "Non authentifié", rows: [] }

  const { data: profile } = await supabase
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .single()
  if (profile?.role !== "admin") {
    return { success: false as const, error: "Admin requis", rows: [] }
  }

  const { data, error } = await supabase
    .from("app_feedback")
    .select("id, rating, feedback, page_url, created_at")
    .order("created_at", { ascending: false })
    .limit(limit)

  if (error) return { success: false as const, error: error.message, rows: [] }
  return { success: true as const, rows: data || [] }
}
