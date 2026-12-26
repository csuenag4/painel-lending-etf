// Junta as fontes, guarda o último dado bom de cada uma, grava histórico e eventos do radar.
import { ler, gravar, buscar, diaBR, num } from "./base.mjs";
import * as F from "./fontes.mjs";
import { pareceEtf, EMISSORES } from "./tokens.mjs";

export const FONTES = [
  ["Morpho", F.morpho], ["Lista", F.lista], ["Jupiter Lend", F.jupiter], ["Kamino", F.kamino], ["Aave V4", F.aave], ["Fluid", F.fluid],
];
const comPrazo = (p, ms) => {
  let t;
  return Promise.race([p, new Promise((_, r) => { t = setTimeout(() => r(new Error("demorou demais para responder")), ms); })]).finally(() => clearTimeout(t));
};

export async function coletar({ profunda = false } = {}) {
  const [antes, cache] = await Promise.all([ler("mercados"), ler("cache", {})]);
  const agora = new Date().toISOString();
  const prazo = profunda ? 16000 : 25000;
  const r = await Promise.allSettled(FONTES.map(([, fn]) => comPrazo(fn({ cache, profunda }), prazo)));
  const fontes = {};
  let mercados = [];
  r.forEach((x, i) => {
    const nome = FONTES[i][0];
    if (x.status === "fulfilled") {
      fontes[nome] = { ok: true, em: agora, n: x.value.length };
      mercados.push(...x.value.map((m) => ({ ...m, em: agora })));
    } else {
      const velhos = (antes?.mercados || []).filter((m) => m.protocolo === nome);
      fontes[nome] = { ok: false, em: antes?.fontes?.[nome]?.em || null, erro: String(x.reason?.message || x.reason).slice(0, 140), n: velhos.length };
      mercados.push(...velhos.map((m) => ({ ...m, velho: true })));
    }
  });
  completarPrecos(mercados);
  mercados.forEach(calcularTvl);
  const dados = { em: agora, fontes, mercados, pendentes: cache.pendentes || 0 };
  if (Object.values(fontes).some((f) => f.ok)) {
    await Promise.all([gravar("mercados", dados), gravar("cache", cache)]);
    await radar(dados);
  }
  return dados;
}

// A Lista não informa o preço da garantia. Usa a mediana do mesmo ticker nos outros protocolos.
export function completarPrecos(mercados) {
  const por = {};
  for (const m of mercados) if (m.preco > 0 && !m.precoEstimado) (por[m.ticker] ||= []).push(m.preco);
  for (const m of mercados) {
    if (m.preco > 0 || !por[m.ticker]) continue;
    const l = por[m.ticker].sort((a, b) => a - b);
    m.preco = l[Math.floor(l.length / 2)];
    m.precoEstimado = true;
  }
}

// TVL: em mercado isolado, garantia depositada mais o dinheiro ainda livre (o emprestado já saiu).
// Em pool comum, só a garantia, porque o dinheiro livre é o mesmo para várias garantias e contaria em dobro.
export const somarTvl = (pool, garantia, livre) => (garantia === null || garantia === undefined ? null : pool === "isolado" ? garantia + (livre || 0) : garantia);
export function calcularTvl(m) {
  if (m.preco > 0 && m.garantiaQtd !== undefined) m.garantiaUsd = m.garantiaQtd * m.preco;
  if (m.preco > 0 && m.garantiaJuntaQtd !== undefined) m.garantiaJuntaUsd = m.garantiaJuntaQtd * m.preco;
  m.tvlUsd = somarTvl(m.pool, m.garantiaUsd, m.livreUsd);
}

