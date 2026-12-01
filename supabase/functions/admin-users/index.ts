// Funcție server (Supabase Edge Function) pentru administrarea utilizatorilor.
// Cheia service_role este disponibilă DOAR aici, pe server – niciodată în frontend.
import { createClient } from 'npm:@supabase/supabase-js@2.75.1'

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const ROLES = ['administrator', 'barman', 'bucatarie', 'manager']

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'Metodă nepermisă.' }, 405)

  const url = Deno.env.get('SUPABASE_URL')!
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const authHeader = req.headers.get('Authorization') ?? ''
  const token = authHeader.replace(/^Bearer\s+/i, '')
  if (!token) return json({ error: 'Autentificare necesară.' }, 401)

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
  const { data: caller, error: callerErr } = await admin.auth.getUser(token)
  if (callerErr || !caller.user) return json({ error: 'Sesiune invalidă.' }, 401)
  const { data: roleRow } = await admin.from('user_roles').select('role').eq('user_id', caller.user.id).maybeSingle()
  const { data: callerProfile } = await admin.from('profiles').select('active').eq('id', caller.user.id).maybeSingle()
  if (roleRow?.role !== 'administrator' || !callerProfile?.active) return json({ error: 'Doar administratorii pot gestiona utilizatorii.' }, 403)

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
      const role = String(body.role ?? '')
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Adresă de e-mail invalidă.' }, 400)
      if (password.length < 8) return json({ error: 'Parola trebuie să aibă minimum 8 caractere.' }, 400)
      if (!ROLES.includes(role)) return json({ error: 'Rol invalid.' }, 400)
      const { data, error } = await admin.auth.admin.createUser({
        email, password, email_confirm: true,
        // app_metadata nu poate fi modificat de utilizator – rolul este preluat de triggerul handle_new_user.
        app_metadata: { role, full_name: fullName },
      })
      if (error) return json({ error: /already/i.test(error.message) ? 'Există deja un cont cu această adresă.' : error.message }, 400)
      await admin.from('profiles').update({ full_name: fullName }).eq('id', data.user.id)
      await admin.from('user_roles').upsert({ user_id: data.user.id, role, assigned_by: caller.user.id }, { onConflict: 'user_id' })
      await admin.from('audit_logs').insert({ user_id: caller.user.id, user_email: caller.user.email, module: 'Utilizatori', action: 'creare_utilizator', table_name: 'profiles', record_id: data.user.id, new_values: { email, full_name: fullName, role } })
      return json({ id: data.user.id })
    }

    const userId = String(body.user_id ?? '')
    if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ error: 'Utilizator invalid.' }, 400)

    if (action === 'set_active') {
      const active = Boolean(body.active)
      if (!active && userId === caller.user.id) return json({ error: 'Nu vă puteți dezactiva propriul cont.' }, 400)
      const { error: pErr } = await admin.from('profiles').update({ active }).eq('id', userId)
      if (pErr) return json({ error: pErr.message }, 400)
      // Contul dezactivat nu se mai poate autentifica; accesul la date este blocat imediat prin RLS (profil inactiv).
      const { error } = await admin.auth.admin.updateUserById(userId, { ban_duration: active ? 'none' : '876000h' })
      if (error) return json({ error: error.message }, 400)
      await admin.from('audit_logs').insert({ user_id: caller.user.id, user_email: caller.user.email, module: 'Utilizatori', action: active ? 'activare_utilizator' : 'dezactivare_utilizator', table_name: 'profiles', record_id: userId })
      return json({ ok: true })
    }

    if (action === 'reset_password') {
      const password = String(body.password ?? '')
      if (password.length < 8) return json({ error: 'Parola trebuie să aibă minimum 8 caractere.' }, 400)
      const { error } = await admin.auth.admin.updateUserById(userId, { password })
      if (error) return json({ error: error.message }, 400)
      await admin.from('audit_logs').insert({ user_id: caller.user.id, user_email: caller.user.email, module: 'Utilizatori', action: 'resetare_parola', table_name: 'profiles', record_id: userId })
      return json({ ok: true })
    }

    return json({ error: 'Acțiune necunoscută.' }, 400)
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : 'Eroare internă.' }, 500)
  }
})
