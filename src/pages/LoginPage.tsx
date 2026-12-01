import { useState } from 'react'
import { Navigate, useLocation, useNavigate } from 'react-router-dom'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/hooks/useAuth'
import { toRomanianError } from '@/lib/errors'
import { homePathFor } from '@/lib/permissions'

export default function LoginPage() {
  const { signIn, session, role, loading } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()
  const loc = useLocation() as { state?: { from?: string } }

  if (!loading && session && role) return <Navigate to={loc.state?.from ?? homePathFor(role)} replace />

  return (
    <div className="grid min-h-dvh lg:grid-cols-2">
      <div className="relative hidden flex-col justify-between bg-sidebar p-10 text-sidebar-foreground lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-sidebar-active font-serif text-2xl font-bold text-sidebar-accent">N</div>
          <span className="font-serif text-2xl font-semibold text-white">Nord Bistro</span>
        </div>
        <div>
          <p className="font-serif text-4xl font-semibold leading-tight text-white">Gestiune Stocuri</p>
          <p className="mt-3 max-w-md text-sidebar-muted">Inventar bar, ture și bucătărie – sincronizat în timp real pe toate dispozitivele restaurantului.</p>
        </div>
        <p className="text-xs text-sidebar-muted">© Nord Bistro</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <form
          className="w-full max-w-sm space-y-5"
          onSubmit={async (e) => {
            e.preventDefault()
            setBusy(true)
            setError(null)
            try {
              await signIn(email, password)
              navigate('/', { replace: true })
            } catch (err) {
              setError(toRomanianError(err))
            } finally {
              setBusy(false)
            }
          }}
        >
          <div className="lg:hidden">
            <p className="font-serif text-3xl font-semibold">Nord Bistro</p>
            <p className="text-sm text-muted-foreground">Gestiune Stocuri</p>
          </div>
          <div>
            <h1 className="text-xl font-semibold">Autentificare</h1>
            <p className="text-sm text-muted-foreground">Introduceți datele contului primit de la administrator.</p>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="email">E-mail</Label>
            <Input id="email" type="email" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} className="h-11" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="password">Parolă</Label>
            <Input id="password" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="h-11" />
          </div>
          {error && <p className="rounded-md bg-danger-bg px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}
          <Button type="submit" className="h-11 w-full" disabled={busy}>
            {busy && <Loader2 className="animate-spin" />} Intră în cont
          </Button>
        </form>
      </div>
    </div>
  )
}
