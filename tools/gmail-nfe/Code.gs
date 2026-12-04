// Frota Control — importa as notas fiscais que chegam por e-mail
//
// Roda dentro da conta Gmail da Gadi (script.google.com), a cada 15 min.
// Procura os e-mails dos postos (abastecimentos) e dos fornecedores de pneu, peças e
// oficina (despesas) com XML anexo e envia para o Supabase (função nfe_ingest).
// O banco separa sozinho: nota com diesel/arla vai para "Notas Recebidas", o resto
// para "Despesas Recebidas". Remessa de carcaça e nota de outro CNPJ são descartadas.
//
// Não altera nada no Gmail: o projeto só tem permissão de LEITURA (gmail.readonly
// no appsscript.json), então nenhum e-mail é marcado como lido, etiquetado ou movido.
// Nota repetida é ignorada pelo banco (a chave de acesso é única).
//
// Configuração (uma vez): Configurações do projeto → Propriedades do script →
//   NFE_SECRET = valor do segredo "nfe_ingest_secret" do Vault do Supabase.
// Depois rode a função "instalar" uma vez.

const SUPABASE_URL = 'https://gqoefhecnsayjxyoutzo.supabase.co';
// Chave pública (anon), a mesma do app — quem autoriza a gravação é o NFE_SECRET.
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imdxb2VmaGVjbnNheWp4eW91dHpvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzA5Njk3MTIsImV4cCI6MjA4NjU0NTcxMn0.WKJD2b59-pDXWXb0tDPPfXwu7GNncY_BHBjyBe9hY4k';

// Remetentes das notas. Para outro posto, acrescente o domínio aqui.
//   gbrambila.com.br      — Brambila (matriz e filiais: nffilial1@, nffilial3@...)
//   redegraal.com.br      — Auto Posto Petropen (Rede Graal)
//   rederussi.com.br      — Rede Russi (envios.rederussi.com.br)
// Só pega e-mail com anexo .xml; o banco descarta o que não for NF-e para a Gadi.
const BUSCA = '{from:gbrambila.com.br from:redegraal.com.br from:rederussi.com.br} has:attachment filename:xml';

// Fornecedores de despesas (pneu, peças, oficina). Para outro, acrescente o domínio aqui.
//   atualpneus.com.br            — Atual Pneus (NF-e de pneu; recapagem vem por NFS-e da prefeitura)
//   notafiscalmunicipal.com.br   — NFS-e de prefeitura (Atual Pneus Uruguaiana)
//   mailsap.com                  — Pneustore / Cantu (CPX Distribuidora)
//   hoff.com.br, redepneu.com.br — Hoff Pneus, Rede Pneu
//   zanottodiesel.com.br, brasdiesel.com.br, ronichaves.com.br, drugovich.com.br — peças
//   dicave.com.br                — Dicave Volvo (oficina, NFS-e)
//   dipesul.com.br               — Dipesul Volvo (peças; a placa vem na nota)
//   edoc-online.com              — Codema/Suvesa Scania (Comarch: NFS-e da oficina, com placa)
const BUSCA_DESPESAS = '{from:atualpneus.com.br from:notafiscalmunicipal.com.br from:mailsap.com from:hoff.com.br ' +
  'from:redepneu.com.br from:zanottodiesel.com.br from:brasdiesel.com.br from:ronichaves.com.br ' +
  'from:drugovich.com.br from:dicave.com.br from:dipesul.com.br from:edoc-online.com} has:attachment filename:xml';
// Notas de PEÇAS da Codema/Scania: só vêm em PDF (anexo FATURA_*.pdf do e-mail "Faturamento
// CODEMA"). Vão para nfe_ingest_pdf; quem lê o PDF é a tela "Despesas Recebidas".
const BUSCA_PDF = 'from:einvoicing.comarch.com has:attachment filename:pdf';
const PDF_ANEXO = /^FATURA_.*\.pdf$/i;
// Na primeira execução a busca de despesas começa aqui (não puxa o histórico inteiro).
const DESPESAS_DESDE = '2026/11/01';

function importarNotas() {
  const props = PropertiesService.getScriptProperties();
  const segredo = props.getProperty('NFE_SECRET');
  if (!segredo) throw new Error('Falta a propriedade NFE_SECRET (Configurações do projeto → Propriedades do script).');
  importar(segredo, props, BUSCA, 'ULTIMO_EMAIL_MS', '');
  // Marcador "V2": recomeça de DESPESAS_DESDE depois que Dipesul e Scania entraram na busca
  // (dez/2026). As notas que já estavam no banco voltam como "repetida" e são ignoradas.
  importar(segredo, props, BUSCA_DESPESAS, 'ULTIMO_DESPESA_V2_MS', DESPESAS_DESDE);
  importar(segredo, props, BUSCA_PDF, 'ULTIMO_PDF_MS', DESPESAS_DESDE, true);
}

// Busca a partir de 2 dias antes do último e-mail processado (margem de segurança;
// as repetidas o banco descarta). Primeira execução: desde `desde` (ou todo o histórico).
function importar(segredo, props, consulta, chave, desde, pdf) {
  const ultimo = Number(props.getProperty(chave) || 0);
  const busca = ultimo ? `${consulta} after:${Math.floor(ultimo / 1000) - 2 * 86400}`
    : (desde ? `${consulta} after:${desde}` : consulta);

  let novas = 0, repetidas = 0, maisRecente = ultimo;
  for (let inicio = 0; ; inicio += 100) {
    const threads = GmailApp.search(busca, inicio, 100);
    if (threads.length === 0) break;
    for (const thread of threads) {
      for (const msg of thread.getMessages()) {
        for (const anexo of msg.getAttachments()) {
          if (!(pdf ? PDF_ANEXO : /\.xml$/i).test(anexo.getName())) continue;
          const r = pdf
            ? rpc('nfe_ingest_pdf', { p_secret: segredo, p_pdf: Utilities.base64Encode(anexo.getBytes()), p_data: msg.getDate().toISOString(), p_origem: 'email' })
            : enviar(segredo, anexo.getDataAsString('UTF-8'));
          if (r === 'nova') novas++;
          else if (r === 'repetida') repetidas++;
          else console.log(`${anexo.getName()}: ${r}`); // ignorada: motivo
        }
        maisRecente = Math.max(maisRecente, msg.getDate().getTime());
      }
    }
  }

  // Só avança o marcador se tudo deu certo (um erro acima interrompe antes daqui).
  props.setProperty(chave, String(maisRecente));
  console.log(`${chave}: notas novas ${novas} | já existentes ${repetidas}`);
}

function enviar(segredo, xml) {
  return rpc('nfe_ingest', { p_secret: segredo, p_xml: xml, p_origem: 'email' });
}

function rpc(funcao, corpo) {
  const res = UrlFetchApp.fetch(`${SUPABASE_URL}/rest/v1/rpc/${funcao}`, {
    method: 'post',
    contentType: 'application/json',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` },
    payload: JSON.stringify(corpo),
    muteHttpExceptions: true,
  });
  if (res.getResponseCode() !== 200) throw new Error(`Supabase respondeu ${res.getResponseCode()}: ${res.getContentText().slice(0, 300)}`);
  return JSON.parse(res.getContentText()); // 'nova' | 'repetida' | 'ignorada: motivo'
}

// Rode uma vez: cria o agendamento a cada 15 minutos (e não duplica se rodar de novo).
function instalar() {
  ScriptApp.getProjectTriggers()
    .filter(t => t.getHandlerFunction() === 'importarNotas')
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('importarNotas').timeBased().everyMinutes(15).create();
  importarNotas();
}
