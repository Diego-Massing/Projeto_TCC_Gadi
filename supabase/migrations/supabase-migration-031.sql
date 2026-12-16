-- Migration 031: Jornada dos motoristas pelo rastreador
--
-- A tela "Jornada" monta a jornada de cada dia a partir dos trechos com motor ligado
-- (ignição) do rastreador. Getrak e Sascar são lidos na hora pela Edge Function
-- jornada-trechos; o New Rastreamento não tem API, então o coletor do PC do admin
-- (tools/km-newrastr) baixa a planilha "Condução por Ignição" e grava aqui.
--
-- jornada_trechos: trechos de ignição (horário de Brasília, sem fuso). Gravação só por
--   jornada_trechos_ingest(segredo, ...) — mesmo segredo do km_diario_ingest
--   (Vault: km_ingest_hash, SHA-256 do KM_INGEST_SECRET do .env do PC).
-- jornada_motoristas: quando o caminhão teve mais de um motorista no mês, o admin define
--   na tela até qual dia é de cada um; fica guardado por caminhão + mês.

create table if not exists public.jornada_trechos (
  placa text not null,
  ini timestamp not null,
  fim timestamp not null,
  mov_seg integer not null default 0,      -- tempo andando
  parado_seg integer not null default 0,   -- parado com motor ligado
  km numeric not null default 0,
  fonte text not null,
  atualizado_em timestamptz not null default now(),
  primary key (placa, ini, fonte)
);
alter table public.jornada_trechos enable row level security;
drop policy if exists read_jornada_trechos on public.jornada_trechos;
create policy read_jornada_trechos on public.jornada_trechos for select
  using ((select public.current_app_role()) in ('admin', 'visualizador'));

-- Regrava os trechos da placa entre p_de e p_ate (dias inteiros, pelo início do trecho).
-- p_trechos: [{"ini":"2026-11-03T08:05:14","fim":"2026-11-03T11:47:26","mov_seg":13272,"parado_seg":60,"km":226.4}, ...]
create or replace function public.jornada_trechos_ingest(p_secret text, p_fonte text, p_placa text, p_de date, p_ate date, p_trechos jsonb)
returns integer
language plpgsql
security definer
set search_path = public, extensions
as $$
declare n integer;
begin
  if p_secret is null or encode(digest(p_secret, 'sha256'), 'hex') is distinct from
     (select decrypted_secret from vault.decrypted_secrets where name = 'km_ingest_hash') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  delete from public.jornada_trechos
   where fonte = p_fonte and placa = upper(p_placa) and ini >= p_de and ini < p_ate + 1;
  insert into public.jornada_trechos (placa, ini, fim, mov_seg, parado_seg, km, fonte, atualizado_em)
  select upper(p_placa), (t->>'ini')::timestamp, (t->>'fim')::timestamp,
         coalesce((t->>'mov_seg')::integer, 0), coalesce((t->>'parado_seg')::integer, 0),
         coalesce((t->>'km')::numeric, 0), p_fonte, now()
  from jsonb_array_elements(coalesce(p_trechos, '[]'::jsonb)) t
  on conflict (placa, ini, fonte) do update
    set fim = excluded.fim, mov_seg = excluded.mov_seg, parado_seg = excluded.parado_seg,
        km = excluded.km, atualizado_em = now();
  get diagnostics n = row_count;
  return n;
end;
$$;

-- Último dia com coleta por placa: o coletor recomeça dele (regrava esse dia inteiro).
create or replace function public.jornada_trechos_status(p_secret text, p_fonte text)
returns table(placa text, ultimo_dia date)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if p_secret is null or encode(digest(p_secret, 'sha256'), 'hex') is distinct from
     (select decrypted_secret from vault.decrypted_secrets where name = 'km_ingest_hash') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  return query
    select j.placa, max(j.ini)::date from public.jornada_trechos j
    where j.fonte = p_fonte group by j.placa;
end;
$$;

revoke all on function public.jornada_trechos_ingest(text, text, text, date, date, jsonb) from public;
revoke all on function public.jornada_trechos_status(text, text) from public;
grant execute on function public.jornada_trechos_ingest(text, text, text, date, date, jsonb) to anon, authenticated;
grant execute on function public.jornada_trechos_status(text, text) to anon, authenticated;

create table if not exists public.jornada_motoristas (
  id bigint generated always as identity primary key,
  "truckId" bigint not null references public.trucks(id) on delete cascade,
  mes text not null check (mes ~ '^\d{4}-\d{2}$'),
  "driverId" bigint references public.app_users(id) on delete set null,
  "dataInicio" date not null,
  "dataFim" date not null check ("dataFim" >= "dataInicio"),
  criado_em timestamptz not null default now()
);
create index if not exists jornada_motoristas_truck_mes on public.jornada_motoristas ("truckId", mes);
alter table public.jornada_motoristas enable row level security;
drop policy if exists read_jornada_motoristas on public.jornada_motoristas;
create policy read_jornada_motoristas on public.jornada_motoristas for select
  using ((select public.current_app_role()) in ('admin', 'visualizador'));
drop policy if exists admin_write_jornada_motoristas on public.jornada_motoristas;
create policy admin_write_jornada_motoristas on public.jornada_motoristas for all
  using ((select public.current_app_role()) = 'admin')
  with check ((select public.current_app_role()) = 'admin');
