import type { Metadata } from "next"
import { getMyProfile } from "@/lib/profile"
import { ProfileForm } from "./profile-form"

export const metadata: Metadata = { title: "Perfil" }

export default async function ProfilePage() {
  const profile = await getMyProfile()
  if (!profile) return null
  return (
    <ProfileForm
      email={profile.email}
      defaults={{ fullName: profile.full_name ?? "" }}
    />
  )
}
