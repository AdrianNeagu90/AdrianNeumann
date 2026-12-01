-- =====================================================================
-- Migrare 007: date de referință (idempotent, nu suprascrie date existente)
-- Nu conține prețuri sau cantități: acestea se introduc de către Nord Bistro.
-- =====================================================================

insert into public.stock_locations (code, name, description) values
  ('BAR_GENERAL', 'Bar – Stoc general', 'Inventarul general al barului (instantanee zilnice)'),
  ('BAR_TURE', 'Bar – Stoc pe ture', 'Inventarul pe ture al barmanilor'),
  ('BUCATARIE', 'Bucătărie', 'Inventarul lunar al bucătăriei')
on conflict (code) do nothing;

insert into public.categories (name, scope, sort_order)
select v.name, v.scope::public.category_scope, v.ord from (values
  ('Bere', 'bar', 0),
  ('Vinuri', 'bar', 1),
  ('Spumante și șampanie', 'bar', 2),
  ('Whisky', 'bar', 3),
  ('Vodka', 'bar', 4),
  ('Gin', 'bar', 5),
  ('Rom', 'bar', 6),
  ('Tequila', 'bar', 7),
  ('Coniac și brandy', 'bar', 8),
  ('Lichioruri', 'bar', 9),
  ('Aperitive și digestive', 'bar', 10),
  ('Alcool', 'bar', 11),
  ('Sucuri și băuturi răcoritoare', 'bar', 12),
  ('Siropuri și piure-uri', 'bar', 13),
  ('Cafea', 'bar', 14),
  ('Ceai', 'bar', 15),
  ('Apă', 'bar', 16),
  ('ZAZ', 'bar', 17),
  ('Consumabile', 'bar', 18),
  ('Diverse', 'bar', 19),
  ('Legume', 'bucatarie', 0),
  ('Fructe', 'bucatarie', 1),
  ('Carne de porc', 'bucatarie', 2),
  ('Carne de vită', 'bucatarie', 3),
  ('Carne de pui', 'bucatarie', 4),
  ('Pește și fructe de mare', 'bucatarie', 5),
  ('Lactate', 'bucatarie', 6),
  ('Brânzeturi', 'bucatarie', 7),
  ('Mezeluri', 'bucatarie', 8),
  ('Produse congelate', 'bucatarie', 9),
  ('Paste și orez', 'bucatarie', 10),
  ('Făină și panificație', 'bucatarie', 11),
  ('Condimente', 'bucatarie', 12),
  ('Sosuri', 'bucatarie', 13),
  ('Uleiuri și oțet', 'bucatarie', 14),
  ('Conserve', 'bucatarie', 15),
  ('Produse uscate', 'bucatarie', 16),
  ('Deserturi', 'bucatarie', 17),
  ('Diverse', 'bucatarie', 18)
) as v(name, scope, ord)
where not exists (select 1 from public.categories c where c.scope = v.scope::public.category_scope and app.normalize_name(c.name) = app.normalize_name(v.name));

insert into public.app_settings (key, value, description) values
  ('restaurant_name', '"Nord Bistro"', 'Denumirea afișată în aplicație și rapoarte'),
  ('shift_default_days', '2', 'Durata implicită a unei ture de bar (zile)'),
  ('shift_max_days', '7', 'Durata maximă permisă a unei ture (zile)'),
  ('default_portion_ml', '50', 'Cantitatea implicită a porției pentru produsele vândute la ML'),
  ('bar_stock_source', '"bar_ture"', 'Sursa autoritară pentru valoarea stocului bar: bar_ture sau bar_general'),
  ('bar_sales_source', '"bar_ture"', 'Sursa autoritară pentru vânzările bar: bar_ture sau bar_general'),
  ('kitchen_inventory_day', '1', 'Ziua standard a lunii pentru inventarul bucătăriei')
on conflict (key) do nothing;

-- Catalog inițial bucătărie (fără prețuri și cantități). Boia/Oregano: numărate în grame, cumpărate la kg.
insert into public.products (code, name, category_id, department, unit, purchase_unit, package_qty, portion_qty)
select '', v.name, c.id, 'bucatarie', v.unit::public.unit_measure,
       case when v.unit = 'G' then 'KG'::public.unit_measure end,
       case when v.unit = 'G' then 1000 else 1 end, 1
from (values
  ('Ardei Kapia', 'Legume', 'KG'),
  ('Boia', 'Condimente', 'G'),
  ('Cartofi', 'Legume', 'KG'),
  ('Castraveți', 'Legume', 'KG'),
  ('Ceapă albă', 'Legume', 'KG'),
  ('Ceapă roșie', 'Legume', 'KG'),
  ('Foi lasagna', 'Paste și orez', 'KG'),
  ('Făină Caputo', 'Făină și panificație', 'KG'),
  ('Făină Semola', 'Făină și panificație', 'KG'),
  ('Făină albă', 'Făină și panificație', 'KG'),
  ('Grapefruit', 'Fructe', 'KG'),
  ('Griș', 'Făină și panificație', 'KG'),
  ('Leuștean', 'Legume', 'BUC'),
  ('Lămâi', 'Fructe', 'KG'),
  ('Mere', 'Fructe', 'KG'),
  ('Morcovi', 'Legume', 'KG'),
  ('Mălai', 'Făină și panificație', 'KG'),
  ('Mărar', 'Legume', 'BUC'),
  ('Oregano', 'Condimente', 'G'),
  ('Orez Arborio', 'Paste și orez', 'KG'),
  ('Orez Basmati', 'Paste și orez', 'KG'),
  ('Orez Jasmine', 'Paste și orez', 'KG'),
  ('Orez negru', 'Paste și orez', 'KG'),
  ('Panko', 'Făină și panificație', 'KG'),
  ('Pere', 'Fructe', 'KG'),
  ('Pesmet', 'Făină și panificație', 'KG'),
  ('Piersici', 'Fructe', 'KG'),
  ('Pișcoturi', 'Deserturi', 'KG'),
  ('Portocale', 'Fructe', 'KG'),
  ('Pâine toast', 'Făină și panificație', 'BUC'),
  ('Pătrunjel', 'Legume', 'BUC'),
  ('Quinoa tricolor', 'Paste și orez', 'KG'),
  ('Roșii', 'Legume', 'KG'),
  ('Roșii cherry', 'Legume', 'KG'),
  ('Sare', 'Condimente', 'KG'),
  ('Soia texturată', 'Produse uscate', 'KG'),
  ('Sos Tabasco', 'Sosuri', 'STICLA'),
  ('Tăieței', 'Paste și orez', 'KG'),
  ('Usturoi', 'Legume', 'KG'),
  ('Varză albă', 'Legume', 'KG'),
  ('Varză roșie', 'Legume', 'KG'),
  ('Zahăr', 'Produse uscate', 'KG'),
  ('Zahăr pudră', 'Produse uscate', 'KG'),
  ('Zucchini', 'Legume', 'KG'),
  ('Țelină', 'Legume', 'KG')
) as v(name, category, unit)
join public.categories c on c.scope = 'bucatarie' and app.normalize_name(c.name) = app.normalize_name(v.category)
where not exists (select 1 from public.products p where p.name_normalized = app.normalize_name(v.name));
