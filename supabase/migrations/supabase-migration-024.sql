-- Migration 024: itens de loja nas notas de abastecimento
--
-- Nota de posto às vezes traz, junto com o diesel/arla, itens da loja (disco de tacógrafo,
-- produto de limpeza, colete...). O abastecimento lança só o combustível; esses itens
-- passam a aparecer em "Despesas Recebidas" para virar despesa da placa, com situação
-- própria (extraStatus), independente da aprovação do abastecimento (status).

alter table public.nfe_inbox add column if not exists "extraStatus" text;
alter table public.nfe_inbox add column if not exists "extraExpenseIds" bigint[];
comment on column public.nfe_inbox."extraStatus" is 'Nota de combustível com itens que não são diesel/arla: pendente, aprovada ou ignorada (null = não tem)';
comment on column public.nfe_inbox."extraExpenseIds" is 'Despesas (truck_expenses) criadas a partir dos itens de loja da nota de combustível';

-- Marca as notas novas de combustível que têm outro item além de diesel/arla.
create or replace function public._nfe_extra_trigger()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  ns constant text[][] := array[array['n', 'http://www.portalfiscal.inf.br/nfe']];
  doc xml;
begin
  if new.categoria = 'combustivel' and new."extraStatus" is null then
    doc := xmlparse(document regexp_replace(new.xml, '^﻿?\s*<\?xml[^>]*\?>', ''));
    if exists (select 1 from unnest(xpath('//n:det/n:prod', doc, ns)) p
               where not xpath_exists('/n:prod/n:comb', p, ns)
                 and coalesce((xpath('/n:prod/n:NCM/text()', p, ns))[1]::text, '') <> '31021010') then
      new."extraStatus" := 'pendente';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists nfe_inbox_extra on public.nfe_inbox;
create trigger nfe_inbox_extra before insert on public.nfe_inbox
  for each row execute function public._nfe_extra_trigger();

-- Notas que já estão no banco: todas as que têm item de loja ficam pendentes.
update public.nfe_inbox i set "extraStatus" = 'pendente'
where categoria = 'combustivel' and "extraStatus" is null
  and exists (
    select 1 from unnest(xpath('//n:det/n:prod',
        xmlparse(document regexp_replace(i.xml, '^﻿?\s*<\?xml[^>]*\?>', '')),
        array[array['n', 'http://www.portalfiscal.inf.br/nfe']])) p
    where not xpath_exists('/n:prod/n:comb', p, array[array['n', 'http://www.portalfiscal.inf.br/nfe']])
      and coalesce((xpath('/n:prod/n:NCM/text()', p, array[array['n', 'http://www.portalfiscal.inf.br/nfe']]))[1]::text, '') <> '31021010');
