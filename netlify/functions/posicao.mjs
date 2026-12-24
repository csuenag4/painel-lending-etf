// GET /api/posicao  lê as posições abertas nas carteiras cadastradas. Só leitura.
import { exigirSenha, json, ler, buscar, emLotes, num, inteiro } from "../lib/base.mjs";
import { gql, URL_JUPITER, CABECALHO_JUPITER } from "../lib/fontes.mjs";

const montar = (p) => {
  const ltv = p.garantiaUsd > 0 ? p.dividaUsd / p.garantiaUsd : null;
  const queda = p.dividaUsd > 0 ? (p.saude ? 1 - 1 / p.saude : ltv && p.ltvLiq ? 1 - ltv / p.ltvLiq : null) : null;
  return { ...p, ltv, queda };
};
const doMercado = (m) => ({ mercadoId: m.id, protocolo: m.protocolo, rede: m.rede, token: m.token, tipo: m.tipo, dividaToken: m.dividaToken, taxa: m.taxa, ltvLiq: m.ltvLiq, preco: m.preco, precoEstimado: !!m.precoEstimado, link: m.link });

async function posMorpho(w, mercados, cache) {
  const saida = [];
  const r = await buscar(`https://api.morpho.org/v0/blue/users/${w}/positions?limit=100`);
  const mapa = new Map(mercados.filter((m) => m.protocolo === "Morpho").map((m) => [m.id.slice(7).toLowerCase(), m]));
  for (const p of r.data || []) {
    const sel = `${p.chain_id}:${p.market_id}`, m = mapa.get(sel.toLowerCase());
    if (!m) continue; // só mercados de ações e ETFs
    const c = cache.mercados?.[sel], g = cache.tokens?.[`${p.chain_id}:${c?.collateral_token?.toLowerCase()}`], d = cache.tokens?.[`${p.chain_id}:${c?.loan_token?.toLowerCase()}`];
    if (!g || !d) continue;
    const x = (await buscar(`https://api.morpho.org/v0/blue/markets/${sel}/users/${w}/position`)).data;
    const qtd = inteiro(x.collateral_assets, g.d), divida = inteiro(x.borrow_assets, d.d);
    if (qtd > 0 || divida > 0) saida.push(montar({ ...doMercado(m), qtd, garantiaUsd: qtd * m.preco, dividaUsd: divida }));
  }
  return saida;
}

// Lista: lê direto do contrato Moolah, que segue o formato da Morpho.
const MOOLAH = {
  robinhood: { contrato: "0xE4153Eb04417bE05b8d6B2222E4Cdd8AE674ee76", rpc: "https://rpc.mainnet.chain.robinhood.com", divida: 6 },
  bsc: { contrato: "0x8F73b65B4caAf64FBA2aF91cC5D4a2A1318E5D8C", rpc: "https://bsc-dataseed.bnbchain.org", divida: 18 },
};
const SEL_POSICAO = "0x93c52062", SEL_MERCADO = "0x5c60e39a";
const palavra = (hex, i) => BigInt("0x" + hex.slice(2 + i * 64, 2 + (i + 1) * 64));
async function posLista(w, mercados) {
  const saida = [];
  for (const [rede, c] of Object.entries(MOOLAH)) {
    const ms = mercados.filter((m) => m.id.startsWith(`lista:${rede}:`));
    if (!ms.length) continue;
    const chamar = async (cargas) => {
      const r = await buscar(c.rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cargas.map((data, id) => ({ jsonrpc: "2.0", id, method: "eth_call", params: [{ to: c.contrato, data }, "latest"] }))) });
      const l = Array.isArray(r) ? r : [r];
      const falha = l.find((x) => x.error);
      if (falha) throw new Error(`contrato da Lista: ${falha.error.message}`);
      return cargas.map((_, i) => l.find((x) => x.id === i)?.result);
    };
    const dono = w.slice(2).toLowerCase().padStart(64, "0");
    const abertas = [];
    for (let i = 0; i < ms.length; i += 40) {
      const parte = ms.slice(i, i + 40);
      const r = await chamar(parte.map((m) => SEL_POSICAO + m.id.split(":")[2].slice(2) + dono));
      r.forEach((h, k) => { if (h && h.length >= 194 && (palavra(h, 1) > 0n || palavra(h, 2) > 0n)) abertas.push({ m: parte[k], cotas: palavra(h, 1), garantia: palavra(h, 2) }); });
    }
    if (!abertas.length) continue;
    const est = await chamar(abertas.map((a) => SEL_MERCADO + a.m.id.split(":")[2].slice(2)));
    abertas.forEach((a, i) => {
      const ativos = palavra(est[i], 2), cotas = palavra(est[i], 3);
      // Mesma conversão do contrato, com 1 ativo e 1e6 cotas virtuais, arredondada para cima.
      const bruto = (a.cotas * (ativos + 1n) + cotas + 1000000n - 1n) / (cotas + 1000000n);
      const qtd = Number(a.garantia) / 1e18, divida = Number(bruto) / 10 ** c.divida;
      saida.push(montar({ ...doMercado(a.m), qtd, garantiaUsd: a.m.preco ? qtd * a.m.preco : null, dividaUsd: divida }));
    });
  }
  return saida;
}

