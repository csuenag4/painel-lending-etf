// Uma função por protocolo. Todas devolvem mercados no mesmo formato.
// Taxas e limites são frações (0,04 = 4%). Valores em dólares.
import { buscar, emLotes, num, inteiro } from "./base.mjs";
import { reconhecer, ehDolar } from "./tokens.mjs";

export const REDES_MORPHO = {
  4663: "Robinhood Chain", 1: "Ethereum", 8453: "Base", 42161: "Arbitrum", 143: "Monad", 999: "HyperEVM",
  196: "X Layer", 10: "Optimism", 137: "Polygon", 130: "Unichain", 5042: "Arc", 988: "Stable", 4217: "Tempo", 747474: "Katana", 480: "World Chain",
};
const SLUG_MORPHO = { 4663: "robinhood-chain", 1: "ethereum", 8453: "base", 42161: "arbitrum", 143: "monad", 999: "hyperevm", 137: "polygon", 10: "optimism", 130: "unichain" };
const MORPHO = "https://api.morpho.org";
const ANO = 31536000;

const linha = (x) => ({
  incentivo: null, penalidade: null, garantiaUsd: null, dividaUsd: null, livreUsd: null, uso: null, preco: null, obs: null, pool: "isolado", ...x,
});

/* ---------- Morpho ---------- */
// Taxa atual da curva adaptativa: alvo de 90% de uso e inclinação 4 (documentação do IRM da Morpho).
export function taxaMorpho(rateAtTargetWad, uso) {
  const alvo = 0.9, k = 4, r = Number(rateAtTargetWad) / 1e18;
  const erro = uso > alvo ? (uso - alvo) / (1 - alvo) : (uso - alvo) / alvo;
  const coef = erro < 0 ? 1 - 1 / k : k - 1;
  return Math.expm1(r * (coef * erro + 1) * ANO);
}
export const penalidadeMorpho = (lltv) => Math.min(1.15, 1 / (0.3 * lltv + 0.7)) - 1;

const SEMENTES_MORPHO = [
  // Mercados de ETF na Ethereum conhecidos em 24/12/2026.
  "1:0x526d6d2e334afcb8ffc183eba1bdb1ed58e5a71fa9bd1a75a95eb71c6808081f",
  "1:0x04b580ba9e6e886b67e47265cc8e314820123d5683563bb24097ad80513d6e4f",
];

