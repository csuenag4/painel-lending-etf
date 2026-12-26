// Mede e resume o risco de cada mercado com regras fixas, explicadas na aba Segurança.
import { ler, gravar, buscar, emLotes, num, diaBR } from "./base.mjs";
import { FICHAS, NOMES, PESQUISA } from "./protocolos.mjs";

const HORA = 3600000, DIA = 24 * HORA, VALE = 12 * HORA;
const KYBER = { Ethereum: "ethereum", Base: "base", Arbitrum: "arbitrum", "BNB Chain": "bsc", "Robinhood Chain": "robinhood", Monad: "monad", HyperEVM: "hyperevm", Polygon: "polygon", Optimism: "optimism", Unichain: "unichain" };
const USDC_SOLANA = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const porcento = (x) => `${(x * 100).toFixed(x < 0.1 ? 1 : 0).replace(".", ",")}%`;
const dolar = (x) => (x >= 1e6 ? `US$ ${(x / 1e6).toFixed(1).replace(".", ",")} mi` : `US$ ${Math.round(x / 1e3)} mil`);

/* ---------- Medições ---------- */
export const chaveVenda = (m) => (!m.ende || !(m.preco > 0) || !(m.casas >= 0) ? null : m.rede === "Solana" ? `Solana|${m.ende}|${USDC_SOLANA}` : KYBER[m.rede] && m.dende ? `${m.rede}|${m.ende}|${m.dende}`.toLowerCase() : null);

async function cotar(m, dolares) {
  const qtd = BigInt(Math.round((dolares / m.preco) * 1e6)) * 10n ** BigInt(m.casas) / 1000000n;
  if (m.rede === "Solana") {
    const k = process.env.JUPITER_API_KEY;
    const r = await buscar(`${k ? "https://api.jup.ag" : "https://lite-api.jup.ag"}/swap/v1/quote?inputMint=${m.ende}&outputMint=${USDC_SOLANA}&amount=${qtd}&slippageBps=5000`, { headers: k ? { "x-api-key": k } : {} });
    return num(r.outAmount) / Number(qtd);
  }
  const r = await buscar(`https://aggregator-api.kyberswap.com/${KYBER[m.rede]}/api/v1/routes?tokenIn=${m.ende}&tokenOut=${m.dende}&amountIn=${qtd}`, { headers: { "x-client-id": "painel-lending-etf" } });
  return num(r.data?.routeSummary?.amountOut) / Number(qtd);
}
// Simula vender a garantia: compara o preço médio de uma venda grande com o de uma de US$ 1 mil.
export async function medirVenda(m) {
  const base = await cotar(m, 1000);
  if (!(base > 0)) throw new Error("sem cotação de referência");
  const queda = async (v) => {
    try { const p = await cotar(m, v); return p > 0 ? Math.max(0, 1 - p / base) : 1; }
    catch (e) { if (e.status === 400 || e.status === 404) return 1; throw e; }
  };
  const q100 = await queda(1e5);
  return { q100, q1000: m.tipo === "ETF" ? await queda(1e6).catch(() => null) : null };
}
async function medirMorpho(m) {
  const u = `https://api.morpho.org/v0/blue/markets/${m.id.slice(7)}`;
  const [d, c] = await Promise.all([buscar(`${u}/borrow-positions?limit=1000`), buscar(`${u}/supply-positions?limit=1000`)]);
  const parte = (l, k) => { const v = (l || []).map((x) => Number(x[k])).filter((x) => x > 0), s = v.reduce((a, b) => a + b, 0); return s > 0 ? { maior: Math.max(...v) / s, n: v.length } : null; };
  return { devedor: parte(d.data, "borrow_assets"), credor: parte(c.data, "supply_assets") };
}
const temConc = (m) => m.protocolo === "Morpho" && m.dividaUsd > 1000;

function fila(mercados, risco) {
  const vistos = new Set(), l = [], velho = (x) => !x || Date.now() - Date.parse(x.em) > VALE;
  for (const m of mercados) {
    const k = chaveVenda(m), p = m.tipo === "ETF" ? 0 : 1;
    if (k && !vistos.has(k)) { vistos.add(k); if (velho(risco.vendas?.[k])) l.push({ t: "venda", k, m, p, em: risco.vendas?.[k]?.em || "" }); }
    if (temConc(m) && velho(risco.conc?.[m.id])) l.push({ t: "conc", k: m.id, m, p, em: risco.conc?.[m.id]?.em || "" });
  }
  return l.sort((a, b) => a.p - b.p || (a.em < b.em ? -1 : a.em > b.em ? 1 : 0));
}
// Só conta o que nunca foi medido ou venceu, entre os ETFs. As ações vão sendo medidas aos poucos.
export const pendentesRisco = (mercados, risco) => fila(mercados, risco || {}).filter((x) => x.p === 0).length;