async function posAave(w) {
  const { chains } = await gql(`{ chains(request: { query: { filter: ALL } }) { chainId isTestnet } }`);
  const { userPositions } = await gql(
    `query P($r: UserPositionsRequest!) { userPositions(request: $r) { spoke { name chain { name } } healthFactor { current } totalCollateral(currency: USD) { current { value } } totalDebt(currency: USD) { current { value } } netBorrowApy { current { normalized } } averageCollateralFactor { normalized } } }`,
    { r: { user: w, filter: { chainIds: chains.filter((c) => !c.isTestnet).map((c) => c.chainId) } } }
  );
  return userPositions.filter((p) => num(p.totalCollateral.current.value) > 0).map((p) => {
    const cf = num(p.averageCollateralFactor?.normalized);
    return montar({ mercadoId: null, protocolo: "Aave V4", rede: p.spoke.chain.name, token: p.spoke.name, tipo: "Cesta", dividaToken: "US$", taxa: (num(p.netBorrowApy?.current?.normalized) ?? 0) / 100, ltvLiq: cf ? cf / 100 : null, qtd: null, garantiaUsd: num(p.totalCollateral.current.value), dividaUsd: num(p.totalDebt.current.value), saude: num(p.healthFactor?.current), link: "https://pro.aave.com" });
  });
}

async function posKamino(w, mercados) {
  const ms = [...new Set(mercados.filter((m) => m.protocolo === "Kamino").map((m) => m.id.split(":")[1]))];
  const r = await emLotes(ms, 4, (k) => buscar(`https://api.kamino.finance/kamino-market/${k}/users/${w}/obligations?env=mainnet-beta`));
  if (r.length && r.every((x) => x?.falhou)) throw new Error(r[0].falhou);
  return r.flatMap((l, i) => (Array.isArray(l) ? l : []).flatMap((o) => {
    const s = o.refreshedStats || {}, ref = mercados.find((m) => m.id.startsWith(`kamino:${ms[i]}:`));
    const g = num(s.userTotalDeposit), d = num(s.userTotalBorrow) ?? 0;
    return g > 0 ? [montar({ mercadoId: null, protocolo: "Kamino", rede: "Solana", token: ref?.nome || "Kamino", tipo: "Cesta", dividaToken: ref?.dividaToken || "US$", taxa: ref?.taxa ?? null, ltvLiq: num(s.liquidationLtv), qtd: null, garantiaUsd: g, dividaUsd: d, link: "https://kamino.com/portfolio" })] : [];
  }));
}

async function posJupiter(w, mercados) {
  const r = await buscar(`${URL_JUPITER()}/borrow/positions?users=${w}`, { headers: CABECALHO_JUPITER() });
  return (Array.isArray(r) ? r : []).flatMap((p) => {
    const m = mercados.find((x) => x.id === `jupiter:${p.vaultId ?? p.vault?.id}`), v = p.vault;
    if (!m || !v?.supplyToken) return [];
    const qtd = inteiro(p.supply, v.supplyToken.decimals), d = inteiro(p.borrow, v.borrowToken.decimals) * (num(v.borrowToken.price) ?? 1);
    return qtd > 0 ? [montar({ ...doMercado(m), qtd, garantiaUsd: qtd * (num(v.supplyToken.price) ?? m.preco), dividaUsd: d })] : [];
  });
}

export default async (req) => {
  const erro = exigirSenha(req);
  if (erro) return erro;
  const [{ carteiras }, dados, cache] = await Promise.all([ler("ajustes", { carteiras: [] }), ler("mercados"), ler("cache", {})]);
  const mercados = dados?.mercados || [];
  const tarefas = carteiras.flatMap((w) => (w.startsWith("0x")
    ? [["Morpho", w, () => posMorpho(w, mercados, cache)], ["Lista", w, () => posLista(w, mercados)], ["Aave V4", w, () => posAave(w)]]
    : [["Kamino", w, () => posKamino(w, mercados)], ["Jupiter Lend", w, () => posJupiter(w, mercados)]]));
  const r = await Promise.allSettled(tarefas.map(([, , f]) => f()));
  const posicoes = [], falhas = [];
  r.forEach((x, i) => {
    const [prot, w] = tarefas[i];
    if (x.status === "fulfilled") posicoes.push(...x.value.map((p) => ({ ...p, carteira: `${w.slice(0, 6)}…${w.slice(-4)}` })));
    else falhas.push(`${prot}: ${x.reason?.message || "sem resposta"}`);
  });
  posicoes.sort((a, b) => (a.queda ?? 9) - (b.queda ?? 9));
  return json({ em: new Date().toISOString(), carteiras: carteiras.length, posicoes, falhas });
};
export const config = { path: "/api/posicao" };
