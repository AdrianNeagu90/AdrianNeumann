-- =====================================================================
-- Seed pentru DEZVOLTARE LOCALĂ (rulat doar de `supabase db reset`).
-- NU se aplică în producție. Conturile demo au parole cunoscute!
-- Nu conține prețuri sau cantități reale Nord Bistro.
-- =====================================================================

-- Conturi demo (primul creat devine administrator prin triggerul de bootstrap).
do $$
declare
  u record;
  v_id uuid;
begin
  for u in select * from (values
    ('admin@nordbistro.local',   'Administrator Demo', 'administrator'),
    ('barman@nordbistro.local',  'Barman Demo',        'barman'),
    ('bucatar@nordbistro.local', 'Bucătar Demo',       'bucatarie'),
    ('manager@nordbistro.local', 'Manager Demo',       'manager')
  ) as t(email, name, role) loop
    if not exists (select 1 from auth.users where email = u.email) then
      v_id := gen_random_uuid();
      insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                              raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                              confirmation_token, recovery_token, email_change_token_new, email_change)
      values ('00000000-0000-0000-0000-000000000000', v_id, 'authenticated', 'authenticated', u.email,
              extensions.crypt('NordBistro2026!', extensions.gen_salt('bf')), now(),
              jsonb_build_object('provider', 'email', 'providers', jsonb_build_array('email'),
                                 'role', u.role, 'full_name', u.name),
              '{}'::jsonb, now(), now(), '', '', '', '');
      insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
      values (gen_random_uuid(), v_id, v_id::text,
              jsonb_build_object('sub', v_id::text, 'email', u.email, 'email_verified', true),
              'email', now(), now(), now());
    end if;
  end loop;
end $$;

-- Produse de bar uzuale (denumiri generice, FĂRĂ prețuri – se completează în Nomenclator).
insert into public.products (code, name, category_id, department, unit, purchase_unit, package_qty, portion_qty)
select '', v.name, c.id, 'bar', v.unit::public.unit_measure, v.punit::public.unit_measure, v.pkg, v.por
from (values
  ('Bere blondă 0,5 L', 'Bere', 'BUC', null, 1, 1),
  ('Bere fără alcool 0,33 L', 'Bere', 'BUC', null, 1, 1),
  ('Vin alb sec 0,75 L', 'Vinuri', 'STICLA', null, 1, 1),
  ('Vin roșu sec 0,75 L', 'Vinuri', 'STICLA', null, 1, 1),
  ('Prosecco 0,75 L', 'Spumante și șampanie', 'STICLA', null, 1, 1),
  ('Whisky scoțian 0,7 L', 'Whisky', 'ML', 'STICLA', 700, 50),
  ('Vodka 0,7 L', 'Vodka', 'ML', 'STICLA', 700, 50),
  ('Gin London Dry 0,7 L', 'Gin', 'ML', 'STICLA', 700, 50),
  ('Rom alb 0,7 L', 'Rom', 'ML', 'STICLA', 700, 50),
  ('Tequila silver 0,7 L', 'Tequila', 'ML', 'STICLA', 700, 50),
  ('Coniac VS 0,7 L', 'Coniac și brandy', 'ML', 'STICLA', 700, 50),
  ('Lichior de portocale 0,7 L', 'Lichioruri', 'ML', 'STICLA', 700, 50),
  ('Aperitiv bitter 1 L', 'Aperitive și digestive', 'ML', 'STICLA', 1000, 50),
  ('Suc de portocale 1 L', 'Sucuri și băuturi răcoritoare', 'ML', 'L', 1000, 50),
  ('Apă tonică 0,25 L', 'Sucuri și băuturi răcoritoare', 'BUC', null, 1, 1),
  ('Sirop de zahăr 1 L', 'Siropuri și piure-uri', 'ML', 'STICLA', 1000, 50),
  ('Piure de fructul pasiunii 1 L', 'Siropuri și piure-uri', 'ML', 'STICLA', 1000, 50),
  ('Cafea boabe 1 KG', 'Cafea', 'G', 'KG', 1000, 8),
  ('Ceai negru plic', 'Ceai', 'BUC', null, 1, 1),
  ('Apă plată 0,5 L', 'Apă', 'BUC', null, 1, 1),
  ('Apă minerală 0,5 L', 'Apă', 'BUC', null, 1, 1),
  ('Paie biodegradabile', 'Consumabile', 'BUC', null, 1, 1)
) as v(name, category, unit, punit, pkg, por)
join public.categories c on c.scope = 'bar' and app.normalize_name(c.name) = app.normalize_name(v.category)
where not exists (select 1 from public.products p where p.name_normalized = app.normalize_name(v.name));
