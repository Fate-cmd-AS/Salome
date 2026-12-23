-- Correctif 5 : liaison des comptes Mobile Money (personnels et marchands).
-- À coller dans SQL Editor puis Run. Sans danger si on le relance.
--
-- Principe : les paiements vus sont rangés dans records, collection « mmPayments ».
-- Personne ne peut y écrire depuis l'appli, ni la gérante ni le propriétaire : seules les fonctions
-- ci-dessous le font, et elles notent d'où vient l'information (champ « source ») :
--   operator    : notification signée par Wave ou Jèko (preuve de l'opérateur)
--   sms         : SMS envoyé automatiquement par le téléphone du compte
--   sms_owner   : SMS collé par le propriétaire
--   sms_manager : SMS collé par la gérante (un texte peut être inventé)
-- Le texte des SMS (qui contient le solde) n'est jamais gardé.

create table if not exists public.mm_links (
  business_id uuid not null references public.businesses(id) on delete cascade,
  id text not null,
  provider text not null check (provider in ('sms', 'wave', 'jeko')),
  method text not null check (method in ('wave', 'om', 'mtn', 'moov')),
  token text not null unique,
  secret text,
  last_at timestamptz,
  created_at timestamptz not null default now(),
  primary key (business_id, id)
);
-- aucune règle de lecture : les clés ne sortent jamais de la base
alter table public.mm_links enable row level security;
revoke all on public.mm_links from anon, authenticated;

-- les paiements vus ne s'écrivent pas depuis l'appli (même règle que schema.sql, plus la première ligne)
create or replace function public.can_write(b uuid, coll text, rid text, is_insert boolean) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare r text := member_role(b);
begin
  if coll = 'mmPayments' then return false; end if;
  if r = 'owner' then return true; end if;
  if r <> 'manager' or r is null then return false; end if;
  if is_insert then
    return coll in ('sales', 'expenses', 'stockMoves', 'closes', 'attendance', 'log', 'products', 'reminders')
      or (coll = 'people' and rid = auth.uid()::text);
  end if;
  return coll in ('sales', 'attendance', 'reminders', 'products');
end $$;

-- HMAC-SHA256 sans extension
create or replace function public.mm_hmac(msg text, secret text) returns text
language plpgsql immutable set search_path = pg_catalog as $$
declare k bytea := convert_to(secret, 'UTF8'); i bytea := ''; o bytea := ''; n int;
begin
  if length(k) > 64 then k := sha256(k); end if;
  k := k || decode(repeat('00', 64 - length(k)), 'hex');
  i := k; o := k;
  for n in 0..63 loop
    i := set_byte(i, n, get_byte(k, n) # 54);
    o := set_byte(o, n, get_byte(k, n) # 92);
  end loop;
  return encode(sha256(o || sha256(i || convert_to(msg, 'UTF8'))), 'hex');
end $$;

-- ---------- liaison, réservée au propriétaire ----------
create or replace function public.mm_links_list(b uuid) returns json
language plpgsql stable security definer set search_path = public as $$
begin
  if member_role(b) is distinct from 'owner' then raise exception 'réservé au propriétaire'; end if;
  return coalesce((select json_agg(json_build_object('id', id, 'provider', provider, 'method', method, 'token', token,
    'hasSecret', secret is not null, 'lastAt', (extract(epoch from last_at) * 1000)::bigint)) from mm_links where business_id = b), '[]'::json);
end $$;

create or replace function public.mm_link_save(b uuid, p_id text, p_provider text, p_method text, p_secret text default null) returns json
language plpgsql security definer set search_path = public as $$
begin
  if member_role(b) is distinct from 'owner' then raise exception 'réservé au propriétaire'; end if;
  insert into mm_links (business_id, id, provider, method, token, secret)
    values (b, left(p_id, 64), p_provider, p_method, replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), nullif(trim(p_secret), ''))
    on conflict (business_id, id) do update set secret = coalesce(excluded.secret, mm_links.secret);
  return mm_links_list(b);
end $$;

create or replace function public.mm_link_delete(b uuid, p_id text) returns json
language plpgsql security definer set search_path = public as $$
begin
  if member_role(b) is distinct from 'owner' then raise exception 'réservé au propriétaire'; end if;
  delete from mm_links where business_id = b and id = p_id;
  return mm_links_list(b);
end $$;

-- ---------- enregistrement d'un paiement vu (interne) ----------
create or replace function public.mm_store(b uuid, p_key text, p_method text, p_source text, p_amount bigint, p_at timestamptz,
  p_phone text, p_ref text, p_sale text) returns json
language plpgsql security definer set search_path = public as $$
declare pid text := p_method || '-' || p_key; cur jsonb; d jsonb;
  force jsonb := '{"sms_manager":1,"sms_owner":2,"sms":2,"operator":3}';
begin
  if p_amount is null or p_amount < 1 or p_amount > 10000000 then return json_build_object('ok', false, 'why', 'montant'); end if;
  select data into cur from records where business_id = b and collection = 'mmPayments' and id = pid for update;
  if cur is not null then
    -- un même message ne peut pas servir pour deux ventes
    if (cur->>'amount')::bigint <> p_amount or (p_sale is not null and cur ? 'saleId' and cur->>'saleId' <> p_sale) then
      return json_build_object('ok', false, 'why', 'deja');
    end if;
    d := cur;
    if (force->>p_source)::int > (force->>(cur->>'source'))::int then d := d || jsonb_build_object('source', p_source); end if;
    if p_sale is not null and not cur ? 'saleId' then d := d || jsonb_build_object('saleId', p_sale); end if;
    if d <> cur then update records set data = d where business_id = b and collection = 'mmPayments' and id = pid; end if;
  else
    d := jsonb_strip_nulls(jsonb_build_object('id', pid, 'at', (extract(epoch from p_at) * 1000)::bigint, 'method', p_method, 'amount', p_amount,
      'source', p_source, 'phone', left(p_phone, 20), 'ref', left(p_ref, 60), 'saleId', p_sale));
    insert into records (business_id, collection, id, data) values (b, 'mmPayments', pid, d);
  end if;
  return json_build_object('ok', true, 'payment', d);
end $$;

-- clé d'un SMS : sa référence, sinon l'empreinte de son texte
create or replace function public.mm_sms_key(p jsonb) returns text
language sql immutable set search_path = public as $$
  select 'sms-' || coalesce(nullif(upper(regexp_replace(p->>'ref', '[^A-Za-z0-9]', '', 'g')), ''),
    md5(lower(regexp_replace(coalesce(p->>'text', ''), '\s+', '', 'g'))))
$$;

-- SMS collé dans l'appli, par un membre du commerce
create or replace function public.mm_paste(b uuid, p_method text, p_sale text, p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare r text := member_role(b); x jsonb;
begin
  if r is null then raise exception 'accès refusé'; end if;
  if p_method not in ('wave', 'om', 'mtn', 'moov') or length(p::text) > 4000 then return json_build_object('ok', false, 'why', 'message'); end if;
  if p_sale is not null then
    select data into x from records where business_id = b and collection = 'sales' and id = p_sale;
    if x is null then return json_build_object('ok', false, 'why', 'vente'); end if;
    if (x->>'total')::numeric <> (p->>'amount')::numeric or x->>'method' <> p_method then return json_build_object('ok', false, 'why', 'montant'); end if;
  end if;
  return mm_store(b, mm_sms_key(p), p_method, case r when 'owner' then 'sms_owner' else 'sms_manager' end,
    (p->>'amount')::bigint, now(), p->>'phone', p->>'ref', p_sale);
end $$;

-- SMS envoyé automatiquement par le téléphone du compte (adresse secrète)
create or replace function public.mm_receive_sms(p_token text, p jsonb) returns json
language plpgsql security definer set search_path = public as $$
declare l mm_links;
begin
  select * into l from mm_links where token = p_token and provider = 'sms';
  if l.id is null then return json_build_object('ok', false, 'why', 'adresse'); end if;
  if length(p::text) > 4000 then return json_build_object('ok', false, 'why', 'message'); end if;
  update mm_links set last_at = now() where token = p_token;
  if p->>'amount' is null then return json_build_object('ok', true, 'why', 'ignore'); end if;
  return mm_store(l.business_id, mm_sms_key(p), l.method, 'sms', (p->>'amount')::bigint, now(), p->>'phone', p->>'ref', null);
end $$;

-- Notification de Wave ou de Jèko : rien n'est accepté sans signature valable
create or replace function public.mm_receive_webhook(p_token text, p_raw text, p_signature text) returns json
language plpgsql security definer set search_path = public as $$
declare l mm_links; j jsonb; d jsonb; ts text; ok boolean := false; m text;
begin
  select * into l from mm_links where token = p_token and provider in ('wave', 'jeko');
  if l.id is null or l.secret is null or length(p_raw) > 100000 then return json_build_object('ok', false, 'why', 'adresse'); end if;
  if l.provider = 'wave' then
    ts := substring(p_signature from 't=(\d{1,12})');
    if ts is not null and abs(extract(epoch from clock_timestamp()) - ts::bigint) <= 300 then
      ok := mm_hmac(ts || p_raw, l.secret) in (select x[1] from regexp_matches(p_signature, 'v1=([0-9a-f]{64})', 'g') x);
    end if;
  else
    ok := mm_hmac(p_raw, l.secret) = lower(trim(p_signature));
  end if;
  if ok is not true then return json_build_object('ok', false, 'why', 'signature'); end if;
  j := p_raw::jsonb;
  update mm_links set last_at = now() where token = p_token;
  if l.provider = 'wave' then
    if j->>'type' <> 'merchant.payment_received' then return json_build_object('ok', true, 'why', 'ignore'); end if;
    d := j->'data';
    if d->>'currency' <> 'XOF' then return json_build_object('ok', true, 'why', 'ignore'); end if;
    -- Wave annonce le net et les frais à part : le client a payé la somme des deux
    return mm_store(l.business_id, 'op-' || (d->>'id'), 'wave', 'operator', round((d->>'amount')::numeric + coalesce((d->>'fee')::numeric, 0))::bigint,
      coalesce((d->>'when_created')::timestamptz, now()), d->>'sender_mobile', d->>'id', null);
  end if;
  m := case lower(j->>'paymentMethod') when 'wave' then 'wave' when 'orange' then 'om' when 'mtn' then 'mtn' when 'moov' then 'moov' end;
  if m is null or j->>'status' is distinct from 'success' or j->>'transactionType' is distinct from 'payment' or j->'amount'->>'currency' is distinct from 'XOF' then
    return json_build_object('ok', true, 'why', 'ignore');
  end if;
  return mm_store(l.business_id, 'op-' || (j->>'id'), m, 'operator', round((j->'amount'->>'amount')::numeric)::bigint,
    coalesce((j->>'executedAt')::timestamp at time zone 'UTC', now()), j->>'counterpartIdentifier', j->>'id', null);
end $$;

-- droits : fonctions internes fermées, le reste ouvert à qui en a besoin
revoke all on function public.mm_store(uuid, text, text, text, bigint, timestamptz, text, text, text) from public, anon, authenticated;
revoke all on function public.mm_hmac(text, text), public.mm_sms_key(jsonb) from public, anon, authenticated;
revoke all on function public.mm_links_list(uuid), public.mm_link_save(uuid, text, text, text, text), public.mm_link_delete(uuid, text),
  public.mm_paste(uuid, text, text, jsonb) from public, anon;
grant execute on function public.mm_links_list(uuid), public.mm_link_save(uuid, text, text, text, text), public.mm_link_delete(uuid, text),
  public.mm_paste(uuid, text, text, jsonb) to authenticated;
revoke all on function public.mm_receive_sms(text, jsonb), public.mm_receive_webhook(text, text, text) from public;
grant execute on function public.mm_receive_sms(text, jsonb), public.mm_receive_webhook(text, text, text) to anon, authenticated;
