import { Alert } from "@leadstudio/ui/alert"

export function FormError({ message }: { message?: string | null | undefined }) {
  if (!message) return null
  return <Alert tone="danger">{message}</Alert>
}
