-- Migration 027: multas pendentes / cobradas do motorista
--
-- Até aqui a multa era escrita direto como desconto ("Multa (...)") no acerto do motorista
-- e só aparecia olhando os fechamentos salvos. Agora a multa é cadastrada na placa, fica
-- pendente, e aparece no acerto do motorista que estava no cavalo na data da multa.
-- Ao cobrar, o app cria o desconto no acerto e liga ele à multa (discountId).
--
-- status: 'pendente' (falta cobrar), 'cobrada' (descontada do motorista),
--         'nao_cobrar' (a empresa paga ou foi recorrida: entra como custo do caminhão).

alter table public.fines add column if not exists hora text;
alter table public.fines add column if not exists auto text;
alter table public.fines add column if not exists "driverId" bigint;
alter table public.fines add column if not exists "motoristaNome" text;
alter table public.fines add column if not exists "valorCobrar" numeric;
alter table public.fines add column if not exists "discountId" bigint;
alter table public.fines add column if not exists "cobradaEm" date;
alter table public.fines add column if not exists "cobradaRef" text;
alter table public.fines add column if not exists obs text;

alter table public.fines alter column status set default 'pendente';
update public.fines set status = 'pendente' where status is null or status not in ('pendente', 'cobrada', 'nao_cobrar');

comment on column public.fines."driverId" is 'Motorista que pagou/vai pagar a multa (app_users.id). Pendente sem motorista: o app sugere pelos fretes da placa na data';
comment on column public.fines."motoristaNome" is 'Nome do motorista quando ele não está cadastrado no app (histórico das planilhas)';
comment on column public.fines."valorCobrar" is 'Valor cobrado/a cobrar do motorista (pode ser diferente do valor da multa, ex.: 3x quando não indicou condutor)';
comment on column public.fines."discountId" is 'Desconto (driver_discounts) criado ao cobrar no acerto';
comment on column public.fines."cobradaRef" is 'Referência do acerto quando importada do histórico (ex.: ACERTO MAIO)';

create index if not exists fines_status_idx on public.fines (status);
create index if not exists fines_truck_data_idx on public.fines ("truckId", data);
