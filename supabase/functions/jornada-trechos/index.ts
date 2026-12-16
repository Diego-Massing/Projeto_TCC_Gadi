import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { CORS_HEADERS, getPositionsForDay, listVehiclePositions, mapWithConcurrency, normalizePlaca, sascarLogin, withRetry } from "../_shared/sascar.ts";
import type { GpsPoint } from "../_shared/sascar.ts";
import { getrakLogin, getrakTrechos, listGetrakVehicles, placaMercosul } from "../_shared/getrak.ts";
import type { Trecho } from "../_shared/getrak.ts";

// Jornada: trechos com motor ligado (ignição) de um caminhão no período, para a tela
// "Jornada" montar a jornada de cada dia. Fonte, nesta ordem:
//   1. New Rastreamento — trechos que o coletor do PC grava em jornada_trechos;
//   2. Getrak — relatório de deslocamentos (já vem em trechos);
//   3. Sascar — posições GPS do dia, juntando as posições seguidas com ignição ligada.
// Busca a partir do dia anterior, pra pegar trecho que atravessa a meia-noite.
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS_HEADERS, "Content-Type": "application/json" } });

const somaDias = (d: string, n: number) => new Date(Date.parse(d + "T12:00:00Z") + n * 86_400_000).toISOString().slice(0, 10);
function dias(de: string, ate: string): string[] {
  const out: string[] = [];
  for (let d = de; d <= ate; d = somaDias(d, 1)) out.push(d);
  return out;
}
// epoch ms → horário de Brasília "YYYY-MM-DDTHH:MM:SS"
const localSP = (ts: number) => new Date(ts - 3 * 3_600_000).toISOString().slice(0, 19);

/** Sascar: posições seguidas com ignição ligada viram um trecho; fecha na 1ª posição desligada. */
function trechosDasPosicoes(pts: GpsPoint[]): Trecho[] {
  const out: Trecho[] = [];
  let cur: GpsPoint[] | null = null;
  const fecha = () => {
    if (!cur || cur.length < 2) { cur = null; return; }
    let mov = 0, parado = 0;
    for (let i = 1; i < cur.length; i++) {
      const dt = (cur[i].ts - cur[i - 1].ts) / 1000;
      if (dt > 3600) continue; // buraco de sinal: não conta
      if (cur[i - 1].speed > 3) mov += dt; else parado += dt;
    }
    const odos = cur.map((p) => p.odo).filter((o): o is number => o != null && o > 0);
    out.push({
      ini: localSP(cur[0].ts), fim: localSP(cur[cur.length - 1].ts),
      mov_seg: Math.round(mov), parado_seg: Math.round(parado),
      km: odos.length > 1 ? Math.max(0, Math.round((odos[odos.length - 1] - odos[0]) * 10) / 10) : 0,
    });
    cur = null;
  };
  for (const p of pts) {
    if (p.ign) (cur ??= []).push(p);
    else if (cur) { cur.push(p); fecha(); }
  }
  fecha();
  return out;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS_HEADERS });
  try {
    const { truckId, dateFrom, dateTo } = await req.json();
    if (!truckId || !dateFrom || !dateTo || dateFrom > dateTo) return json({ error: "truckId, dateFrom e dateTo são obrigatórios" }, 400);
    if (Date.parse(dateTo) - Date.parse(dateFrom) > 35 * 86_400_000) return json({ error: "Período máximo: 35 dias" }, 400);

    const user = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: role } = await user.rpc("current_app_role");
    if (role !== "admin" && role !== "visualizador") return json({ error: "Sem permissão" }, 403);

    const { data: truck, error: tErr } = await user.from("trucks").select("id, placa").eq("id", truckId).single();
    if (tErr || !truck) return json({ error: "Caminhão não encontrado" }, 404);
    const placa = placaMercosul(normalizePlaca(truck.placa));
    const de = somaDias(dateFrom, -1);
    const hojeSP = localSP(Date.now()).slice(0, 10);
    const ate = dateTo < hojeSP ? dateTo : hojeSP;

    // 1. New Rastreamento (gravado pelo PC)
    {
      const { data, error } = await user.from("jornada_trechos")
        .select("placa, ini, fim, mov_seg, parado_seg, km, atualizado_em")
        .in("placa", [...new Set([normalizePlaca(truck.placa), placa])])
        .gte("ini", de).lt("ini", somaDias(ate, 1) + "T00:00:00").order("ini");
      if (error) throw error;
      const meus = data ?? [];
      if (meus.length) {
        const atualizado = meus.reduce((m: string, t: any) => (t.atualizado_em > m ? t.atualizado_em : m), "");
        const trechos = meus.map((t: any) => ({ ini: t.ini.slice(0, 19), fim: t.fim.slice(0, 19), mov_seg: t.mov_seg, parado_seg: t.parado_seg, km: Number(t.km) }));
        return json({ placa: truck.placa, fonte: "New Rastreamento", atualizado, trechos, diasSemDados: [] });
      }
    }

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const sm: Record<string, string> = {};
    for (const rpc of ["get_sascar_secrets", "get_tracker_secrets"]) {
      const { data, error } = await admin.rpc(rpc);
      if (error) throw error;
      for (const s of data ?? []) sm[s.name] = s.decrypted_secret;
    }

    // 2. Getrak (tem prioridade sobre a Sascar: caminhão que saiu dela às vezes continua listado lá)
    let getrakErro: string | null = null;
    try {
      const g = await getrakLogin(sm["getrak_client_basic"], sm["getrak_user"], sm["getrak_pass"]);
      const v = (await listGetrakVehicles(g)).find((x) => placaMercosul(x.plate) === placa);
      if (v) {
        const trechos = await withRetry(() => getrakTrechos(g, v.id, de, ate));
        return json({ placa: truck.placa, fonte: "Getrak", trechos: trechos.sort((a, b) => a.ini.localeCompare(b.ini)), diasSemDados: [] });
      }
    } catch (e) {
      getrakErro = e instanceof Error ? e.message : String(e);
    }

    // 3. Sascar
    let sascarErro: string | null = null;
    try {
      const s = await sascarLogin(sm["sascar_user"], sm["sascar_pass"]);
      const v = (await listVehiclePositions(s)).find((x) => placaMercosul(normalizePlaca(x.placa)) === placa);
      if (v) {
        const falhas: string[] = [];
        const porDia = await mapWithConcurrency(dias(de, ate), 3, async (d) => {
          try { return await withRetry(() => getPositionsForDay(s, v.identifierVehicle, d)); }
          catch (_e) { falhas.push(d); return [] as GpsPoint[]; }
        });
        const pts = porDia.flat().sort((a, b) => a.ts - b.ts);
        return json({ placa: truck.placa, fonte: "Sascar", trechos: trechosDasPosicoes(pts), diasSemDados: falhas.filter((d) => d >= dateFrom).sort() });
      }
    } catch (e) {
      sascarErro = e instanceof Error ? e.message : String(e);
    }

    const erros = [getrakErro && `Getrak: ${getrakErro}`, sascarErro && `Sascar: ${sascarErro}`].filter(Boolean);
    return json({ error: erros.length ? erros.join(" · ") : `A placa ${truck.placa} não foi encontrada nos rastreadores (o New Rastreamento só aparece depois que o coletor do PC rodar).` }, 422);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