async function listarMorpho(rede) {
  const saida = [];
  let cursor = null;
  for (let p = 0; p < 5; p++) {
    const u = `${MORPHO}/v1/blue/markets?chain_id=${rede}&listed=true&limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
    const r = await buscar(u);
    saida.push(...(r.data || []));
    cursor = r.cursor;
    if (!cursor) break;
  }
  return saida;
}

// cache: { tokens: {"rede:endereco": {s,n,d}}, mercados: {"rede:id": {...}} }
export async function morpho({ cache, profunda = false }) {
  cache.tokens ||= {}; cache.mercados ||= {};
  const redes = profunda || !cache.varreu ? Object.keys(REDES_MORPHO) : ["4663", "1"];
  const listas = await emLotes(redes, 6, listarMorpho);
  if (listas.every((l) => !Array.isArray(l))) throw new Error(listas[0]?.falhou || "Morpho sem resposta");
  const achados = [];
  listas.forEach((l) => Array.isArray(l) && achados.push(...l));
  const vistos = new Set(achados.map((m) => `${m.chain_id}:${m.market_id}`));
  for (const s of SEMENTES_MORPHO) {
    if (vistos.has(s)) continue;
    if (cache.mercados[s]) achados.push(cache.mercados[s]);
    else { try { achados.push((await buscar(`${MORPHO}/v0/blue/markets/${s}`)).data); } catch { /* segue sem ele */ } }
  }
  // Mercados já conhecidos em redes que não foram listadas agora.
  for (const [k, m] of Object.entries(cache.mercados)) if (!vistos.has(k) && !redes.includes(String(m.chain_id))) achados.push(m);

  // Nome e casas decimais dos tokens novos (Robinhood Chain primeiro).
  const chave = (r, e) => `${r}:${e.toLowerCase()}`;
  const faltam = [];
  for (const m of achados) for (const e of [m.collateral_token, m.loan_token]) {
    if (!e || /^0x0+$/.test(e)) continue;
    const c = chave(m.chain_id, e);
    if (!cache.tokens[c] && !faltam.includes(c)) faltam.push(c);
  }
  faltam.sort((a, b) => (b.startsWith("4663:") ? 1 : 0) - (a.startsWith("4663:") ? 1 : 0));
  const lote = faltam.slice(0, profunda ? 220 : 60);
  const infos = await emLotes(lote, 10, (c) => buscar(`${MORPHO}/v0/tokens/${c}`));
  infos.forEach((r, i) => {
    if (r?.data) cache.tokens[lote[i]] = { s: r.data.symbol || "", n: r.data.name || "", d: r.data.decimals ?? 18 };
    else if (r?.status === 404) cache.tokens[lote[i]] = { s: "", n: "", d: 18 };
  });
  cache.varreu = true;
  cache.pendentes = faltam.filter((c) => !cache.tokens[c]).length;

  const alvos = [];
  const naLista = new Set();
  for (const m of achados) {
    const id = `${m.chain_id}:${m.market_id}`;
    if (naLista.has(id)) continue;
    const g = cache.tokens[chave(m.chain_id, m.collateral_token)], d = cache.tokens[chave(m.chain_id, m.loan_token)];
    if (!g || !d || !ehDolar(d.s)) continue;
    const t = reconhecer(g.s, g.n, { fonte: "morpho" });
    if (!t) continue;
    naLista.add(id);
    cache.mercados[id] = { chain_id: m.chain_id, market_id: m.market_id, loan_token: m.loan_token, collateral_token: m.collateral_token, oracle_address: m.oracle_address, lltv_wad: m.lltv_wad };
    alvos.push({ id, m, g, d, t });
  }
  const detalhes = await emLotes(alvos, 8, async ({ id, m }) => {
    const [estado, oraculo, hist] = await Promise.all([
      buscar(`${MORPHO}/v0/blue/markets/${id}/state`),
      buscar(`${MORPHO}/v0/oracles/${m.chain_id}:${m.oracle_address}/state`).catch(() => null),
      buscar(`${MORPHO}/v0/blue/markets/${id}/state/history?lookback=one_day`).catch(() => null),
    ]);
    return { e: estado.data, preco: oraculo?.data?.price, h: hist?.data?.at(-1) };
  });
  const mercados = [];
  alvos.forEach(({ id, m, g, d, t }, i) => {
    const x = detalhes[i];
    if (!x || x.falhou || !x.e) return;
    const oferta = inteiro(x.e.total_supply_assets, d.d), divida = inteiro(x.e.total_borrow_assets, d.d);
    const uso = oferta > 0 ? divida / oferta : 0;
    const lltv = Number(m.lltv_wad) / 1e18;
    const preco = x.preco ? Number(x.preco) / 10 ** (36 + d.d - g.d) : null;
    const garantia = x.h ? inteiro(x.h.total_collateral_assets, g.d) : null;
    mercados.push(linha({
      ende: m.collateral_token, casas: g.d, dende: m.loan_token, dcasas: d.d,
      id: `morpho:${id}`, protocolo: "Morpho", rede: REDES_MORPHO[m.chain_id] || `Rede ${m.chain_id}`, ...t, token: g.s, nome: g.n, dividaToken: d.s,
      taxa: taxaMorpho(x.e.rate_at_target_per_second_wad, uso), ltvMax: lltv, ltvLiq: lltv, penalidade: penalidadeMorpho(lltv),
      garantiaUsd: garantia !== null && preco ? garantia * preco : null, dividaUsd: divida, livreUsd: Math.max(0, oferta - divida), uso, preco,
      obs: "O livre é o que está parado neste mercado agora. O app da Morpho pode mostrar mais, porque alguns cofres realocam dinheiro sob demanda.",
      link: SLUG_MORPHO[m.chain_id] ? `https://app.morpho.org/${SLUG_MORPHO[m.chain_id]}/variable/${m.market_id}` : "https://app.morpho.org",
    }));
  });
  if (alvos.length && !mercados.length) throw new Error("Morpho não devolveu o estado dos mercados");
  return mercados;
}

