import { execFileSync } from 'node:child_process'

export const DB_URL = process.env.DB_URL ?? 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

/** Execută SQL direct pe baza de date locală (doar pentru pregătirea și verificarea testelor). */
export function sql(query: string): string {
  return execFileSync('psql', [DB_URL, '-v', 'ON_ERROR_STOP=1', '-Atqc', query], { encoding: 'utf8' }).trim()
}

/** Șterge datele tranzacționale create de teste (nu atinge utilizatorii, categoriile și nomenclatorul de bază). */
export function resetData() {
  sql(`
    begin;
    select set_config('app.restoring', 'on', true);
    delete from public.stock_movements;
    delete from public.bar_shift_items; delete from public.bar_shifts;
    delete from public.bar_inventory_items; delete from public.bar_inventory_sessions;
    delete from public.kitchen_inventory_items; delete from public.kitchen_inventory_sessions;
    delete from public.import_history; delete from public.backups;
    delete from public.products where code like 'E2E-%';
    update public.products set purchase_price = null, sale_price = null, min_stock = null;
    commit;`)
}

export const PASSWORD = 'NordBistro2026!'
export const USERS = {
  admin: 'admin@nordbistro.local',
  barman: 'barman@nordbistro.local',
  bucatar: 'bucatar@nordbistro.local',
  manager: 'manager@nordbistro.local',
}
