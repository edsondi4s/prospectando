import { Button, type ButtonProps } from "@leadstudio/ui/button"

/** Logout via POST — evita CSRF por GET e pré-carregamento de links. */
export function SignOutButton({
  label = "Sair",
  variant = "ghost",
  className,
}: {
  label?: string
  variant?: ButtonProps["variant"]
  className?: string
}) {
  return (
    <form action="/auth/signout" method="post" className="inline">
      <Button type="submit" variant={variant} size="sm" className={className}>
        {label}
      </Button>
    </form>
  )
}
