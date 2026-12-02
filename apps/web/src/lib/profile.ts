import "server-only"

import { cache } from "react"
import { getCurrentUser } from "./auth"
import { createClient } from "./supabase/server"

export const getMyProfile = cache(async () => {
  const user = await getCurrentUser()
  if (!user) return null
  const supabase = await createClient()
  const { data } = await supabase.from("profiles").select("id, email, full_name, locale, avatar_path").eq("id", user.id).single()
  return data
})
