# Arhitectură și relații de date

## Plan de implementare (faze)

1. Proiect și bază de date – migrări SQL, tipuri, constrângeri, indecși, date de referință.
2. Autentificare și permisiuni – Supabase Auth, `profiles`, `user_roles`, RLS, funcții `app.*`.
3. Nomenclator central – produse, categorii, furnizori, istoric prețuri, cod automat, deduplicare.
4. Bar – stoc general – sesiuni zilnice, report automat, finalizare tranzacțională, reconciliere.
5. Bar – ture – pornire cu stoc preluat, corecții cu motiv, închidere/blocare, redeschidere, reconciliere.
6. Bucătărie – inventar lunar, conversii de unități, finalizare, comparații.
7. Panou principal și rapoarte – funcții `dashboard_summary`, `dashboard_charts`, vederea `v_bar_sales_lines`.
8. Excel și PDF – șabloane, import validat tranzacțional, exporturi cu antet, subtotaluri, paginare.
9. Sincronizare și backup – Realtime, versiuni, coadă offline, backup JSON/Excel, restaurare validată.
10. Teste, securitate, publicare – Vitest, teste SQL, Playwright, CI, README.

## Relații

```
auth.users 1─1 profiles 1─1 user_roles
categories 1─* products *─1 suppliers
products 1─* price_history
products 1─* bar_inventory_items *─1 bar_inventory_sessions (─ previous_session_id)
products 1─* bar_shift_items      *─1 bar_shifts            (─ previous_shift_id, barman_id → profiles)
products 1─* kitchen_inventory_items *─1 kitchen_inventory_sessions (─ previous_session_id)
stock_locations 1─* stock_movements *─1 products   (source_table + source_id → sesiune / tură)
audit_logs, import_history, app_settings, backups  (independente)
```

## Fluxuri tranzacționale (RPC)

| Funcție | Rol | Efect |
|---|---|---|
| `start_shift` | barman, admin | creează tura + liniile cu stocul final al turei anterioare; idempotentă (`client_request_id`) |
| `correct_shift_opening` | barman, admin | corectează stocul de început cu motiv (audit) |
| `close_shift` | barman (tura activă), admin | validează, salvează prețurile, blochează, scrie mișcările, semnalează diferențele turei următoare |
| `reopen_shift` / `reconcile_shift` / `shift_discrepancies` | admin | redeschidere cu motiv; reconciliere explicită |
| `create_bar_session` / `finalize_bar_session` / `reopen_bar_session` / `reconcile_bar_session` | admin | ciclul inventarului general |
| `create_kitchen_session` / `finalize_kitchen_session` / `reopen_kitchen_session` | bucătărie, admin | ciclul inventarului bucătăriei |
| `sync_inventory_products`, `refresh_inventory_prices` | după caz | adaugă produse noi / actualizează prețurile într-o ciornă |
| `import_products`, `import_inventory_quantities` | admin | import tot-sau-nimic, cu detectarea duplicatelor |
| `create_backup`, `validate_backup`, `restore_backup`, `get_stored_backup` | admin | copii de siguranță și restaurare |
| `dashboard_summary`, `dashboard_charts`, `kitchen_comparison` | admin, manager | indicatori cu sursa autoritară declarată |
