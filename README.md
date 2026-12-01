# Nord Bistro – Gestiune Stocuri

Aplicație web (PWA) pentru gestiunea stocurilor restaurantului Nord Bistro: inventarul general al barului, inventarul pe ture al barmanilor, inventarul lunar al bucătăriei, nomenclator central, rapoarte, jurnal de audit, importuri/exporturi Excel și PDF, copii de siguranță.

Interfața este integral în limba română (RON / lei, fus orar Europe/Bucharest, format DD.MM.YYYY, virgulă zecimală, diacritice).

- [Arhitectură](#arhitectură)
- [Instalare locală](#instalare-locală)
- [Configurare Supabase (producție)](#configurare-supabase-producție)
- [Contul de administrator](#contul-de-administrator)
- [Publicare frontend (Vercel / Cloudflare Pages)](#publicare-frontend)
- [Backup](#backup)
- [Teste](#teste)
- [Reguli de business](#reguli-de-business)
- [Limitări cunoscute](#limitări-cunoscute)

---

## Arhitectură

| Strat | Tehnologie |
|---|---|
| Frontend | React 19 + TypeScript, Vite, Tailwind CSS 4, componente Shadcn UI (Radix) |
| Date | Supabase PostgreSQL (sursa unică de adevăr), Row Level Security |
| Autentificare | Supabase Auth (e-mail + parolă, conturi create de administrator) |
| Sincronizare | Supabase Realtime (`postgres_changes`, filtrat de RLS) |
| Funcție server | Supabase Edge Function `admin-users` (singurul loc unde se folosește cheia service_role) |
| Export / import | ExcelJS, jsPDF + AutoTable (font Liberation Sans încorporat pentru diacritice) |
| Offline | PWA (service worker Workbox) + coadă locală IndexedDB doar pentru modificările neconfirmate |

Totul funcționează pe planurile gratuite Supabase + Vercel / Cloudflare Pages. Nu există API-uri plătite.

### Sursa de adevăr pentru fiecare modul

| Modul | Tabele | Sursă de adevăr |
|---|---|---|
| Nomenclator | `products`, `categories`, `suppliers`, `price_history` | Un singur rând per produs, folosit de toate modulele (departament Bar / Bucătărie / Ambele). Fără ștergeri fizice – doar arhivare. |
| Bar – Stoc general | `bar_inventory_sessions`, `bar_inventory_items` | Instantanee zilnice. Stoc final = Stoc inițial + Intrări − Ieșiri − Protocol (coloană generată în PostgreSQL). |
| Bar – Stoc pe ture | `bar_shifts`, `bar_shift_items` | Stocul fizic numărat la finalul turei. Cantitate vândută = Stoc început + Intrări − Stoc final − Protocol − Ieșiri fără vânzare (coloană generată). |
| Bucătărie | `kitchen_inventory_sessions`, `kitchen_inventory_items` | Inventar lunar; Valoare = Stoc faptic × Preț / Cantitate ambalaj. |
| Registru mișcări | `stock_movements`, `stock_locations` | Derivat la finalizare/închidere; o singură înregistrare per sursă + produs + tip (constrângere unică) – imposibil de dublat scăderile. Fiecare modul are propria locație (`BAR_GENERAL`, `BAR_TURE`, `BUCATARIE`). |

**Fără dublă numărare:** ambele module de bar descriu același stoc fizic. Panoul principal folosește o singură sursă pentru valoarea stocului bar și una pentru vânzări, configurabile în *Setări* (implicit: ultima tură închisă). Fiecare indicator afișează sursa folosită.

**Prețuri istorice:** fiecare linie de inventar păstrează instantaneul prețurilor (achiziție, ambalaj, vânzare, porție). La prima finalizare/închidere se salvează prețurile valabile în acel moment; modificările ulterioare din nomenclator nu afectează istoricul.

### Integritate în baza de date (nu doar în interfață)

- Calculele financiare și de stoc sunt **coloane generate** PostgreSQL (`NUMERIC`).
- Finalizarea, închiderea, redeschiderea, reconcilierea, importurile și restaurarea sunt **funcții RPC tranzacționale** (`security definer`, cu verificarea rolului la început).
- **Triggere**: blocarea liniilor din inventarele finalizate / turele închise, interzicerea modificării prețurilor de către non-administratori, corecția stocului de început doar cu motiv, versiune incrementată la fiecare modificare (detectarea conflictelor), istoric prețuri, audit automat.
- **RLS** pe toate tabelele; rolul anonim nu are niciun acces.
- **Audit imuabil**: triggere care refuză `UPDATE`, `DELETE`, `TRUNCATE` pe `audit_logs`.

### Structura proiectului

```
supabase/
  migrations/             migrări SQL non-distructive (re-rulabile)
  functions/admin-users/  funcție server pentru crearea / dezactivarea conturilor
  seed.sql                DOAR pentru dezvoltare locală (conturi demo)
src/
  lib/                    calcule, formatare RO, sincronizare, coadă offline, import/export
  hooks/                  autentificare, salvare automată, realtime, avertizare modificări nesalvate
  components/             UI (shadcn), dialoguri, import, export
  pages/                  modulele aplicației
tests/db/                 teste SQL (RLS, calcule, fluxuri, import, backup, migrări)
e2e/                      teste Playwright end-to-end
```

---

## Instalare locală

Cerințe: Node.js 22+, Docker (pentru Supabase local), `psql` (pentru testele de bază de date).

```bash
npm ci
npm run db:start            # pornește Supabase local (Postgres, Auth, Realtime, Edge Runtime)
npm run db:reset            # aplică migrările + seed-ul de dezvoltare
cp .env.example .env.local  # completați URL-ul și cheia PUBLISHABLE afișate de `supabase status`
npx supabase functions serve --no-verify-jwt   # (alt terminal) funcția admin-users
npm run dev                 # http://localhost:5173
```

Conturi demo create de `supabase/seed.sql` (doar local, parola `NordBistro2026!`):

| E-mail | Rol |
|---|---|
| admin@nordbistro.local | Administrator |
| barman@nordbistro.local | Barman |
| bucatar@nordbistro.local | Personal bucătărie |
| manager@nordbistro.local | Manager |

Seed-ul local conține și câteva produse de bar generice, **fără prețuri și fără cantități**. Migrarea `…700_reference_data.sql` conține categoriile implicite și catalogul inițial al bucătăriei (45 de produse), de asemenea fără prețuri sau cantități.

---

## Configurare Supabase (producție)

1. Creați un proiect gratuit pe [supabase.com](https://supabase.com) (regiune recomandată: Frankfurt `eu-central-1`).
2. **Auth → Sign In / Providers**: lăsați *Email* activ, **dezactivați „Allow new users to sign up”** (conturile se creează doar de administrator). Opțional dezactivați „Confirm email”, deoarece conturile sunt create confirmate.
3. **Auth → URL Configuration**: setați *Site URL* la adresa frontend-ului (ex. `https://nordbistro.vercel.app`).
4. Aplicați migrările:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref-proiect>
   npx supabase db push          # aplică supabase/migrations/*.sql (NU rulează seed.sql)
   ```
5. Publicați funcția server:
   ```bash
   npx supabase functions deploy admin-users
   ```
   `SUPABASE_URL` și `SUPABASE_SERVICE_ROLE_KEY` sunt furnizate automat funcției de Supabase. Cheia service_role nu apare niciodată în frontend.
6. **Database → Publications**: migrarea adaugă automat tabelele în publicația `supabase_realtime`; verificați că Realtime este activ pentru proiect.
7. **Data API**: dacă proiectul nu expune automat tabelele noi, acordați acces rolului `authenticated` (migrarea `…300_rls_policies.sql` face deja `GRANT` explicit; RLS este activ pe toate tabelele).
8. Copiați *Project URL* și cheia **publishable / anon** în variabilele frontend-ului (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`).

### Actualizări ulterioare

Migrările sunt non-distructive și re-rulabile (`create … if not exists`, `create or replace`, inserări cu `on conflict do nothing`). O actualizare a aplicației nu șterge și nu resetează date. Orice migrare viitoare care ar modifica date existente trebuie aprobată explicit înainte de `db push`. Înainte de orice `db push`, descărcați un backup (vezi mai jos).

---

## Contul de administrator

**Primul utilizator creat devine automat Administrator** (trigger `handle_new_user`).

1. Supabase Dashboard → **Authentication → Users → Add user → Create new user**: e-mail + parolă, bifați *Auto Confirm User*.
2. Autentificați-vă în aplicație cu acest cont. Meniul complet (inclusiv *Utilizatori*) este disponibil.
3. Din *Utilizatori → Utilizator nou* creați conturile pentru barmani, bucătărie și manageri (funcția `admin-users`).

Alternativ (SQL Editor), pentru a promova un cont existent:
```sql
insert into public.user_roles (user_id, role)
select id, 'administrator' from auth.users where email = 'adresa@exemplu.ro'
on conflict (user_id) do update set role = excluded.role;
```

Ultimul administrator activ nu poate fi retrogradat sau dezactivat (protecție în baza de date).

---

## Publicare frontend

Build: `npm run build` → directorul `dist/`.

### Vercel
1. Importați depozitul GitHub în Vercel (framework detectat: Vite).
2. *Settings → Environment Variables*: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (Production + Preview).
3. `vercel.json` conține deja rescrierea SPA și antetele de cache/securitate.

### Cloudflare Pages
1. *Create project → Connect to Git*; build command `npm run build`, output `dist`.
2. Variabile de mediu ca mai sus; `NODE_VERSION=22`.
3. `public/_redirects` și `public/_headers` sunt incluse.

### Instalare ca aplicație (PWA)
- **Android / Chrome / Edge (Windows, macOS)**: meniul browserului → *Instalează aplicația*.
- **iOS / iPadOS (Safari)**: *Partajare → Adaugă pe ecranul principal*.

La publicarea unei versiuni noi, utilizatorii văd mesajul „Este disponibilă o versiune nouă”; actualizarea nu afectează datele (acestea se află în baza de date centrală).

---

## Backup

Nu presupuneți că planul Supabase include backup automat (planul gratuit nu oferă restaurare la un moment dat).

1. **Din aplicație** (*Backup și restaurare*, doar administrator):
   - *Descarcă backup* – JSON complet (toate tabelele, inclusiv auditul);
   - *Descarcă și stochează pe server* – păstrează și o copie în tabela `backups`;
   - *Export Excel* – produse, inventare bar, ture, bucătărie, istoric prețuri;
   - *Restaurare* – validare structură, previzualizare număr de înregistrări, confirmare prin tastarea cuvântului `RESTAURARE`; **înainte de înlocuire se creează automat o copie** (descărcată în browser și stocată pe server). Utilizatorii și jurnalul de audit nu sunt modificați; restaurarea este înregistrată în audit.
2. **Procedură recomandată (gratuită)**: zilnic sau după fiecare inventar descărcați backupul JSON într-un folder sincronizat (Google Drive / OneDrive / Dropbox); săptămânal și exportul Excel; lunar o copie offline.
3. **Automat cu GitHub Actions**: copiați `.github/workflows/backup.yml.example` ca `backup.yml` într-un depozit **privat**, adăugați secretul `SUPABASE_DB_URL` (șirul de conexiune *Session pooler*). Rulează `pg_dump` zilnic și păstrează arhivele 90 de zile. Restaurare: `pg_restore --clean --no-owner -d "$DB_URL" fisier.dump`.

---

## Teste

```bash
npm test            # teste unitare (Vitest): calcule, porții ML, protocol, conversii, format RO, import, coadă offline, sincronizare
npm run test:db     # teste SQL pe Supabase local: RLS pe roluri, calcule în DB, ture, blocare, report, redeschidere,
                    # reconciliere, prețuri istorice, import tranzacțional, versiuni concurente, backup/restaurare,
                    # re-rularea migrărilor fără pierdere de date
npm run test:e2e    # Playwright: fluxuri complete în browser (necesită Supabase local + funcția admin-users)
```

---

## Reguli de business

- **Protocol**: reduce stocul, nu generează venit; este scăzut o singură dată. Valoarea protocolului se raportează la costul de achiziție.
- **Porții**: Valoare vândută = (Cantitate vândută / Cantitate porție) × Preț porție; porția implicită pentru produsele la ML este 50 ML (configurabilă în *Setări* și per produs).
- **Valoarea stocului** se calculează la cost: Cost per unitate = Preț achiziție ambalaj / Cantitate ambalaj (ex. sticlă 700 ML; produs numărat în grame și cumpărat la kg ⇒ cantitate ambalaj 1000).
- **Gol ≠ zero**: stocul final al turei și stocul faptic al bucătăriei sunt `NULL` până la numărare; închiderea/finalizarea este refuzată cât timp lipsesc valori.
- **Valori negative**: cantitățile introduse nu pot fi negative; stocurile finale / vânzările negative rezultate **nu sunt transformate în zero** – sunt evidențiate și semnalate administratorului.
- **Ture**: o singură tură activă; ture suprapuse refuzate; durata implicită 2 zile (configurabilă). Stocul de început se preia din ultima tură închisă; corecțiile necesită motiv și sunt auditate. Doar administratorul redeschide (cu motiv). Dacă există ture ulterioare, stocul lor de început **nu** este suprascris: tura următoare este marcată „necesită reconciliere”, iar administratorul alege explicit „Preia stocul final anterior” sau „Acceptă diferențele”.
- **Vânzările unei ture** sunt atribuite datei de sfârșit a turei în rapoarte și grafice.
- **Bucătărie**: inventarul standard în prima zi a lunii; personalul de bucătărie poate crea doar inventarul lunii curente, administratorul orice dată.
- **Importuri**: tot sau nimic (tranzacție); produsele existente nu sunt suprascrise decât la alegerea explicită „Actualizează”; reimportul aceluiași fișier (hash SHA-256) cere confirmare.
- **Concurență**: fiecare rând are o versiune; o salvare pe o versiune depășită este refuzată, utilizatorul vede valorile curente.
- **Offline**: modificările ciornelor sunt păstrate în IndexedDB și trimise automat la reconectare; conflictele sunt prezentate pentru decizie. Deschiderea/închiderea turelor și finalizările necesită server. Mesajul „Salvat” apare doar după confirmarea bazei de date.

---

## Limitări cunoscute

- Aplicația (shell-ul PWA) funcționează offline doar după ce a fost încărcată cel puțin o dată online pe dispozitiv; datele noi de pe server nu sunt disponibile offline.
- Funcția `admin-users` trebuie publicată separat (`supabase functions deploy`); fără ea, crearea conturilor se face din Dashboard-ul Supabase.
- Dezactivarea unui cont blochează imediat accesul la date (RLS); tokenul existent expiră natural (max. 1 oră).
- Copiile de siguranță stocate pe server (tabela `backups`) ocupă spațiu din limita de 500 MB a planului gratuit; descărcați-le și ștergeți-le periodic din SQL Editor dacă este necesar.
- Restaurarea nu recreează conturile de utilizator (acestea sunt gestionate de Supabase Auth).