export async function coletarRisco({ prazo = 20000, avisar = false } = {}) {
  const fim = Date.now() + prazo;
  const [dados, risco] = await Promise.all([ler("mercados"), ler("risco", {})]);
  if (!dados) return risco;
  risco.vendas ||= {}; risco.conc ||= {}; risco.notas ||= {};
  const parou = {};
  const medir = async ({ t, k, m }) => {
    const grupo = t === "venda" ? m.rede === "Solana" : "x";
    if (Date.now() > fim - 5000 || parou[grupo]) return;
    const em = new Date().toISOString(), alvo = t === "venda" ? risco.vendas : risco.conc;
    try { alvo[k] = { em, bom: em, ...(t === "venda" ? await medirVenda(m) : await medirMorpho(m)) }; }
    catch (e) {
      if (e.status === 429) { parou[grupo] = true; return; }
      alvo[k] = { ...alvo[k], em, erro: String(e.message).slice(0, 100) };
    }
  };
  const l = fila(dados.mercados, risco);
  const sol = l.filter((x) => x.t === "venda" && x.m.rede === "Solana"), resto = l.filter((x) => !sol.includes(x));
  await Promise.all([emLotes(sol, 2, medir), emLotes(resto, 5, medir), incidentes(risco), semanaPassada(risco)]);
  anexarRisco(dados.mercados, risco);
  if (avisar) await avisarPioras(dados.mercados, risco);
  risco.em = new Date().toISOString();
  await gravar("risco", risco);
  return risco;
}
// Invasões registradas pelo DefiLlama com o nome de um dos protocolos.
async function incidentes(risco) {
  if (risco.hacks && Date.now() - Date.parse(risco.hacks.em) < VALE) return;
  try {
    const r = await buscar("https://api.llama.fi/hacks", { espera: 12000 });
    if (!Array.isArray(r)) return;
    const l = [];
    for (const h of r) for (const [p, re] of Object.entries(NOMES)) if (re.test(h.name || "") && Date.now() - h.date * 1000 < 365 * DIA)
      l.push({ p, nome: String(h.name), data: new Date(h.date * 1000).toISOString().slice(0, 10), valor: num(h.amount), tecnica: h.technique ? String(h.technique) : null });
    risco.hacks = { em: new Date().toISOString(), lista: l };
  } catch (e) { console.log("Incidentes do DefiLlama:", e.message); }
}
// Garantia de uns 7 dias atrás, tirada das fotos diárias do painel.
async function semanaPassada(risco) {
  const dias = [7, 6, 8, 5, 9, 10].map((n) => diaBR(new Date(Date.now() - n * DIA)));
  const meses = [...new Set(dias.map((d) => d.slice(0, 7)))];
  const h = Object.assign({}, ...(await Promise.all(meses.map((x) => ler(`hist/${x}`, {})))));
  const d = dias.find((x) => h[x]);
  risco.semana = d ? { dia: d, g: Object.fromEntries(Object.entries(h[d]).map(([id, v]) => [id, v[3]])) } : null;
}
const PESO = { menos: 0, incompleto: 1, medio: 1, maior: 2 }, NOME_NOTA = { menos: "menos sinais", medio: "médio", maior: "maior" };
async function avisarPioras(mercados, risco) {
  const novos = [], em = new Date().toISOString();
  for (const m of mercados) {
    if (m.tipo !== "ETF") continue;
    const antes = risco.notas[m.id], agora = m.risco.nota;
    if (antes && antes !== "incompleto" && PESO[agora] > PESO[antes] && agora !== "incompleto")
      novos.push({ em, tipo: "risco subiu", etf: true, texto: `${m.token}/${m.dividaToken} na ${m.protocolo} (${m.rede}): de ${NOME_NOTA[antes]} para ${NOME_NOTA[agora]}. ${m.risco.resumo}`, link: m.link || null });
    risco.notas[m.id] = agora;
  }
  if (!novos.length) return;
  const base = await ler("radar", { conhecidos: null, eventos: [], outros: {} });
  base.eventos = [...novos, ...base.eventos].slice(0, 200);
  await gravar("radar", base);
}