/* ---------- Leitura de contratos (Lista) ---------- */
export const MOOLAH = {
  robinhood: { contrato: "0xE4153Eb04417bE05b8d6B2222E4Cdd8AE674ee76", rpc: "https://rpc.mainnet.chain.robinhood.com", divida: 6 },
  bsc: { contrato: "0x8F73b65B4caAf64FBA2aF91cC5D4a2A1318E5D8C", rpc: "https://bsc-dataseed.bnbchain.org", divida: 18 },
};
// chamadas: [{ para, dados }]. Devolve os resultados na mesma ordem.
export async function lerContratos(rpc, chamadas) {
  const saida = [];
  for (let i = 0; i < chamadas.length; i += 40) {
    const parte = chamadas.slice(i, i + 40);
    const r = await buscar(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(parte.map((c, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [{ to: c.para, data: c.dados }, "latest"] }))) });
    const l = Array.isArray(r) ? r : [r];
    const falha = l.find((x) => x.error);
    if (falha) throw new Error(`contrato da Lista: ${falha.error.message}`);
    saida.push(...parte.map((_, k) => l.find((x) => x.id === k)?.result));
  }
  return saida;
}
// A API da Lista não informa a garantia. O saldo do token no contrato é a garantia depositada nele.
async function garantiasLista(mercados, cache) {
  cache.listaTokens ||= {}; cache.listaDivida ||= {};
  const faltam = mercados.filter((m) => !cache.listaTokens[m.id] || !cache.listaDivida[m.id]).slice(0, 60);
  const r = await emLotes(faltam, 8, (m) => buscar(`https://api.lista.org/api/moolah/market/${m.id.split(":")[2]}`));
  const ende = (x) => /^0x[0-9a-fA-F]{40}$/.test(x || "");
  r.forEach((x, i) => { const d = x?.data || {}; if (ende(d.collateralToken)) cache.listaTokens[faltam[i].id] = d.collateralToken.toLowerCase(); if (ende(d.loanToken)) cache.listaDivida[faltam[i].id] = d.loanToken.toLowerCase(); });
  for (const [rede, c] of Object.entries(MOOLAH)) {
    const grupos = {};
    for (const m of mercados) if (m.id.startsWith(`lista:${rede}:`) && cache.listaTokens[m.id]) (grupos[cache.listaTokens[m.id]] ||= []).push(m);
    const tokens = Object.keys(grupos);
    if (!tokens.length) continue;
    try {
      const dono = c.contrato.slice(2).toLowerCase().padStart(64, "0");
      const r = await lerContratos(c.rpc, tokens.flatMap((t) => [{ para: t, dados: "0x70a08231" + dono }, { para: t, dados: "0x313ce567" }]));
      const cheio = (x) => /^0x[0-9a-fA-F]{64}$/.test(x || "");
      tokens.forEach((t, i) => {
        const [saldo, casas] = [r[2 * i], r[2 * i + 1]];
        if (!cheio(saldo) || !cheio(casas)) return;
        const qtd = Number(BigInt(saldo)) / 10 ** Number(BigInt(casas));
        for (const m of grupos[t]) Object.assign(m, { ende: t, casas: Number(BigInt(casas)), dende: cache.listaDivida[m.id], dcasas: c.divida });
        // Com mais de um mercado para o mesmo token, o contrato não separa: só guarda a soma.
        for (const m of grupos[t]) if (grupos[t].length === 1) m.garantiaQtd = qtd; else { m.garantiaJuntaQtd = qtd; m.garantiaJuntaN = grupos[t].length; }
      });
    } catch (e) { console.log(`Garantia da Lista (${rede}):`, e.message); }
  }
}

/* ---------- Lista Lending ---------- */
const REDES_LISTA = { bsc: "BNB Chain", robinhood: "Robinhood Chain", ethereum: "Ethereum" };
export async function lista({ cache }) {
  const itens = [];
  for (const redes of ["robinhood,ethereum", "bsc"]) {
    for (let p = 1; p <= 5; p++) {
      const r = await buscar(`https://api.lista.org/api/moolah/borrow/markets?pageSize=50&page=${p}&chain=${redes}&zone=5&sort=liquidity&order=desc`);
      if (r.code !== "000000000") throw new Error("Lista respondeu com erro");
      const l = r.data?.list || [];
      itens.push(...l);
      if (l.length < 50) break;
    }
  }
  const vistos = new Set();
  const mercados = itens.flatMap((m) => {
    const rede = REDES_LISTA[m.chain] || m.chain;
    const t = reconhecer(m.collateral, "", { fonte: "lista", zona: m.zone, rede });
    if (!t || !ehDolar(m.loan) || vistos.has(m.id) || Number(m.termType) === 1) return [];
    vistos.add(m.id);
    const lltv = num(m.lltv), divida = num(m.totalBorrowAsset), inc = num(m.borrowEmissionApy);
    return [linha({
      id: `lista:${m.chain}:${m.id}`, protocolo: "Lista", rede, ...t, token: m.collateral, nome: "", dividaToken: m.loan,
      taxa: num(m.rate), incentivo: inc > 0 ? inc : null, ltvMax: lltv, ltvLiq: lltv,
      dividaUsd: divida, livreUsd: num(m.liquidityUsd), uso: num(m.utilization), cofres: Array.isArray(m.vaults) ? m.vaults.length : null,
      obs: inc > 0 ? "O incentivo é pago em token LISTA e pode acabar." : null,
      link: `https://lista.org/lending/market/${m.chain}/${m.id}`,
    })];
  });
  await garantiasLista(mercados, cache);
  return mercados;
}

