// GET /api/historico?id=...  junta o histórico público (quando existe) com as fotos do painel.
import { exigirSenha, json, ler, gravar, buscar, num } from "../lib/base.mjs";
import { somarTvl, poolsJupiter } from "../lib/coleta.mjs";

const DIAS = 90;
const LLAMA = { 4663: "robinhood", 1: "ethereum", 8453: "base", 42161: "arbitrum", 143: "monad", 999: "hyperliquid", 196: "xlayer", 137: "polygon", 10: "optimism" };
const dia = (s) => new Date(s * 1000).toISOString().slice(0, 10);

async function daMorpho(m, por, ini, fim, todos) {
  const sel = m.id.slice(7), [rede] = sel.split(":");
  const c = await ler("cache", {}), alvo = c.mercados?.[sel];
  const g = c.tokens?.[`${rede}:${alvo?.collateral_token?.toLowerCase()}`], d = c.tokens?.[`${rede}:${alvo?.loan_token?.toLowerCase()}`];
  if (!g || !d) return null;
  const precosDe = async (rede, token) => {
    if (!LLAMA[rede] || !token) return [];
    const p = await buscar(`https://coins.llama.fi/chart/${LLAMA[rede]}:${token}?span=${DIAS + 1}&period=1d`, { espera: 12000 }).catch(() => null);
    return (p?.coins ? Object.values(p.coins)[0]?.prices || [] : []).map((x) => [dia(x.timestamp), x.price]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  };
  // Token novo tem poucos dias de preço. Antes disso, usa o do mesmo ETF na Ethereum, ajustado para emendar no primeiro dia em comum.
  const irmao = todos.find((x) => x.protocolo === "Morpho" && x.ticker === m.ticker && x.id !== m.id && x.id.startsWith("morpho:1:"));
  const [r, precos, ref] = await Promise.all([
    buscar(`https://api.morpho.org/v0/blue/markets/${sel}/state/history?lookback=ninety_days`, { espera: 12000 }),
    precosDe(rede, alvo.collateral_token),
    rede === "1" ? [] : precosDe("1", c.mercados[irmao?.id.slice(7)]?.collateral_token),
  ]);
  let emenda = null;
  const comum = precos.find(([q]) => ref.some(([x]) => x === q));
  if (comum && ref[0][0] < precos[0][0]) {
    const fator = comum[1] / ref.find(([x]) => x === comum[0])[1];
    emenda = precos[0][0];
    precos.unshift(...ref.filter(([q]) => q < emenda).map(([q, v]) => [q, v * fator]));
  }
  // Preço do dia ou, se faltar, o do último dia anterior com preço.
  const precoEm = (q) => { let v = null; for (const [x, y] of precos) { if (x > q) break; v = y; } return v; };
  for (const x of r.data || []) {
    const q = dia(x.timestamp), livre = Math.max(0, (Number(x.total_supply_assets) - Number(x.total_borrow_assets)) / 10 ** d.d), preco = precoEm(q);
    por(q, { livre, tvl: preco ? somarTvl("isolado", (Number(x.total_collateral_assets) / 10 ** g.d) * preco, livre) : null });
  }
  return !precos.length ? "Morpho" : `Morpho e DefiLlama (preço${emenda ? `; antes de ${emenda.split("-").reverse().slice(0, 2).join("/")}, estimado pelo mesmo ETF na Ethereum` : ""})`;
}

async function daKamino(m, por, ini, fim) {
  const [, mercado, reserva] = m.id.split(":");
  const h = (r) => buscar(`https://api.kamino.finance/kamino-market/${mercado}/reserves/${r}/metrics/history?env=mainnet-beta&start=${dia(ini)}&end=${dia(fim)}&frequency=day`, { espera: 12000 });
  const [d, g] = await Promise.all([h(m.reservaDivida).catch(() => null), h(reserva).catch(() => null)]);
  if (!d && !g) return null;
  for (const p of d?.history || []) por(p.timestamp.slice(0, 10), { taxa: num(p.metrics.borrowInterestAPY), livre: num(p.metrics.actualAvailableLiquidityUsd) });
  for (const p of g?.history || []) por(p.timestamp.slice(0, 10), { tvl: num(p.metrics.depositTvl) });
  return "Kamino";
}

// O DefiLlama publica, para a Jupiter, a garantia já descontada da dívida. É outra conta, então vira outra linha.
async function daJupiter(m, por, ini) {
  let mapa = await ler("llama");
  if (!mapa) { mapa = poolsJupiter((await buscar("https://yields.llama.fi/pools", { espera: 20000 })).data); await gravar("llama", mapa); }
  const pool = mapa[`${m.token}/${m.dividaToken}`.toLowerCase()];
  if (!pool) return null;
  const r = await buscar(`https://yields.llama.fi/chart/${pool}`, { espera: 12000 });
  for (const p of r.data || []) if (Date.parse(p.timestamp) / 1000 >= ini) por(p.timestamp.slice(0, 10), { liquida: num(p.tvlUsd) });
  return "DefiLlama (garantia menos dívida)";
}

async function daLista(m, por, ini, fim) {
  const r = await buscar(`https://api.lista.org/api/moolah/market/borrowRate/${m.id.split(":")[2]}?startTime=${ini}&endTime=${fim}`);
  for (const p of r.data || []) por(dia(p.chartTime), { taxa: num(p.rate) });
  return "Lista (só a taxa)";
}

export default async (req) => {
  const erro = exigirSenha(req);
  if (erro) return erro;
  const id = new URL(req.url).searchParams.get("id") || "";
  const todos = (await ler("mercados"))?.mercados || [], m = todos.find((x) => x.id === id);
  if (!m) return json({ erro: "Mercado não encontrado." }, 404);
  const pontos = {};
  const por = (d, o) => { const p = (pontos[d] ||= {}); for (const [k, v] of Object.entries(o)) if (v !== null && v !== undefined) p[k] = v; };
  const fim = Math.floor(Date.now() / 1000), ini = fim - DIAS * 86400;
  let origem = null;
  try {
    const f = { Morpho: daMorpho, Kamino: daKamino, "Jupiter Lend": daJupiter, Lista: daLista }[m.protocolo];
    if (f) origem = await f(m, por, ini, fim, todos);
  } catch (e) { console.log(`Histórico de ${m.protocolo}:`, e.message); }
  const meses = [];
  for (let i = 0; i < 7; i++) { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - i); meses.push(d.toISOString().slice(0, 7)); }
  for (const h of await Promise.all(meses.map((x) => ler(`hist/${x}`, {}))))
    for (const [d, v] of Object.entries(h)) {
      const x = v[id];
      if (!x) continue;
      // O histórico público do TVL tem preferência, para a linha não misturar duas fontes.
      const tvl = pontos[d]?.tvl ?? somarTvl(m.pool, x[3], x[1]);
      por(d, { taxa: x[0], livre: x[1], tvl });
      if (m.protocolo === "Jupiter Lend" && x[3] !== null && x[2] !== null) por(d, { liquida: pontos[d].liquida ?? x[3] - x[2] });
    }
  return json({ id, origem, pontos: Object.entries(pontos).sort(([a], [b]) => (a < b ? -1 : 1)).map(([d, p]) => ({ d, ...p })) });
};
export const config = { path: "/api/historico" };
