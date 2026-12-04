-- Migration 025: NFS-e no formato "TNFSe" (Prefeitura Moderna)
--
-- A Codema/Suvesa (Scania) manda as notas de serviço de oficina pela Comarch
-- (edi-noreply@edoc-online.com) num XML próprio da prefeitura (Três Cachoeiras), sem
-- namespace: <TNFSe> com ChaveAcesso, TomadorServico, ValoresNota e a placa/KM em
-- InformacoesAdicionaisFisco. Entra como despesa, chave = ChaveAcesso.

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

  -- ---------- NFS-e "TNFSe" (Prefeitura Moderna; Codema/Scania pela Comarch) ----------
  if xpath_exists('/TNFSe', doc) then
    v_chave := (xpath('/TNFSe/ChaveAcesso/text()', doc))[1]::text;
    v_dest  := (xpath('/TNFSe/TomadorServico/CpfCnpj/text()', doc))[1]::text;
    if v_chave is null then return 'ignorada: NFS-e sem chave'; end if;
    if v_dest is distinct from gadi then return 'ignorada: tomador não é a Gadi'; end if;
    if coalesce((xpath('/TNFSe/DataHoraCancelamento/text()', doc))[1]::text, '') <> '' then
      return 'ignorada: NFS-e cancelada';
    end if;

    insert into public.nfe_inbox (chave, "schema", xml, origem, categoria, "emitenteCnpj", "emitenteNome", "dataEmissao", "valorTotal")
    values (
      v_chave, 'TNFSe', p_xml, p_origem, 'despesa',
      (xpath('/TNFSe/PrestadorServico/CpfCnpj/text()', doc))[1]::text,
      (xpath('/TNFSe/PrestadorServico/RazaoSocial/text()', doc))[1]::text,
      (select (case when d ~ '([+-]\d\d:\d\d|Z)$' then d else d || '-03:00' end)::timestamptz
         from (select (xpath('/TNFSe/DataHoraEmissaoNFSe/text()', doc))[1]::text d) x),
      ((xpath('/TNFSe/ValoresNota/TotalValorNominalNota/text()', doc))[1]::text)::numeric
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