/* ---------- Jupiter Lend (Solana) ---------- */
export const URL_JUPITER = () => (process.env.JUPITER_API_KEY ? "https://api.jup.ag/lend/v1" : "https://lite-api.jup.ag/lend/v1");
export const CABECALHO_JUPITER = () => (process.env.JUPITER_API_KEY ? { "x-api-key": process.env.JUPITER_API_KEY } : {});
export async function jupiter() {
  const v = await buscar(`${URL_JUPITER()}/borrow/vaults`, { headers: CABECALHO_JUPITER() });
  if (!Array.isArray(v)) throw new Error("Jupiter mudou o formato da resposta");
  return v.flatMap((x) => {
    const g = x.supplyToken || {}, d = x.borrowToken || {};
    const t = reconhecer(g.uiSymbol || g.symbol, g.name, { fonte: "jupiter" }) || reconhecer(g.uiSymbol || g.symbol, g.name, { fonte: "kamino" });
    if (!t || !ehDolar(d.uiSymbol || d.symbol) || x.metadata?.hidden) return [];
    const pg = num(g.price), pd = num(d.price) ?? 1;
    const divida = inteiro(x.totalBorrow, d.decimals) * pd, limite = inteiro(x.borrowLimit, d.decimals) * pd;
    return [linha({
      ende: g.address, casas: g.decimals,
      id: `jupiter:${x.id}`, protocolo: "Jupiter Lend", rede: "Solana", ...t, token: g.uiSymbol || g.symbol, nome: g.name || "", dividaToken: d.uiSymbol || d.symbol,
      taxa: num(x.borrowRate) / 1e4, ltvMax: num(x.collateralFactor) / 1e3, ltvLiq: num(x.liquidationThreshold) / 1e3, penalidade: num(x.liquidationPenalty) / 1e4,
      garantiaUsd: pg ? inteiro(x.totalSupply, g.decimals) * pg : null, dividaUsd: divida, livreUsd: inteiro(x.borrowable, d.decimals) * pd,
      uso: limite > 0 ? divida / limite : null, preco: pg, pool: "compartilhado",
      obs: "O dinheiro vem do pool comum da Jupiter. O livre é o teto deste cofre agora, que sobe aos poucos. O uso é sobre esse teto.",
      link: "https://jup.ag/lend/borrow?xStock=true",
    })];
  });
}

