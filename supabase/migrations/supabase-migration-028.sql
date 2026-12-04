-- Migration 028: multa com condutor indicado ou não indicado
--
-- Quando a empresa não indica o condutor, o órgão cobra a multa multiplicada (2x ou 3x) e
-- é esse valor que se cobra do motorista. valorCobrar continua guardando o valor final.

alter table public.fines add column if not exists condutor text;
alter table public.fines add column if not exists fator smallint;
comment on column public.fines.condutor is 'indicado | nao_indicado (null = não informado)';
comment on column public.fines.fator is 'Condutor não indicado: multa multiplicada (2 ou 3). Valor a cobrar = valor x fator';

-- Histórico das planilhas: "cobrei 390,00" numa multa de 130,16 = não indicado, 3x
update public.fines set condutor = 'nao_indicado', fator = 3
 where obs like 'histórico: planilha%' and "valorCobrar" >= 3 * valor - 1;
update public.fines set condutor = 'indicado' where obs like '%condutor apresentado%';
update public.fines set condutor = 'nao_indicado', fator = 3 where obs like 'cobrado 3x não indicado%';
