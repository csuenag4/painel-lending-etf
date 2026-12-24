// GET /api/historico?id=...  junta o histórico do protocolo (quando existe) com as fotos do painel.
import { exigirSenha, json, ler, buscar, num } from "../lib/base.mjs";
export default async (req) => {
  const erro = exigirSenha(req);
  if (erro) return erro;
  const id = new URL(req.url).searchParams.get("id") || "";
  const m = (await ler("mercados"))?.mercados.find((x) => x.id === id);
  if (!m) return json({ erro: "Mercado não encontrado." }, 404);
  const pontos = {};
  const por = (d, o) => { const p = (pontos[d] ||= {}); for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined) p[k] = v; };
  const dia = (s) => new Date(s * 1000).toISOString().slice(0, 10);
  let origem = null;
  try {
    const agora = Math.floor(Date.now() / 1000), ini = agora - 90 * 86400;
    if (m.protocolo === "Lista") {
      const r = await buscar(`https://api.lista.org/api/moolah/market/borrowRate/${id.split(":")[2]}?startTime=${ini}&endTime=${agora}`);
      for (const p of r.data || []) por(dia(p.chartTime), { taxa: num(p.rate) });
      origem = "Lista";
    } else if (m.protocolo === "Kamino") {
      const r = await buscar(`https://api.kamino.finance/kamino-market/${id.split(":")[1]}/reserves/${m.reservaDivida}/metrics/history?env=mainnet-beta&start=${dia(ini)}&end=${dia(agora)}&frequency=day`);
      for (const p of r.history || []) por(p.timestamp.slice(0, 10), { taxa: num(p.metrics.borrowInterestAPY), livre: num(p.metrics.actualAvailableLiquidityUsd) });
      origem = "Kamino";
    } else if (m.protocolo === "Morpho") {
      const sel = id.slice(7), [rede] = sel.split(":");
      const t = (await ler("cache", {})), alvo = t.mercados?.[sel];
      const casas = t.tokens?.[`${rede}:${alvo?.loan_token?.toLowerCase()}`]?.d;
      if (casas !== undefined) {
        const r = await buscar(`https://api.morpho.org/v0/blue/markets/${sel}/state/history?lookback=ninety_days`);
        for (const p of r.data || []) {
          const o = Number(p.total_supply_assets) / 10 ** casas, b = Number(p.total_borrow_assets) / 10 ** casas;
          por(dia(p.timestamp), { livre: Math.max(0, o - b) });
        }
        origem = "Morpho";
      }
    }
  } catch { /* sem histórico do protocolo: fica só o do painel */ }
  const meses = [];
  for (let i = 0; i < 7; i++) { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); meses.push(d.toISOString().slice(0, 7)); }
  for (const h of await Promise.all(meses.map((x) => ler(`hist/${x}`, {}))))
    for (const [d, v] of Object.entries(h)) if (v[id]) por(d, { taxa: v[id][0], livre: v[id][1] });
  return json({ id, origem, pontos: Object.entries(pontos).sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, p]) => ({ d, ...p })) });
};
export const config = { path: "/api/historico" };