/* ---------- Kamino (Solana) ---------- */
const KAMINO = "https://api.kamino.finance";
const DE_ACOES = /stock|equit|opening bell|strcx|backpack/i;
export async function kamino({ cache, profunda = false }) {
  const todos = await buscar(`${KAMINO}/v2/kamino-market`);
  if (!Array.isArray(todos)) throw new Error("Kamino mudou o formato da resposta");
  cache.kaminoMercados ||= {}; cache.kaminoLiq ||= {};
  const alvo = todos.filter((m) => m.isVisibleInUi !== false && (profunda || DE_ACOES.test(m.name) || cache.kaminoMercados[m.lendingMarket]));
  const dados = await emLotes(alvo, 8, (m) => buscar(`${KAMINO}/kamino-market/${m.lendingMarket}/reserves/metrics?env=mainnet-beta`));
  if (dados.length && dados.every((d) => !Array.isArray(d))) throw new Error(dados[0]?.falhou || "Kamino sem resposta");
  const saida = [];
  alvo.forEach((m, i) => {
    const r = dados[i];
    if (!Array.isArray(r)) return;
    const acoes = r.map((x) => ({ x, t: reconhecer(x.liquidityToken, "", { fonte: "kamino" }) })).filter((a) => a.t && num(a.x.maxLtv) > 0);
    if (!acoes.length) return;
    cache.kaminoMercados[m.lendingMarket] = m.name;
    const dolares = r.filter((x) => ehDolar(x.liquidityToken) && num(x.totalSupplyUsd) > 0).sort((a, b) => num(b.totalSupplyUsd) - num(a.totalSupplyUsd));
    const d = dolares[0];
    if (!d) return;
    for (const { x, t } of acoes) saida.push({ m, x, t, d });
  });
  // Limite de liquidação só aparece no histórico da reserva. Muda pouco, então fica guardado por 1 dia.
  const hoje = new Date(), ini = new Date(hoje - 3 * 864e5), f = (z) => z.toISOString().slice(0, 10);
  const pedir = saida.filter(({ x }) => !(cache.kaminoLiq[x.reserve]?.em > Date.now() - 864e5)).slice(0, profunda ? 60 : 16);
  const hist = await emLotes(pedir, 8, ({ m, x }) =>
    buscar(`${KAMINO}/kamino-market/${m.lendingMarket}/reserves/${x.reserve}/metrics/history?env=mainnet-beta&start=${f(ini)}&end=${f(hoje)}&frequency=day`));
  hist.forEach((h, i) => {
    const u = h?.history?.at(-1)?.metrics;
    if (u) cache.kaminoLiq[pedir[i].x.reserve] = { em: Date.now(), liq: num(u.liquidationThreshold), pen: num(u.minLiquidationBonus) };
  });
  return saida.map(({ m, x, t, d }) => {
    const oferta = num(d.totalSupplyUsd), divida = num(d.totalBorrowUsd), l = cache.kaminoLiq[x.reserve];
    return linha({
      ende: x.liquidityTokenMint, casas: 8,
      emprestadaUsd: num(x.totalBorrowUsd),
      id: `kamino:${m.lendingMarket}:${x.reserve}`, protocolo: "Kamino", rede: "Solana", ...t, token: x.liquidityToken, nome: m.name, dividaToken: d.liquidityToken, reservaDivida: d.reserve,
      taxa: num(d.borrowApy), ltvMax: num(x.maxLtv), ltvLiq: l?.liq ?? null, penalidade: l?.pen ?? null,
      garantiaUsd: num(x.totalSupplyUsd), dividaUsd: null, livreUsd: Math.max(0, oferta - divida), uso: oferta > 0 ? divida / oferta : null,
      preco: num(x.totalSupply) > 0 ? num(x.totalSupplyUsd) / num(x.totalSupply) : null, pool: "compartilhado",
      obs: `O livre e o uso são do pool de ${d.liquidityToken} do ${m.name}, dividido entre todas as garantias. A Kamino não separa a dívida por ação.`,
      link: "https://kamino.com/borrow",
    });
  });
}