/* ---------- Avaliação ---------- */
export function notaProtocolo(nome, risco) {
  const f = FICHAS[nome];
  if (!f) return { nivel: "sem", texto: "Protocolo sem ficha no painel." };
  const dias = (d) => (Date.now() - Date.parse(d)) / DIA;
  const h = (risco?.hacks?.lista || []).filter((x) => x.p === nome).sort((a, b) => (a.data < b.data ? 1 : -1))[0];
  const br = (d) => d.split("-").reverse().join("/");
  if (h && dias(h.data) < 365) return { nivel: dias(h.data) < 30 ? "alto" : "atencao", texto: `O DefiLlama registra um incidente em ${br(h.data)}${h.valor ? `, de ${dolar(h.valor)}` : ""} (${h.nome}).` };
  const i = f.incidentes.find((x) => x.peso === "atencao" && dias(x.data) < 365);
  if (i) return { nivel: "atencao", texto: `Em ${br(i.data)}: ${i.texto}` };
  if (f.desde && dias(f.desde) < 365) return { nivel: "atencao", texto: `No ar só desde ${br(f.desde)}, com menos de um ano de uso real.` };
  if (f.fixo) return { nivel: "atencao", texto: f.fixo };
  return { nivel: "ok", texto: "Sem perda nem trava geral conhecida nos últimos 12 meses." };
}
export const fichas = (risco) => Object.entries(FICHAS).map(([nome, f]) => {
  const n = notaProtocolo(nome, risco);
  return { nome, desenho: f.desenho, codigo: f.codigo, incidentes: f.incidentes.filter((i) => !n.texto.includes(i.texto)), links: f.links, pesquisa: PESQUISA, ...n };
});

