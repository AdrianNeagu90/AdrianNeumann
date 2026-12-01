// Funcție server (Supabase Edge Function) pentru administrarea utilizatorilor.
// Cheia service_role este disponibilă DOAR aici, pe server – niciodată în frontend.
// Fără dependențe externe: apelează direct API-urile Auth (admin) și REST ale proiectului.

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const ROLES = ['administrator', 'barman', 'bucatarie', 'manager']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

const URL_ = Deno.env.get('SUPABASE_URL')!
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const svc = { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json' }

async function call(path: string, init: RequestInit = {}) {
  const res = await fetch(`${URL_}${path}`, { ...init, headers: { ...svc, ...(init.headers ?? {}) } })
  const text = await res.text()
  let body: unknown = null
  try {
    body = text ? JSON.parse(text) : null
  } catch {
    body = text
  }
  return { ok: res.ok, status: res.status, body: body as Record<string, unknown> & Record<string, unknown>[] }
}

async function audit(callerId: string, callerEmail: string | undefined, action: string, recordId: string, values?: unknown) {
  await call('/rest/v1/audit_logs', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ user_id: callerId, user_email: callerEmail, module: 'Utilizatori', action, table_name: 'profiles', record_id: recordId, new_values: values ?? null }),
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Metodă nepermisă.' }, 405)

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Autentificare necesară.' }, 401)

  // 1) Identitatea apelantului (din tokenul său, verificat de serviciul Auth).
  const me = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: SERVICE, Authorization: `Bearer ${token}` } })
  if (!me.ok) return json({ error: 'Sesiune invalidă.' }, 401)
  const caller = (await me.json()) as { id: string; email?: string }

  // 2) Doar un administrator activ poate continua.
  const role = await call(`/rest/v1/user_roles?select=role&user_id=eq.${caller.id}`)
  const prof = await call(`/rest/v1/profiles?select=active&id=eq.${caller.id}`)
  if (role.body?.[0]?.role !== 'administrator' || prof.body?.[0]?.active !== true) {
    return json({ error: 'Doar administratorii pot gestiona utilizatorii.' }, 403)
  }

  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Cerere invalidă.' }, 400)
  }
  const action = String(body.action ?? '')

  try {
    if (action === 'create') {
      const email = String(body.email ?? '').trim().toLowerCase()
      const password = String(body.password ?? '')
      const fullName = String(body.full_name ?? '').trim()
      const newRole = String(body.role ?? '')
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Adresă de e-mail invalidă.' }, 400)
      if (password.length < 8) return json({ error: 'Parola trebuie să aibă minimum 8 caractere.' }, 400)
      if (!ROLES.includes(newRole)) return json({ error: 'Rol invalid.' }, 400)
      // app_metadata nu poate fi modificat de utilizator – rolul este preluat de triggerul handle_new_user.
      const created = await call('/auth/v1/admin/users', {
        method: 'POST',
        body: JSON.stringify({ email, password, email_confirm: true, app_metadata: { role: newRole, full_name: fullName } }),
      })
      if (!created.ok) {
        const msg = String(created.body?.msg ?? created.body?.message ?? created.body?.error_description ?? 'Eroare la crearea contului.')
        return json({ error: /already|registered|exists/i.test(msg) ? 'Există deja un cont cu această adresă.' : msg }, 400)
      }
      const id = String(created.body.id)
      const p = await call(`/rest/v1/profiles?id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ full_name: fullName }) })
      const r = await call('/rest/v1/user_roles?on_conflict=user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({ user_id: id, role: newRole, assigned_by: caller.id }),
      })
      if (!p.ok || !r.ok) return json({ error: `Contul a fost creat, dar profilul/rolul nu a putut fi salvat: ${String((p.ok ? r : p).body?.message ?? '')}` }, 500)
      await audit(caller.id, caller.email, 'creare_utilizator', id, { email, full_name: fullName, role: newRole })
      return json({ id })
    }

    const userId = String(body.user_id ?? '')
    if (!UUID.test(userId)) return json({ error: 'Utilizator invalid.' }, 400)

    if (action === 'set_active') {
      const active = Boolean(body.active)
      if (!active && userId === caller.id) return json({ error: 'Nu vă puteți dezactiva propriul cont.' }, 400)
      const p = await call(`/rest/v1/profiles?id=eq.${userId}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ active }) })
      if (!p.ok) return json({ error: String(p.body?.message ?? 'Eroare la actualizarea profilului.') }, 400)
      // Contul dezactivat nu se mai poate autentifica; accesul la date este blocat imediat prin RLS (profil inactiv).
      const u = await call(`/auth/v1/admin/users/${userId}`, { method: 'PUT', body: JSON.stringify({ ban_duration: active ? 'none' : '876000h' }) })
      if (!u.ok) return json({ error: String(u.body?.msg ?? 'Eroare la actualizarea contului.') }, 400)
      await audit(caller.id, caller.email, active ? 'activare_utilizator' : 'dezactivare_utilizator', userId)
      return json({ ok: true })
    }

    if (action === 'reset_password') {
      const password = String(body.password ?? '')
      if (password.length < 8) return json({ error: 'Parola trebuie să aibă minimum 8 caractere.' }, 400)
      const u = await call(`/auth/v1/admin/users/${userId}`, { method: 'PUT', body: JSON.stringify({ password }) })
      if (!u.ok) return json({ error: String(u.body?.msg ?? 'Eroare la schimbarea parolei.') }, 400)
      await audit(caller.id, caller.email, 'resetare_parola', userId)
      return json({ ok: true })
    }

    return json({ error: 'Acțiune necunoscută.' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Eroare internă.' }, 500)
  }
})
