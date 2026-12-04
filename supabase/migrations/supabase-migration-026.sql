-- Migration 026: notas em PDF (DANFE) — Codema/Scania peças
--
-- A Codema manda as notas de PEÇAS só em PDF (e-mail "Faturamento CODEMA", anexo
-- FATURA_*.pdf); o XML vem só para as de serviço. O Apps Script manda o PDF em base64
-- para cá e ele fica guardado em nfe_inbox (schema 'PDF', categoria 'despesa').
-- Quem lê o PDF é a tela "Despesas Recebidas" (pdf.js, função parseDanfe): se o layout
-- mudar e a leitura falhar, a nota aparece com aviso para revisar a função, e depois da
-- correção as pendentes são lidas de novo, porque o arquivo original continua aqui.
--
-- chave = 'PDF-' || md5 do arquivo: o mesmo PDF mandado duas vezes não duplica.
-- valorTotal fica vazio (só a tela sabe ler); dataEmissao = data do e-mail.

create or replace function public._nfe_store_pdf(p_pdf text, p_data timestamptz, p_origem text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
begin
  if p_pdf is null or length(p_pdf) > 6000000 then return 'ignorada: PDF vazio ou grande demais'; end if;
  if left(p_pdf, 5) <> 'JVBER' then return 'ignorada: não é PDF'; end if; -- base64 de "%PDF"

  insert into public.nfe_inbox (chave, "schema", xml, origem, categoria, "emitenteNome", "dataEmissao")
  values ('PDF-' || md5(p_pdf), 'PDF', p_pdf, p_origem, 'despesa', 'Nota em PDF', coalesce(p_data, now()))
  on conflict (chave) do nothing
  returning id into v_id;
  return case when v_id is null then 'repetida' else 'nova' end;
end;
$$;

revoke all on function public._nfe_store_pdf(text, timestamptz, text) from public, anon, authenticated;

-- Chamada pelo Apps Script (mesmo segredo do nfe_ingest).
create or replace function public.nfe_ingest_pdf(p_secret text, p_pdf text, p_data timestamptz default null, p_origem text default 'email')
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_secret is null or p_secret is distinct from
     (select decrypted_secret from vault.decrypted_secrets where name = 'nfe_ingest_secret') then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  return public._nfe_store_pdf(p_pdf, p_data, coalesce(p_origem, 'email'));
end;
$$;

revoke all on function public.nfe_ingest_pdf(text, text, timestamptz, text) from public;
grant execute on function public.nfe_ingest_pdf(text, text, timestamptz, text) to anon, authenticated;

-- Botão "Importar" da tela (só admin).
create or replace function public.nfe_upload_pdf(p_pdf text)
returns text
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select public.current_app_role()) is distinct from 'admin' then
    raise exception 'não autorizado' using errcode = '42501';
  end if;
  return public._nfe_store_pdf(p_pdf, now(), 'upload');
end;
$$;

revoke all on function public.nfe_upload_pdf(text) from public, anon;
grant execute on function public.nfe_upload_pdf(text) to authenticated;