export function avaliar(m, risco) {
  const s = [], por = (t, nivel, texto) => s.push({ t, nivel, texto });
  const p = notaProtocolo(m.protocolo, risco);
  por("Protocolo", p.nivel, p.texto);

  // Venda da garantia: o liquidante só age se perder menos que a multa.
  const v = risco?.vendas?.[chaveVenda(m)], vale = v?.bom && Date.now() - Date.parse(v.bom) < 3 * DIA;
  const multa = m.penalidade > 0 ? m.penalidade : 0.05, folga = m.ltvLiq ? 1 - m.ltvLiq : 0.2, grande = (m.garantiaToken ?? m.garantiaUsd) >= 1e6 && v?.q1000 !== null && v?.q1000 !== undefined;
  if (!vale) por("Venda da garantia", "sem", "Ainda não consegui medir quanto custa vender este token.");
  else {
    const n = v.q100 > multa || (grande && v.q1000 > folga) ? "alto" : v.q100 > multa / 2 || (grande && v.q1000 > multa) ? "atencao" : "ok";
    const diz = (q, nome) => (q >= 1 ? `não há comprador para ${nome}` : `vender ${nome} custa ${porcento(q)}`);
    let t = `Agora, ${diz(v.q100, "US$ 100 mil")}${v.q1000 !== null && v.q1000 !== undefined ? ` e ${diz(v.q1000, "US$ 1 mi")}` : ""}.`;
    if (n === "alto") t += v.q100 > multa ? " Passa da multa, então o liquidante pode não ter interesse em agir." : " Uma liquidação grande pode deixar dívida sem lastro.";
    const d = new Date(v.bom).getUTCDay();
    if (n !== "ok" && (d === 0 || d === 6)) t += " Medido no fim de semana, quando há menos compradores.";
    por("Venda da garantia", n, t);
  }
  // Concentração
  const c = risco?.conc?.[m.id];
  if (m.protocolo === "Morpho") {
    if (!temConc(m)) por("Concentração", "ok", "Quase não há dívida neste mercado.");
    else if (!c?.bom) por("Concentração", "sem", "Ainda não consegui ler as posições.");
    else {
      const d = c.devedor, k = c.credor, gd = m.dividaUsd > 5e4;
      const n = d?.maior > 0.8 && gd ? "alto" : (d?.maior > 0.5 && gd) || k?.maior > 0.8 ? "atencao" : "ok";
      por("Concentração", n, `${d ? `O maior devedor tem ${porcento(d.maior)} da dívida, entre ${d.n}.` : ""}${k ? ` O maior credor tem ${porcento(k.maior)} do dinheiro${k.maior > 0.8 ? ", e se ele sair a taxa dispara" : ""}.` : ""}`.trim());
    }
  } else if (m.protocolo === "Lista" && m.cofres) por("Concentração", m.cofres === 1 ? "atencao" : "ok", m.cofres === 1 ? "Só um cofre empresta aqui. Se ele sair, o dinheiro acaba. A Lista não publica as posições dos devedores." : `${m.cofres} cofres emprestam aqui. A Lista não publica as posições dos devedores.`);
  else por("Concentração", "nd", "O protocolo não publica as posições de cada carteira.");
  // Uso
  if (m.livreUsd !== null && m.livreUsd < 1e4) por("Dinheiro livre", m.livreUsd < 100 ? "alto" : "atencao", m.livreUsd < 100 ? "Não há dinheiro para tomar agora." : "Menos de US$ 10 mil livres para tomar.");
  else if (m.uso === null || m.uso === undefined) por("Dinheiro livre", "sem", "Uso não informado.");
  else por("Dinheiro livre", m.uso > 0.98 ? "alto" : m.uso > 0.9 ? "atencao" : "ok", `${porcento(m.uso)} em uso${m.uso > 0.9 ? ", então a taxa pode disparar e quem emprestou pode não sacar na hora" : ""}.`);
  // Tamanho e uso real
  const g = m.garantiaUsd ?? null, pouco = m.pool === "isolado" && m.dividaUsd !== null && m.dividaUsd < 2e4;
  if (g === null && !pouco) por("Tamanho", "sem", "Garantia deste mercado não separada pelo contrato.");
  else {
    const n = pouco || (g !== null && g < 1e5) ? "atencao" : "ok";
    por("Tamanho", n, `${g !== null ? `${dolar(g)} em garantia. ` : ""}${pouco ? `Quase sem uso: só ${dolar(m.dividaUsd)} emprestados.` : n === "atencao" ? "Mercado pequeno, pouco testado." : "Mercado com uso real."}${m.uso < 0.1 && m.taxa < 0.02 ? " A taxa baixa é reflexo disso e deve subir se o dinheiro parado sair." : ""}`);
  }
  // Saída de garantia em 7 dias
  const a = risco?.semana?.g?.[m.id];
  if (a > 1e4 && g !== null) { const q = 1 - g / a; por("Últimos 7 dias", q > 0.6 ? "alto" : q > 0.3 ? "atencao" : "ok", q > 0.02 ? `A garantia caiu ${porcento(q)}.` : q < -0.02 ? `A garantia subiu ${porcento(-q)}.` : "Garantia estável."); }
  else por("Últimos 7 dias", "cedo", "O painel ainda não tem uma semana de fotos deste mercado.");

  const alto = s.filter((x) => x.nivel === "alto"), at = s.filter((x) => x.nivel === "atencao"), sem = s.some((x) => x.nivel === "sem");
  // Quem esconde a concentração não ganha nota boa se já houver outro ponto de atenção.
  const opaco = s.some((x) => x.t === "Concentração" && x.nivel === "nd");
  const nota = alto.length ? "maior" : at.length >= 2 || (at.length && opaco) ? "medio" : sem ? "incompleto" : "menos";
  const lista = (l) => l.map((x) => x.t.toLowerCase()).join(", ").replace(/, ([^,]*)$/, " e $1");
  const resumo = alto.length ? `O que mais pesa: ${lista(alto)}.` : at.length ? `Pede atenção: ${lista(at)}.` : sem ? "Falta medir parte dos sinais." : "Nenhum sinal de alerta nas medições.";
  const fim = opaco ? " Não dá para ver a concentração." : "";
  return { nota, resumo: resumo + fim, sinais: s, em: v?.bom || null };
}
export function anexarRisco(mercados, risco) {
  // O mesmo token costuma ser garantia em vários lugares, e uma queda liquida todos juntos.
  const soma = {}, k = (m) => (m.ende ? `${m.rede}|${m.ende}`.toLowerCase() : null);
  for (const m of mercados) if (k(m)) soma[k(m)] = (soma[k(m)] || 0) + (m.garantiaUsd || 0);
  for (const m of mercados) { m.garantiaToken = k(m) ? soma[k(m)] : m.garantiaUsd; m.risco = avaliar(m, risco); }
}