/* ---------- Aave V4 ---------- */
export const AAVE = "https://api.v4.aave.com/graphql";
export const gql = async (query, variables) => {
  const r = await buscar(AAVE, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ query, variables }) });
  if (r.errors?.length) throw new Error(`Aave: ${r.errors[0].message}`);
  return r.data;
};
export async function aave() {
  const { chains } = await gql(`{ chains(request: { query: { filter: ALL } }) { chainId name isTestnet } }`);
  const redes = chains.filter((c) => !c.isTestnet);
  const { reserves } = await gql(
    `query R($request: ReservesRequest!) { reserves(request: $request) {
      id canBorrow canUseAsCollateral chain { chainId name } spoke { name address }
      summary { supplied { amount { value } exchange(currency: USD) { value } } borrowed { exchange(currency: USD) { value } } borrowable { exchange(currency: USD) { value } } borrowApy { normalized } }
      settings { collateralFactor { normalized } maxLiquidationBonus { normalized } }
      status { frozen paused active } asset { underlying { address info { symbol name decimals categories } } } } }`,
    { request: { query: { chainIds: redes.map((c) => c.chainId) } } }
  );
  const grupos = {};
  for (const r of reserves) (grupos[`${r.chain.chainId}:${r.spoke.address}`] ||= []).push(r);
  const saida = [];
  for (const g of Object.values(grupos)) {
    const v = (r, k) => num(r.summary[k]?.exchange?.value) ?? 0;
    const d = g.filter((r) => r.canBorrow && ehDolar(r.asset.underlying.info.symbol)).sort((a, b) => v(b, "borrowable") - v(a, "borrowable"))[0];
    if (!d) continue;
    for (const r of g) {
      const i = r.asset.underlying.info;
      const t = reconhecer(i.symbol, i.name, { fonte: "aave", categorias: i.categories });
      if (!t || !r.canUseAsCollateral) continue;
      const cf = num(r.settings.collateralFactor.normalized) / 100, qtd = num(r.summary.supplied.amount.value);
      if (!cf) continue;
      const divida = v(d, "borrowed"), livre = v(d, "borrowable");
      saida.push(linha({
        ende: r.asset.underlying.address, casas: i.decimals, dende: d.asset.underlying.address, dcasas: d.asset.underlying.info.decimals,
        id: `aave:${r.chain.chainId}:${r.spoke.address}:${r.asset.underlying.address}`, protocolo: "Aave V4", rede: r.chain.name, ...t, token: i.symbol, nome: i.name, dividaToken: d.asset.underlying.info.symbol,
        taxa: num(d.summary.borrowApy.normalized) / 100, ltvMax: cf, ltvLiq: cf, penalidade: num(r.settings.maxLiquidationBonus.normalized) / 100,
        garantiaUsd: v(r, "supplied"), dividaUsd: null, livreUsd: livre, uso: divida + livre > 0 ? divida / (divida + livre) : null,
        preco: qtd > 0 ? v(r, "supplied") / qtd : null, pool: "compartilhado",
        obs: `${r.status.paused ? "Mercado pausado agora. " : ""}${r.status.frozen ? "Mercado congelado agora. " : ""}O livre é do pool de ${d.asset.underlying.info.symbol}, dividido entre todas as ações deste mercado.`,
        link: "https://pro.aave.com",
      }));
    }
  }
  return saida;
}

/* ---------- Fluid ---------- */
const REDES_FLUID = { 1: "Ethereum", 42161: "Arbitrum", 8453: "Base", 137: "Polygon", 56: "BNB Chain", 9745: "Plasma" };
export async function fluid() {
  const ids = Object.keys(REDES_FLUID);
  const r = await emLotes(ids, 6, (c) => buscar(`https://api.fluid.instadapp.io/v2/${c}/vaults`));
  if (r.every((x) => !Array.isArray(x))) throw new Error(r[0]?.falhou || "Fluid sem resposta");
  const saida = [];
  r.forEach((lst, i) => {
    if (!Array.isArray(lst)) return;
    for (const v of lst) {
      const g = v.supplyToken?.token0, d = v.borrowToken?.token0;
      if (!g?.symbol || !d?.symbol || v.supplyToken?.token1?.symbol || v.borrowToken?.token1?.symbol) continue;
      const t = reconhecer(g.symbol, g.name, { fonte: "fluid" });
      if (!t || !ehDolar(d.symbol)) continue;
      const pg = num(g.price), pd = num(d.price) ?? 1;
      const divida = inteiro(v.totalBorrow, d.decimals) * pd, limite = inteiro(v.borrowLimit, d.decimals) * pd, livre = inteiro(v.borrowable, d.decimals) * pd;
      saida.push(linha({
        ende: g.address, casas: g.decimals, dende: d.address, dcasas: d.decimals,
        id: `fluid:${ids[i]}:${v.id}`, protocolo: "Fluid", rede: REDES_FLUID[ids[i]], ...t, token: g.symbol, nome: g.name, dividaToken: d.symbol,
        taxa: num(v.borrowRate?.vault?.rate) / 1e4, ltvMax: num(v.collateralFactor) / 1e4, ltvLiq: num(v.liquidationThreshold) / 1e4, penalidade: num(v.liquidationPenalty) / 1e4,
        garantiaUsd: pg ? inteiro(v.totalSupply, g.decimals) * pg : null, dividaUsd: divida, livreUsd: livre, uso: limite > 0 ? divida / limite : null, preco: pg, pool: "compartilhado",
        obs: livre < 1 ? "Sem dinheiro disponível para tomar agora." : "O livre é o teto deste cofre agora. O uso é sobre esse teto.",
        link: `https://fluid.io/vaults/${ids[i]}/${v.id}`,
      }));
    }
  });
  return saida;
}
