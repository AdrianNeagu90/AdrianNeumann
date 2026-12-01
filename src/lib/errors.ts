// Traducerea erorilor tehnice în mesaje în limba română.
export interface AppErrorLike {
  message?: string
  code?: string
  details?: string | null
  hint?: string | null
  status?: number
}

export class ConflictError extends Error {
  constructor(message = 'Datele au fost modificate între timp de alt utilizator. Valorile au fost reîncărcate; verificați și salvați din nou.') {
    super(message)
    this.name = 'ConflictError'
  }
}

export function isNetworkError(e: unknown): boolean {
  const msg = String((e as AppErrorLike)?.message ?? e ?? '')
  return /Failed to fetch|NetworkError|Load failed|network|ERR_INTERNET|fetch failed|ECONNREFUSED|timeout/i.test(msg)
}

export function toRomanianError(e: unknown): string {
  if (!e) return 'A apărut o eroare necunoscută.'
  if (e instanceof ConflictError) return e.message
  const err = e as AppErrorLike
  const msg = err.message ?? String(e)
  if (isNetworkError(e)) return 'Nu există conexiune la server. Modificările vor fi reîncercate automat.'
  if (/Invalid login credentials/i.test(msg)) return 'E-mail sau parolă incorectă.'
  if (/Email not confirmed/i.test(msg)) return 'Adresa de e-mail nu a fost confirmată.'
  if (/User is banned|banned/i.test(msg)) return 'Contul este dezactivat. Contactați administratorul.'
  if (/JWT expired|invalid JWT|refresh token/i.test(msg)) return 'Sesiunea a expirat. Autentificați-vă din nou.'
  if (/rate limit/i.test(msg)) return 'Prea multe încercări. Așteptați câteva minute.'
  if (err.code === '23505' || /duplicate key/i.test(msg)) {
    if (/products_name_uq/.test(msg)) return 'Există deja un produs cu această denumire.'
    if (/products_code_uq/.test(msg)) return 'Există deja un produs cu acest cod.'
    if (/categories_scope_name_uq/.test(msg)) return 'Există deja o categorie cu această denumire.'
    if (/suppliers_name_uq/.test(msg)) return 'Există deja un furnizor cu această denumire.'
    if (/bar_shifts_single_active/.test(msg)) return 'Există deja o tură activă.'
    return /[ăâîșț]/i.test(msg) ? msg : 'Înregistrarea există deja (duplicat).'
  }
  if (err.code === '23514' || /check constraint/i.test(msg)) {
    if (/>= 0|_check/.test(msg)) return 'Valoare invalidă: cantitățile și prețurile nu pot fi negative.'
  }
  if (err.code === '42501' || /permission denied|row-level security/i.test(msg)) {
    return /[ăâîșț]/i.test(msg) && !/permission denied/i.test(msg) ? msg : 'Nu aveți permisiunea necesară pentru această operațiune.'
  }
  if (err.code === '40001') return msg
  if (err.code === 'PGRST116') return 'Înregistrarea nu a fost găsită sau nu aveți acces la ea.'
  if (/invalid input syntax for type numeric/i.test(msg)) return 'Valoare numerică invalidă.'
  return msg
}
