-- Migration 023: despesas recebidas por e-mail (pneus, peças, oficina)
--
-- Além dos postos, o Apps Script do Gmail (tools/gmail-nfe) passa a mandar as notas de
-- pneuzarias, autopeças e concessionárias. Elas caem na mesma nfe_inbox, separadas pela
-- coluna categoria:
--   combustivel — nota com diesel (grupo <comb>) ou arla (NCM 31021010): tela "Notas Recebidas"
--   despesa     — o resto: tela "Despesas Recebidas", que vira truck_expenses (uma ou várias placas)
--
-- Também aceita NFS-e no padrão nacional (sped.fazenda.gov.br/nfse): serviço de oficina
-- (Dicave) e recapagem/vulcanização (Atual Pneus em Uruguaiana). A chave guardada é o Id da
-- DPS, que aparece tanto no XML só da DPS quanto dentro da NFS-e autorizada: a mesma nota
-- mandada pelos dois caminhos não duplica.
--
-- NF-e de despesa sem nenhum item de venda (CFOP x1xx, x4xx ou x933) é descartada: são as
-- remessas de carcaça para recapar (1915, 5949...), notas de R$ 1 a R$ 10 sem custo real.

alter table public.nfe_inbox add column if not exists categoria text not null default 'combustivel';
alter table public.nfe_inbox add column if not exists "expenseIds" bigint[];
comment on column public.nfe_inbox.categoria is 'combustivel (vira abastecimento) ou despesa (vira truck_expenses)';
comment on column public.nfe_inbox."expenseIds" is 'Despesas (truck_expenses) criadas ao aprovar uma nota de despesa';
create index if not exists nfe_inbox_categoria_status on public.nfe_inbox (categoria, status);

create or replace function public._nfe_store(p_xml text, p_origem text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  ns  constant text[][] := array[array['n', 'http://www.portalfiscal.inf.br/nfe']];
  nss constant text[][] := array[array['s', 'http://www.sped.fazenda.gov.br/nfse']];
  gadi constant text := '13126912000156';
  doc xml;
  v_chave text;
  v_dest text;
  v_cstat text;
  v_cat text;
  v_id bigint;
begin
  if p_xml is null or length(p_xml) > 1000000 then
    return 'ignorada: XML vazio ou grande demais';
  end if;

  begin
    -- tira BOM e a declaração <?xml ...?> (o Postgres recusa encoding declarado)
    doc := xmlparse(document regexp_replace(p_xml, '^﻿?\s*<\?xml[^>]*\?>', ''));
  exception when others then
    return 'ignorada: XML inválido';
  end;

  -- ---------- NFS-e padrão nacional (nota de serviço) ----------
  if xpath_exists('//s:infDPS', doc, nss) then
    v_chave := (xpath('//s:infDPS/@Id', doc, nss))[1]::text;
    v_dest  := (xpath('//s:infDPS/s:toma/s:CNPJ/text()', doc, nss))[1]::text;
    v_cstat := (xpath('//s:infNFSe/s:cStat/text()', doc, nss))[1]::text;
    if v_chave is null then return 'ignorada: NFS-e sem Id'; end if;
    if v_dest is distinct from gadi then return 'ignorada: tomador não é a Gadi'; end if;
    if v_cstat is not null and v_cstat <> '100' then return 'ignorada: NFS-e não autorizada'; end if;

    insert into public.nfe_inbox (chave, "schema", xml, origem, categoria, "emitenteCnpj", "emitenteNome", "dataEmissao", "valorTotal")
    values (
      v_chave,
      case when xpath_exists('//s:infNFSe', doc, nss) then 'NFSe' else 'DPS' end,
      p_xml,
      p_origem,
      'despesa',
      coalesce((xpath('//s:infNFSe/s:emit/s:CNPJ/text()', doc, nss))[1]::text,
               (xpath('//s:infDPS/s:prest/s:CNPJ/text()', doc, nss))[1]::text),
      coalesce((xpath('//s:infNFSe/s:emit/s:xNome/text()', doc, nss))[1]::text,
               (xpath('//s:infDPS/s:prest/s:xNome/text()', doc, nss))[1]::text),
      ((xpath('//s:infDPS/s:dhEmi/text()', doc, nss))[1]::text)::timestamptz,
      coalesce(((xpath('//s:infNFSe/s:valores/s:vLiq/text()', doc, nss))[1]::text)::numeric,
               ((xpath('//s:infDPS/s:valores/s:vServPrest/s:vServ/text()', doc, nss))[1]::text)::numeric
                 - coalesce(((xpath('//s:infDPS/s:valores/s:vDescCondIncond/s:vDescIncond/text()', doc, nss))[1]::text)::numeric, 0))
    )
    on conflict (chave) do nothing
    returning id into v_id;
    return case when v_id is null then 'repetida' else 'nova' end;
  end if;

  -- ---------- NF-e ----------
  v_chave := replace((xpath('//n:infNFe/@Id', doc, ns))[1]::text, 'NFe', '');
  v_dest  := (xpath('//n:infNFe/n:dest/n:CNPJ/text()', doc, ns))[1]::text;
  v_cstat := (xpath('//n:protNFe/n:infProt/n:cStat/text()', doc, ns))[1]::text;

  if v_chave is null or length(v_chave) <> 44 then return 'ignorada: não é NF-e'; end if;
  if v_dest is distinct from gadi then return 'ignorada: destinatário não é a Gadi'; end if;
  if v_cstat is not null and v_cstat not in ('100', '150') then return 'ignorada: nota não autorizada'; end if;

  v_cat := case
    when xpath_exists('//n:det/n:prod/n:comb', doc, ns)
      or xpath_exists('//n:det/n:prod[n:NCM="31021010"]', doc, ns) then 'combustivel'
    else 'despesa' end;

  if v_cat = 'despesa' and not exists (
       select 1 from unnest(xpath('//n:det/n:prod/n:CFOP/text()', doc, ns)) c
       where substr(c::text, 2) ~ '^(1\d\d|4\d\d|933)$') then
    return 'ignorada: sem item de venda (remessa/retorno)';
  end if;

  insert into public.nfe_inbox (chave, "schema", xml, origem, categoria, "emitenteCnpj", "emitenteNome", "dataEmissao", "valorTotal")
  values (
    v_chave,
    case when v_cstat is null then 'NFe' else 'procNFe' end,
    p_xml,
    p_origem,
    v_cat,
    (xpath('//n:infNFe/n:emit/n:CNPJ/text()', doc, ns))[1]::text,
    (xpath('//n:infNFe/n:emit/n:xNome/text()', doc, ns))[1]::text,
    ((xpath('//n:infNFe/n:ide/n:dhEmi/text()', doc, ns))[1]::text)::timestamptz,
    ((xpath('//n:infNFe/n:total/n:ICMSTot/n:vNF/text()', doc, ns))[1]::text)::numeric
  )
  on conflict (chave) do nothing
  returning id into v_id;

  return case when v_id is null then 'repetida' else 'nova' end;
end;
$$;

revoke all on function public._nfe_store(text, text) from public, anon, authenticated;