export async function radar(dados) {
  const base = await ler("radar", { conhecidos: null, eventos: [], outros: {} });
  const okProt = new Set(Object.entries(dados.fontes).filter(([, f]) => f.ok).map(([n]) => n));
  const atuais = dados.mercados.filter((m) => okProt.has(m.protocolo));
  const primeira = !base.conhecidos;
  base.conhecidos ||= {};
  const novo = (tipo, m, texto) => base.eventos.unshift({ em: dados.em, tipo, etf: m.tipo === "ETF", texto, link: m.link || null });
  const prontos = new Set(base.prontos || []);
  for (const m of atuais) {
    const c = base.conhecidos[m.id];
    if (!c) {
      // Na primeira leitura boa de cada protocolo, tudo entra como ponto de partida, sem alarde.
      if (prontos.has(m.protocolo)) novo("entrou", m, `${m.token}/${m.dividaToken} na ${m.protocolo} (${m.rede})`);
      base.conhecidos[m.id] = { t: m.token, d: m.dividaToken, p: m.protocolo, r: m.rede, tipo: m.tipo, desde: dados.em, visto: dados.em };
    } else {
      if (c.saiu) { novo("voltou", m, `${m.token}/${m.dividaToken} na ${m.protocolo} (${m.rede})`); delete c.saiu; }
      c.visto = dados.em;
    }
  }
  const ids = new Set(atuais.map((m) => m.id));
  for (const [id, c] of Object.entries(base.conhecidos)) {
    // Só avisa a saída depois de 24 h sem aparecer, para não confundir com falha passageira.
    if (okProt.has(c.p) && !ids.has(id) && !c.saiu && Date.parse(dados.em) - Date.parse(c.visto) > 864e5) {
      c.saiu = dados.em;
      novo("saiu", { tipo: c.tipo }, `${c.t}/${c.d} na ${c.p} (${c.r})`);
    }
  }
  for (const p of okProt) prontos.add(p);
  // A varredura da Morpho termina aos poucos: enquanto faltar token, os achados contam como base inicial.
  if (dados.pendentes > 0 && !base.morphoPronta) prontos.delete("Morpho"); else if (okProt.has("Morpho")) base.morphoPronta = true;
  base.prontos = [...prontos];
  if (primeira) base.eventos.push({ em: dados.em, tipo: "início", etf: false, texto: "Primeira leitura do painel. O radar avisa a partir daqui." });
  base.eventos = base.eventos.slice(0, 200);
  base.em = dados.em;
  await gravar("radar", base);
}

// Liga cada cofre da Jupiter ("SPYx/USDC") ao histórico dele no DefiLlama.
export const poolsJupiter = (l) => Object.fromEntries((l || []).filter((p) => p.project === "jupiter-lend" && p.poolMeta?.includes("/")).map((p) => [p.poolMeta.toLowerCase(), p.pool]));

// Procura ETFs tokenizados em protocolos que o painel ainda não lê direto.
const JA_LIDOS = /^(morpho|lista-lending|jupiter-lend|kamino-lend|aave-v4|fluid-lending)/i;
export async function radarOutros() {
  const r = await buscar("https://yields.llama.fi/pools", { espera: 9000 });
  const base = await ler("radar", { conhecidos: null, eventos: [], outros: {} });
  const primeira = !base.outrosEm;
  const agora = new Date().toISOString();
  await gravar("llama", poolsJupiter(r.data));
  const outros = {};
  for (const p of r.data || []) {
    if (p.exposure !== "single" || JA_LIDOS.test(p.project)) continue;
    const e = pareceEtf(p.symbol);
    if (!e) continue;
    outros[p.pool] = { projeto: p.project, rede: p.chain, token: p.symbol, ticker: e.ticker, emissor: EMISSORES[e.emissor].nome, tvl: num(p.tvlUsd), apy: num(p.apy), link: `https://defillama.com/yields/pool/${p.pool}`, desde: base.outros?.[p.pool]?.desde || agora };
    if (!primeira && !base.outros?.[p.pool]) base.eventos.unshift({ em: agora, tipo: "fora do painel", etf: true, texto: `${p.symbol} em ${p.project} (${p.chain})`, link: outros[p.pool].link });
  }
  base.outros = outros; base.outrosEm = agora; base.eventos = base.eventos.slice(0, 200);
  await gravar("radar", base);
}

export async function gravarHistorico(dados) {
  const dia = diaBR(new Date(dados.em)), mes = dia.slice(0, 7);
  const h = await ler(`hist/${mes}`, {});
  h[dia] ||= {};
  const a = (x, c) => (x === null || x === undefined ? null : Number(x.toFixed(c)));
  for (const m of dados.mercados) {
    if (m.velho || !(m.tipo === "ETF" || (m.livreUsd || 0) + (m.dividaUsd || 0) > 25000)) continue;
    h[dia][m.id] = [a(m.taxa, 6), a(m.livreUsd, 0), a(m.dividaUsd, 0), a(m.garantiaUsd, 0), a(m.uso, 4)];
  }
  await gravar(`hist/${mes}`, h);
}
