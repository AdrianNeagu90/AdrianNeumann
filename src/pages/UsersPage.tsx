import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { KeyRound, Plus, UserCheck, UserX } from 'lucide-react'
import { PageHeader, Loading, ErrorState } from '@/components/common/Page'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { ConfirmDialog } from '@/components/common/Dialogs'
import { useAuth } from '@/hooks/useAuth'
import { supabase } from '@/lib/supabase'
import { formatDateTime } from '@/lib/format'
import { ROLE_LABELS, type AppRole, type Profile } from '@/lib/types'
import { toRomanianError } from '@/lib/errors'

type UserRow = Profile & { role: AppRole | null; role_id: string | null }

async function adminCall(body: Record<string, unknown>) {
  const { data, error } = await supabase.functions.invoke('admin-users', { body })
  if (error) {
    let msg = error.message
    try {
      const ctx = (error as { context?: Response }).context
      if (ctx) msg = ((await ctx.json()) as { error?: string }).error ?? msg
    } catch {
      /* ignorat */
    }
    throw new Error(msg)
  }
  return data
}

export default function UsersPage() {
  const { profile } = useAuth()
  const qc = useQueryClient()
  const users = useQuery({
    queryKey: ['users'],
    queryFn: async () => {
      const [{ data: p, error: e1 }, { data: r, error: e2 }] = await Promise.all([
        supabase.from('profiles').select('*').order('full_name'),
        supabase.from('user_roles').select('id, user_id, role'),
      ])
      if (e1) throw e1
      if (e2) throw e2
      return (p as Profile[]).map((x) => {
        const role = (r ?? []).find((y) => y.user_id === x.id)
        return { ...x, role: (role?.role as AppRole) ?? null, role_id: role?.id ?? null }
      }) as UserRow[]
    },
  })
  const [create, setCreate] = useState(false)
  const [form, setForm] = useState({ email: '', full_name: '', password: '', role: 'barman' as AppRole })
  const [pwd, setPwd] = useState<{ user: UserRow; password: string } | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['users'] })

  const changeRole = async (u: UserRow, role: AppRole) => {
    const res = u.role_id ? await supabase.from('user_roles').update({ role, assigned_by: profile?.id }).eq('id', u.role_id) : await supabase.from('user_roles').insert({ user_id: u.id, role, assigned_by: profile?.id })
    if (res.error) return toast.error(toRomanianError(res.error))
    toast.success(`Rolul utilizatorului ${u.full_name || u.email} a fost schimbat în ${ROLE_LABELS[role]}.`)
    await refresh()
  }

  if (users.isLoading) return <Loading />
  if (users.error) return <ErrorState error={users.error} />
  return (
    <div>
      <PageHeader title="Utilizatori" description="Conturile sunt create de administrator. Permisiunile sunt impuse în baza de date (RLS) pentru fiecare rol."
        actions={<Button onClick={() => setCreate(true)} data-testid="add-user"><Plus /> Utilizator nou</Button>} />
      <div className="mb-4 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
        {(Object.keys(ROLE_LABELS) as AppRole[]).map((r) => (
          <div key={r} className="rounded-lg border bg-card p-3">
            <p className="font-semibold">{ROLE_LABELS[r]}</p>
            <p className="mt-1 text-muted-foreground">
              {r === 'administrator' && 'Acces complet: produse, prețuri, inventare, redeschideri, rapoarte, utilizatori, audit, backup.'}
              {r === 'barman' && 'Doar tura curentă: deschidere, intrări, ieșiri, protocol, stoc final, închidere.'}
              {r === 'bucatarie' && 'Inventarul bucătăriei: cantități, ciorne, trimitere. Fără prețuri, fără bar.'}
              {r === 'manager' && 'Vizualizare module, rapoarte financiare și export. Fără modificări.'}
            </p>
          </div>
        ))}
      </div>
      <div className="rounded-xl border bg-card">
        <Table>
          <TableHeader><TableRow><TableHead>Nume</TableHead><TableHead>E-mail</TableHead><TableHead>Rol</TableHead><TableHead>Status</TableHead><TableHead>Creat</TableHead><TableHead className="text-right">Acțiuni</TableHead></TableRow></TableHeader>
          <TableBody>
            {(users.data ?? []).map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.full_name}{u.id === profile?.id && <span className="ml-2 text-xs text-muted-foreground">(dvs.)</span>}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell>
                  <Select value={u.role ?? undefined} onValueChange={(v) => void changeRole(u, v as AppRole)}>
                    <SelectTrigger className="h-8 w-48"><SelectValue placeholder="Fără rol" /></SelectTrigger>
                    <SelectContent>{(Object.keys(ROLE_LABELS) as AppRole[]).map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}</SelectContent>
                  </Select>
                </TableCell>
                <TableCell>{u.active ? <Badge variant="success">Activ</Badge> : <Badge variant="secondary">Dezactivat</Badge>}</TableCell>
                <TableCell className="text-xs text-muted-foreground">{formatDateTime(u.created_at)}</TableCell>
                <TableCell className="whitespace-nowrap text-right">
                  <Button size="sm" variant="ghost" onClick={() => setPwd({ user: u, password: '' })}><KeyRound /> Parolă</Button>
                  {u.id !== profile?.id && (
                    <Button size="sm" variant="ghost" onClick={async () => {
                      try { await adminCall({ action: 'set_active', user_id: u.id, active: !u.active }); toast.success(u.active ? 'Cont dezactivat.' : 'Cont activat.'); await refresh() } catch (e) { toast.error(toRomanianError(e)) }
                    }}>{u.active ? <><UserX /> Dezactivează</> : <><UserCheck /> Activează</>}</Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ConfirmDialog open={create} onOpenChange={setCreate} title="Utilizator nou" confirmLabel="Creează contul"
        confirmDisabled={!form.email || form.password.length < 8 || !form.full_name.trim()}
        onConfirm={async () => {
          try {
            await adminCall({ action: 'create', ...form })
            toast.success('Contul a fost creat. Comunicați parola utilizatorului în mod securizat.')
            setCreate(false)
            setForm({ email: '', full_name: '', password: '', role: 'barman' })
            await refresh()
          } catch (e) { toast.error(toRomanianError(e)) }
        }}>
        <div className="grid gap-3">
          <div className="grid gap-1.5"><Label htmlFor="u-name">Nume complet</Label><Input id="u-name" value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="u-email">E-mail</Label><Input id="u-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          <div className="grid gap-1.5"><Label htmlFor="u-pass">Parolă inițială (min. 8 caractere)</Label><Input id="u-pass" type="text" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} autoComplete="new-password" /></div>
          <div className="grid gap-1.5"><Label>Rol</Label>
            <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as AppRole })}><SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>{(Object.keys(ROLE_LABELS) as AppRole[]).map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}</SelectContent></Select>
          </div>
        </div>
      </ConfirmDialog>
      <ConfirmDialog open={!!pwd} onOpenChange={(o) => !o && setPwd(null)} title={`Resetare parolă – ${pwd?.user.full_name ?? ''}`} confirmLabel="Setează parola" confirmDisabled={(pwd?.password.length ?? 0) < 8}
        onConfirm={async () => {
          try { await adminCall({ action: 'reset_password', user_id: pwd!.user.id, password: pwd!.password }); toast.success('Parola a fost schimbată.'); setPwd(null) } catch (e) { toast.error(toRomanianError(e)) }
        }}>
        <div className="grid gap-1.5"><Label htmlFor="u-newpass">Parolă nouă (min. 8 caractere)</Label><Input id="u-newpass" value={pwd?.password ?? ''} onChange={(e) => setPwd((p) => (p ? { ...p, password: e.target.value } : p))} autoComplete="new-password" /></div>
      </ConfirmDialog>
    </div>
  )
}
