"use strict";
const $ = (s) => document.querySelector(s), $$ = (s) => [...document.querySelectorAll(s)];
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const elo = (u) => (/^https:\/\//.test(u || "") ? esc(u) : "#");
const guarda = {
  ler(k) { try { return localStorage.getItem(k) ?? sessionStorage.getItem(k); } catch { return null; } },
  por(k, v, fixo = true) { try { (fixo ? localStorage : sessionStorage).setItem(k, v); } catch {} },
  tirar(k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch {} },
};
const nf = (c) => new Intl.NumberFormat("pt-BR", { minimumFractionDigits: c, maximumFractionDigits: c });
const pct = (x, c = 2) => (x === null || x === undefined ? "n/d" : `${nf(c).format(x * 100)}%`);
const usd = (x) => {
  if (x === null || x === undefined) return "n/d";
  if (x >= 1e9) return `US$ ${nf(2).format(x / 1e9)} bi`;
  if (x >= 1e6) return `US$ ${nf(2).format(x / 1e6)} mi`;
  if (x >= 1e4) return `US$ ${nf(0).format(x / 1e3)} mil`;
  return `US$ ${nf(0).format(x)}`;
};
const cheio = (x) => (x === null || x === undefined ? "n/d" : `US$ ${nf(x < 100 && x % 1 ? 2 : 0).format(x)}`);
const quando = (iso) => (iso ? new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso)) : "nunca");
const ACESSO = { livre: "Sem veto ao Brasil", condicional: "Só qualificado", vetado: "Vetado ao Brasil", incerto: "Acesso incerto" };

let senha = guarda.ler("senha") || "", D = null, tipo = "ETF", aberto = null;
const hist = {};
const NOTA = { menos: ["Menos sinais de risco", "livre"], medio: ["Risco médio", "condicional"], maior: ["Risco maior", "vetado"], incompleto: ["Falta medir", ""] };
const SINAL = { ok: ["Bom", "livre"], atencao: ["Atenção", "condicional"], alto: ["Alerta", "vetado"], sem: ["Sem medição", ""], nd: ["Não publicado", ""], cedo: ["Cedo ainda", ""] };
const seloNota = (m) => { const [t, c] = NOTA[m.risco?.nota] || NOTA.incompleto; return `<span class="selo ${c}">${t}</span>`; };
const seloSinal = (n) => { const [t, c] = SINAL[n] || SINAL.sem; return `<span class="selo ${c}">${t}</span>`; };

async function api(rota, opcoes = {}) {
  let r;
  try { r = await fetch(`/api/${rota}`, { ...opcoes, headers: { "x-senha": encodeURIComponent(senha), "content-type": "application/json" } }); }
  catch { throw new Error("Sem conexão com o painel."); }
  const d = await r.json().catch(() => ({ erro: r.status === 429 ? "Muitos pedidos seguidos. Espere um minuto." : `O painel respondeu com erro ${r.status}.` }));
  if (r.status === 401) { guarda.tirar("senha"); mostrarEntrada(d.erro); throw new Error(d.erro); }
  if (!r.ok) throw new Error(d.erro || "Erro no painel.");
  return d;
}
function mostrarEntrada(msg = "") { $("#app").hidden = true; $("#entrada").hidden = false; $("#erroSenha").textContent = msg; $("#senha").focus(); }

/* tema */
const tema = guarda.ler("tema") || (matchMedia("(prefers-color-scheme: dark)").matches ? "escuro" : "claro");
document.documentElement.dataset.tema = tema;
$("#btTema").onclick = () => { const t = document.documentElement.dataset.tema === "escuro" ? "claro" : "escuro"; document.documentElement.dataset.tema = t; guarda.por("tema", t); };

/* carga */
async function carregar(forcar = false) {
  const b = $("#btAtualizar");
  b.disabled = true; b.textContent = "Atualizando…";
  try {
    D = await api(`mercados${forcar ? "?atualizar=1" : ""}`);
    $("#entrada").hidden = true; $("#app").hidden = false;
    pintar();
    if (!forcar && D.velho) return await carregar(true);
    medirRisco();
  } catch (e) { if (!$("#app").hidden) avisar(e.message); else $("#erroSenha").textContent = e.message; }
  finally { b.disabled = false; b.textContent = "Atualizar"; }
}
// Mede o que falta em segundo plano, em até 6 rodadas, sem travar a tela.
let medindo = false;
async function medirRisco() {
  if (medindo || !D.riscoPendente) return;
  medindo = true;
  let antes = D.riscoPendente;
  try {
    for (let i = 0; i < 6 && D.riscoPendente; i++) {
      $("#medindo").textContent = `Medindo o risco de ${D.riscoPendente} ${D.riscoPendente === 1 ? "item" : "itens"}. Pode continuar usando.`;
      await api("risco");
      D = await api("mercados"); pintar();
      if (D.riscoPendente >= antes) break;
      antes = D.riscoPendente;
    }
  } catch (e) { console.warn(e.message); }
  finally { medindo = false; $("#medindo").textContent = ""; }
}
function avisar(t) { const a = $("#aviso"); a.textContent = t || ""; a.hidden = !t; }

function pregao() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  const m = (+p.hour % 24) * 60 + +p.minute, d = p.weekday;
  if (d === "Sat" || (d === "Fri" && m >= 1200) || (d === "Sun" && m < 1200)) return ["Fim de semana", "O preço de referência está parado e os juros continuam"];
  if (m >= 570 && m < 960) return ["Pregão aberto", "Horário normal em Nova York, sem contar feriados"];
  return ["Fora do pregão", "Menos negócios, então o preço pode saltar. Não considera feriados"];
}
const nivel = (m) => D.emissores[m.emissor]?.acesso || "incerto";
const selo = (m) => `<span class="selo ${nivel(m)}">${ACESSO[nivel(m)]}</span>`;

function pintar() {
  const falhas = Object.entries(D.fontes).filter(([, f]) => !f.ok);
  $("#status").textContent = D.em ? `Atualizado em ${quando(D.em)} (Brasília). ${D.mercados.length} mercados lidos.` : "Primeira leitura em andamento. Pode levar uns 20 segundos.";
  avisar(falhas.length ? `Sem resposta agora: ${falhas.map(([n, f]) => `${n} (${f.em ? `dado de ${quando(f.em)}` : "ainda sem dados"})`).join(", ")}.` : "");
  const uteis = D.mercados.filter((m) => m.tipo === "ETF" && nivel(m) === "livre" && m.livreUsd >= 10000);
  const barato = [...uteis].sort((a, b) => a.taxa - b.taxa)[0];
  const comTvl = D.mercados.filter((m) => m.tipo === "ETF" && m.tvlUsd > 0).sort((a, b) => b.tvlUsd - a.tvlUsd), semTvl = D.mercados.filter((m) => m.tipo === "ETF" && (m.tvlUsd === null || m.tvlUsd === undefined)).length, soma = comTvl.reduce((s, m) => s + m.tvlUsd, 0), maior = comTvl[0];
  const [pt, px] = pregao(), etfs = D.mercados.filter((m) => m.tipo === "ETF"), conta1 = (n) => etfs.filter((m) => (m.risco?.nota || "incompleto") === n).length;
  $("#resumo").innerHTML =
    (barato ? `<div><span>Menor taxa em ETF</span><b>${pct(barato.taxa)} ao ano</b><span>${esc(barato.token)} na ${esc(barato.protocolo)}, ${esc(barato.rede)}</span></div>` : "") +
    `<div><span>ETFs com menos sinais de risco</span><b>${conta1("menos")} de ${etfs.length}</b><span>${conta1("medio")} com risco médio, ${conta1("maior")} com risco maior${conta1("incompleto") ? `, ${conta1("incompleto")} sem medição completa` : ""}</span></div>` +
    (soma > 0 ? `<div><span>TVL somado em ETFs</span><b>${usd(soma)}</b><span>${esc(maior.protocolo)} tem o maior mercado, com ${usd(maior.tvlUsd)}${semTvl ? `. Fora da soma: ${semTvl} sem TVL separado` : ""}</span></div>` : "") +
    `<div><span>Bolsa americana</span><b>${pt}</b><span>${px}</span></div>`;
  for (const [id, campo] of [["#fRede", "rede"], ["#fProt", "protocolo"]]) {
    const s = $(id), v = s.value, ops = [...new Set(D.mercados.map((m) => m[campo]))].sort();
    s.innerHTML = `<option value="">Tod${campo === "rede" ? "a" : "o"}s</option>` + ops.map((o) => `<option>${esc(o)}</option>`).join("");
    s.value = ops.includes(v) ? v : "";
  }
  listar(); montarSimulador(); pintarRadar(); pintarSeguranca();
}

/* mercados */
function filtrados() {
  const r = $("#fRede").value, p = $("#fProt").value, b = $("#fBusca").value.trim().toUpperCase(), v = $("#fVetados").checked;
  const pr = { menos: 0, medio: 1, incompleto: 2, maior: 3 };
  const o = { risco: (m) => (pr[m.risco?.nota] ?? 2) * 1e12 - (m.tvlUsd ?? 0), livre: (m) => -(m.livreUsd ?? -1), taxa: (m) => m.taxa ?? 9, tvl: (m) => -(m.tvlUsd ?? -1), ltv: (m) => -(m.ltvLiq ?? m.ltvMax ?? 0) }[$("#fOrdem").value];
  return D.mercados.filter((m) => (!tipo || m.tipo === tipo) && (!r || m.rede === r) && (!p || m.protocolo === p) && (v || nivel(m) !== "vetado") && (!b || `${m.token} ${m.ticker} ${m.nome}`.toUpperCase().includes(b))).sort((x, y) => o(x) - o(y));
}
function listar() {
  const l = filtrados();
  $("#conta").textContent = l.length ? `${l.length} ${l.length === 1 ? "mercado" : "mercados"}. Toque em um para ver detalhes e histórico.` : "";
  $("#lista").innerHTML = l.length ? `<div class="grade cab" aria-hidden="true"><span>Garantia e onde fica</span><span>Taxa ao ano</span><span>TVL</span><span>Livre para tomar</span><span>Uso</span><span>Limite</span><span>Liquida em</span><span>Risco e acesso</span></div>` +
    l.map((m) => `<details class="item" data-id="${esc(m.id)}"${m.id === aberto ? " open" : ""}><summary class="grade">
      <span class="nome"><b>${esc(m.token)} para ${esc(m.dividaToken)}</b><span>${esc(m.protocolo)}, ${esc(m.rede)}${m.velho ? " (dado antigo)" : ""}</span></span>
      <span class="n"><small>Taxa ao ano</small>${pct(m.taxa)}${m.incentivo ? `<i>−${pct(m.incentivo)} em LISTA</i>` : ""}</span>
      <span class="n"><small>TVL</small>${usd(m.tvlUsd)}</span>
      <span class="n"><small>Livre para tomar</small>${usd(m.livreUsd)}${m.pool === "compartilhado" ? "<i>pool comum</i>" : ""}</span>
      <span class="n${m.uso > 0.9 ? " alto" : ""}"><small>Uso</small>${pct(m.uso, 0)}</span>
      <span class="n"><small>Limite</small>${pct(m.ltvMax, 0)}</span>
      <span class="n"><small>Liquida em</small>${pct(m.ltvLiq, 0)}</span>
      <span class="selos">${seloNota(m)}${selo(m)}</span></summary><div class="corpo"></div></details>`).join("")
    : `<p class="vazio">${D.mercados.length ? "Nenhum mercado com esses filtros. Tente tirar a rede ou a busca." : "Buscando os mercados pela primeira vez."}</p>`;
  $$("#lista details").forEach((d) => { d.addEventListener("toggle", () => { if (d.open) { aberto = d.dataset.id; detalhar(d); } else if (aberto === d.dataset.id) aberto = null; }); if (d.open) detalhar(d); });
}
function detalhar(d) {
  const m = D.mercados.find((x) => x.id === d.dataset.id), c = d.querySelector(".corpo");
  if (!m) return;
  const e = D.emissores[m.emissor] || {};
  const rk = m.risco || { nota: "incompleto", resumo: "", sinais: [] };
  c.innerHTML = `<div class="risco"><h3>Avaliação de risco</h3><p>${seloNota(m)} ${esc(rk.resumo)}</p>
    <ul>${rk.sinais.map((s) => `<li>${seloSinal(s.nivel)}<div><b>${esc(s.t)}</b><span>${esc(s.texto)}</span></div></li>`).join("")}</ul>
    ${rk.em ? `<p class="suave">Venda medida em ${quando(rk.em)}.</p>` : ""}</div>
    <div><dl>
    <dt>Emissor</dt><dd>${esc(e.nome)}</dd>
    <dt>Preço ${m.precoEstimado ? "estimado" : "da garantia"}</dt><dd>${m.preco ? `US$ ${nf(2).format(m.preco)}` : "n/d"}</dd>
    <dt>TVL</dt><dd>${usd(m.tvlUsd)}</dd>
    <dt>Garantia depositada</dt><dd>${m.garantiaJuntaUsd ? `${usd(m.garantiaJuntaUsd)} em ${m.garantiaJuntaN} mercados` : usd(m.garantiaUsd)}</dd>
    <dt>Livre para tomar</dt><dd>${usd(m.livreUsd)}</dd>
    <dt>Já emprestado</dt><dd>${m.dividaUsd === null ? "não separado" : usd(m.dividaUsd)}</dd>
    <dt>Multa na liquidação</dt><dd>${pct(m.penalidade, 1)}</dd></dl>
    <p class="suave">${m.garantiaJuntaUsd ? "O contrato guarda a garantia de vários mercados deste token junta, então o TVL de cada um não dá para separar." : m.pool === "isolado" ? "TVL aqui é a garantia depositada mais o dinheiro livre." : "TVL aqui é só a garantia depositada neste cofre. O dinheiro livre fica de fora porque serve a vários."}</p>
    <p class="suave">${esc(e.texto)}</p>${m.obs ? `<p class="suave">${esc(m.obs)}</p>` : ""}
    <div class="acoes"><button data-simular>Simular</button><a href="${elo(m.link)}" target="_blank" rel="noopener noreferrer" style="align-self:center">Abrir na ${esc(m.protocolo)}</a></div></div>
    <div class="hist"><p class="suave">Buscando histórico…</p></div>`;
  c.querySelector("[data-simular]").onclick = () => { $("#sMercado").value = m.id; simular(); aba("simulador"); };
  const alvo = c.querySelector(".hist");
  (hist[m.id] ||= api(`historico?id=${encodeURIComponent(m.id)}`)).then((h) => desenharHist(alvo, h)).catch((x) => { delete hist[m.id]; alvo.innerHTML = `<p class="suave">${esc(x.message)}</p>`; });
}
function desenharHist(alvo, h) {
  const series = [["TVL", "tvl", (v) => usd(v)], ["Taxa ao ano", "taxa", (v) => pct(v)], ["Livre para tomar", "livre", (v) => usd(v)]];
  if (h.pontos.some((x) => Number.isFinite(x.liquida))) series.splice(1, 0, ["Garantia menos dívida", "liquida", (v) => usd(v)]);
  alvo.innerHTML = "";
  for (const [t, k, f] of series) {
    const p = h.pontos.filter((x) => Number.isFinite(x[k]));
    const cx = document.createElement("div");
    cx.innerHTML = `<h3>${t}</h3>`;
    alvo.append(cx);
    if (p.length < 2) { cx.insertAdjacentHTML("beforeend", `<p class="suave">${p.length ? "Um dia gravado até agora. O gráfico aparece no segundo dia." : "Este protocolo não publica esse histórico. O painel grava um ponto por dia."}</p>`); continue; }
    grafico(cx, p.map((x) => ({ d: x.d, v: x[k] })), f, t);
  }
  if (h.origem) alvo.insertAdjacentHTML("beforeend", `<p class="suave">Até 90 dias. Fontes: ${esc(h.origem)} e fotos diárias do painel.</p>`);
  const l = h.pontos.slice(-30).reverse();
  if (l.length > 1) alvo.insertAdjacentHTML("beforeend", `<details><summary class="suave" style="cursor:pointer">Ver os números</summary><div class="rola"><table><thead><tr><th>Dia</th><th>TVL</th><th>Taxa</th><th>Livre</th></tr></thead><tbody>${l.map((x) => `<tr><td>${dia(x.d)}</td><td>${usd(x.tvl)}</td><td>${pct(x.taxa)}</td><td>${usd(x.livre)}</td></tr>`).join("")}</tbody></table></div></details>`);
}
const dia = (d) => d.split("-").reverse().slice(0, 2).join("/");
function grafico(cx, p, f, nome) {
  const L = Math.max(280, Math.min(560, cx.clientWidth || 560)), A = 150, e = 74, dr = 12, tp = 10, b = 24;
  const t = p.map((x) => Date.parse(x.d)), x0 = t[0], x1 = t.at(-1);
  let mn = Math.min(...p.map((q) => q.v)), mx = Math.max(...p.map((q) => q.v));
  if (mx - mn < Math.abs(mx) * 0.02) { const m = Math.abs(mx) * 0.1 || 1; mn = Math.max(0, mn - m); mx += m; }
  const X = (v) => e + ((v - x0) / (x1 - x0 || 1)) * (L - e - dr), Y = (v) => tp + (1 - (v - mn) / (mx - mn)) * (A - tp - b);
  const g = document.createElement("div");
  g.className = "graf";
  g.innerHTML = `<svg viewBox="0 0 ${L} ${A}" role="img" aria-label="${esc(nome)}: de ${f(p[0].v)} em ${dia(p[0].d)} para ${f(p.at(-1).v)} em ${dia(p.at(-1).d)}">
    ${[mn, (mn + mx) / 2, mx].map((v) => `<line class="grade-l" x1="${e}" x2="${L - dr}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${e - 8}" y="${Y(v) + 4}" text-anchor="end">${f(v).replace("US$ ", "")}</text>`).join("")}
    <text x="${e}" y="${A - 5}">${dia(p[0].d)}</text><text x="${L - dr}" y="${A - 5}" text-anchor="end">${dia(p.at(-1).d)}</text>
    <path class="traco" d="${p.map((q, i) => `${i ? "L" : "M"}${X(t[i]).toFixed(1)} ${Y(q.v).toFixed(1)}`).join("")}"/>
    <g class="mira" visibility="hidden"><line stroke="var(--suave)" y1="${tp}" y2="${A - b}"/><circle r="5" fill="var(--serie)" stroke="var(--painel)" stroke-width="2"/></g></svg><div class="dica" hidden></div>`;
  cx.append(g);
  const s = g.querySelector("svg"), mira = g.querySelector(".mira"), dica = g.querySelector(".dica");
  s.addEventListener("pointermove", (ev) => {
    const r = s.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * L;
    let i = 0; t.forEach((v, k) => { if (Math.abs(X(v) - px) < Math.abs(X(t[i]) - px)) i = k; });
    const x = X(t[i]);
    mira.setAttribute("visibility", "visible");
    mira.children[0].setAttribute("x1", x); mira.children[0].setAttribute("x2", x);
    mira.children[1].setAttribute("cx", x); mira.children[1].setAttribute("cy", Y(p[i].v));
    dica.hidden = false; dica.textContent = `${dia(p[i].d)}: ${f(p[i].v)}`;
    const w = dica.offsetWidth, q = (x / L) * r.width;
    dica.style.left = `${Math.max(0, Math.min(r.width - w, q - w / 2))}px`;
  });
  s.addEventListener("pointerleave", () => { mira.setAttribute("visibility", "hidden"); dica.hidden = true; });
}

/* simulador */
// Contas puras, também usadas nos testes.
function conta(m, garantia, divida) {
  const liq = m.ltvLiq ?? m.ltvMax, ltv = garantia > 0 ? divida / garantia : 0;
  return { liq, ltv, queda: divida > 0 && liq ? 1 - ltv / liq : null, maximo: garantia * m.ltvMax, juros: divida * m.taxa, preco: m.preco && divida > 0 && liq ? m.preco * (ltv / liq) : null, cabe: divida <= (m.livreUsd ?? 0) };
}
function montarSimulador() {
  const s = $("#sMercado"), v = s.value;
  const l = [...D.mercados].filter((m) => m.ltvMax > 0).sort((a, b) => (a.tipo === b.tipo ? (b.livreUsd || 0) - (a.livreUsd || 0) : a.tipo === "ETF" ? -1 : 1));
  const op = (x) => x.map((m) => `<option value="${esc(m.id)}">${esc(m.token)}, ${esc(m.protocolo)} (${esc(m.rede)}, ${esc(m.dividaToken)})</option>`).join("");
  s.innerHTML = `<optgroup label="ETFs">${op(l.filter((m) => m.tipo === "ETF"))}</optgroup><optgroup label="Ações">${op(l.filter((m) => m.tipo !== "ETF"))}</optgroup>`;
  const pref = l.find((m) => m.tipo === "ETF" && nivel(m) === "livre");
  s.value = l.some((m) => m.id === v) ? v : pref?.id || l[0]?.id || "";
  simular();
}
function simular() {
  const m = D?.mercados.find((x) => x.id === $("#sMercado").value), g = +$("#sGarantia").value || 0, d = +$("#sDivida").value || 0;
  $("#sPct").textContent = g ? pct(d / g, 0) : "";
  if (!m || !g) { $("#sSaida").innerHTML = `<p class="vazio suave">Informe a garantia para ver a simulação.</p>`; $("#sOutros").innerHTML = ""; return; }
  $("#sFaixa").value = Math.round((d / g) * 100);
  const c = conta(m, g, d);
  const passou = d > c.maximo, w = Math.min(100, c.ltv * 100), cor = c.queda === null ? "" : c.queda < 0.15 ? "ruim" : c.queda < 0.3 ? "perto" : "";
  const quedas = [["Queda de 10%", 0.1], ["Queda de 20%", 0.2], ["Como em 2020 (34%)", 0.34], ["Queda de 50%", 0.5]];
  $("#sSaida").innerHTML = `
    ${passou ? `<p class="aviso">Essa dívida passa do limite deste mercado, que é ${cheio(c.maximo)}.</p>` : ""}
    <span class="suave">Queda de ${esc(m.token)} que liquida a posição</span>
    <div class="grande">${d <= 0 ? "Sem dívida" : c.queda <= 0 ? "Já liquida" : pct(c.queda, 0)}</div>
    <div class="barra"><i class="${cor}" style="width:${w}%"></i><u style="left:${c.liq * 100}%"></u><span style="left:${Math.min(88, c.liq * 100)}%">liquida em ${pct(c.liq, 0)}</span></div>
    <dl><dt>Juros por ano, na taxa de agora</dt><dd>${cheio(c.juros)} (${pct(m.taxa)})</dd>
    <dt>Juros por mês</dt><dd>${cheio(c.juros / 12)}</dd>
    ${c.preco ? `<dt>Preço de liquidação</dt><dd>US$ ${nf(2).format(c.preco)}</dd>` : ""}
    <dt>Máximo que dá para tomar</dt><dd>${cheio(c.maximo)}</dd>
    <dt>Dívida em relação ao livre</dt><dd>${m.livreUsd ? pct(d / m.livreUsd, d / m.livreUsd < 0.1 ? 1 : 0) : "nada livre"}</dd></dl>
    ${!c.cabe ? `<p class="aviso">Não há esse valor livre agora neste mercado.</p>` : d / m.livreUsd > 0.2 ? `<p class="aviso">Sua dívida usaria boa parte do dinheiro livre, então a taxa tende a subir.</p>` : ""}
    <div class="rola"><table><caption>Se o preço cair</caption><thead><tr><th>Cenário</th><th>Garantia vale</th><th>Dívida sobre ela</th><th>Situação</th></tr></thead><tbody>
    ${quedas.map(([t, q]) => { const v = g * (1 - q), l = d / v; return `<tr><td>${t}</td><td>${cheio(Math.round(v))}</td><td>${pct(l, 0)}</td><td>${l >= c.liq ? '<span class="selo vetado">Liquida</span>' : '<span class="selo livre">Não liquida</span>'}</td></tr>`; }).join("")}</tbody></table></div>
    <p class="suave">Sem contar juros acumulados, taxa de rede e custo da ponte.</p>`;
  const outros = D.mercados.filter((x) => x.tipo === "ETF" && nivel(x) !== "vetado" && x.ltvMax > 0).map((x) => ({ x, c: conta(x, g, d) })).filter(({ c }) => c.cabe && d <= c.maximo).sort((a, b) => a.c.juros - b.c.juros).slice(0, 8);
  $("#sOutros").innerHTML = d > 0 && outros.length ? `<div class="rola"><table><caption>O mesmo empréstimo nos outros mercados de ETF</caption><thead><tr><th>Mercado</th><th>Juros por ano</th><th>Queda que liquida</th><th>Livre</th></tr></thead><tbody>
    ${outros.map(({ x, c }) => `<tr><td>${esc(x.token)}, ${esc(x.protocolo)} (${esc(x.rede)})</td><td>${cheio(c.juros)}</td><td>${pct(c.queda, 0)}</td><td>${usd(x.livreUsd)}</td></tr>`).join("")}</tbody></table></div>
    <p class="suave">Só entram mercados sem veto ao Brasil e com dinheiro livre para esse valor.</p>` : "";
}

/* posição */
async function posicao() {
  const s = $("#posicao");
  s.innerHTML = `<p class="suave">Lendo suas carteiras…</p>`;
  let p;
  try { p = await api("posicao"); } catch (e) { s.innerHTML = `<p class="vazio">${esc(e.message)}</p>`; return; }
  if (!p.carteiras) { s.innerHTML = `<div class="vazio"><h2>Nenhuma carteira cadastrada</h2><p>Cadastre o endereço público da carteira que usa com a Ledger. O painel mostra a dívida, a garantia e quanto falta para a liquidação.</p><button class="forte" id="pCad">Cadastrar carteira</button></div>`; $("#pCad").onclick = abrirCarteiras; return; }
  s.innerHTML = (p.falhas.length ? `<p class="aviso">Não consegui ler: ${esc(p.falhas.join("; "))}. Pode haver posição que não está nesta lista.</p>` : "") +
    (p.posicoes.length ? p.posicoes.map((x) => {
      const cor = x.queda === null ? "" : x.queda < 0.15 ? "ruim" : x.queda < 0.3 ? "perto" : "";
      return `<article class="posi"><div><h2>${esc(x.token)}</h2><p class="suave">${esc(x.protocolo)}, ${esc(x.rede)}<br>Carteira ${esc(x.carteira)}</p><a class="suave" href="${elo(x.link)}" target="_blank" rel="noopener noreferrer">Abrir no app</a></div>
      <div><span class="suave">Queda que liquida</span><div class="grande">${x.dividaUsd > 0 ? (x.queda === null ? "n/d" : x.queda <= 0 ? "Em liquidação" : pct(x.queda, 0)) : "Sem dívida"}</div>
      ${x.ltv !== null && x.ltvLiq ? `<div class="barra"><i class="${cor}" style="width:${Math.min(100, x.ltv * 100)}%"></i><u style="left:${x.ltvLiq * 100}%"></u><span style="left:${Math.min(88, x.ltvLiq * 100)}%">liquida em ${pct(x.ltvLiq, 0)}</span></div>` : ""}
      <dl><dt>Garantia</dt><dd>${cheio(x.garantiaUsd === null ? null : Math.round(x.garantiaUsd))}${x.qtd ? ` (${nf(4).format(x.qtd)} ${esc(x.token)})` : ""}</dd><dt>Dívida</dt><dd>${cheio(Math.round(x.dividaUsd))} em ${esc(x.dividaToken)}</dd><dt>Taxa de agora</dt><dd>${pct(x.taxa)}</dd></dl>
      ${x.precoEstimado ? `<p class="suave">Preço estimado por outro protocolo. Confira a margem no app.</p>` : ""}</div></article>`;
    }).join("") : `<div class="vazio"><h2>Nenhuma posição aberta</h2><p>Olhei Morpho, Lista e Aave V4 nos endereços EVM, e Kamino e Jupiter nos endereços Solana. Na Morpho e na Lista, só entram mercados de ações e ETFs.</p></div>`) +
    `<p class="suave">Lido em ${quando(p.em)}. O painel só consulta, então não avisa fora daqui se a margem apertar.</p>`;
}

/* radar */
function pintarRadar() {
  const { eventos, outros, outrosEm } = D.radar, cl = { entrou: "livre", voltou: "livre", saiu: "vetado", "risco subiu": "vetado", "fora do painel": "condicional" };
  $("#radar").innerHTML = `<h2>O que mudou</h2><p class="suave">Mercados que entraram, saíram ou ficaram mais arriscados.${D.pendentes ? ` Ainda faltam ${D.pendentes} tokens da Morpho para identificar, e a varredura continua sozinha.` : ""}</p>
    <ul class="eventos">${eventos.length ? eventos.map((e) => `<li><time>${quando(e.em)}</time><span class="selo ${cl[e.tipo] || ""}">${esc(e.tipo)}</span>${e.link ? `<a href="${elo(e.link)}" target="_blank" rel="noopener noreferrer">${esc(e.texto)}</a>` : `<span>${esc(e.texto)}</span>`}${e.etf && e.tipo !== "início" ? '<span class="selo">ETF</span>' : ""}</li>`).join("") : "<li>Nada registrado ainda.</li>"}</ul>
    <h2>ETFs em outros protocolos</h2><p class="suave">${outrosEm ? `Busca no DefiLlama em ${quando(outrosEm)}. O reconhecimento é pelo símbolo, então pode haver engano. Confira o emissor antes de usar.` : "A primeira busca roda às 9h20 ou às 21h20."}</p>
    ${outros.length ? `<div class="rola"><table><thead><tr><th>Token</th><th>Protocolo</th><th>Rede</th><th>Emissor provável</th><th>Depositado</th></tr></thead><tbody>${outros.map((o) => `<tr><td><a href="${elo(o.link)}" target="_blank" rel="noopener noreferrer">${esc(o.token)}</a></td><td>${esc(o.projeto)}</td><td>${esc(o.rede)}</td><td>${esc(o.emissor)}</td><td>${usd(o.tvl)}</td></tr>`).join("")}</tbody></table></div>` : outrosEm ? "<p>Nenhum achado hoje.</p>" : ""}`;
}

/* segurança */
function pintarSeguranca() {
  const br = (d) => d.split("-").reverse().join("/");
  $("#fichas").innerHTML = (D.fichas || []).map((f) => `<article class="ficha"><div><h2>${esc(f.nome)}</h2>${seloSinal(f.nivel)}</div><div>
    <p>${esc(f.texto)}</p><dl class="solto"><dt>Desenho</dt><dd>${esc(f.desenho)}</dd><dt>Código</dt><dd>${esc(f.codigo)}</dd></dl>
    ${f.incidentes.map((i) => `<p class="suave"><b>${br(i.data)}</b> ${esc(i.texto)}</p>`).join("")}
    <p class="suave">${f.links.map(([t, u]) => `<a href="${elo(u)}" target="_blank" rel="noopener noreferrer">${esc(t)}</a>`).join(", ")}. Pesquisado em ${br(f.pesquisa)}.</p></div></article>`).join("");
}

/* abas, filtros e carteiras */
function aba(n) {
  $$(".abas button").forEach((b) => b.setAttribute("aria-selected", b.dataset.aba === n));
  $$("main>section").forEach((s) => (s.hidden = s.id !== n));
  if (n === "posicao") posicao();
}
$$(".abas button").forEach((b, i, l) => { b.onclick = () => aba(b.dataset.aba); b.onkeydown = (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { const x = l[(i + d + l.length) % l.length]; x.focus(); x.click(); } }; });
$$("[data-tipo]").forEach((b) => (b.onclick = () => { tipo = b.dataset.tipo; $$("[data-tipo]").forEach((x) => x.setAttribute("aria-pressed", x === b)); listar(); }));
["#fRede", "#fProt", "#fOrdem", "#fVetados"].forEach((i) => ($(i).onchange = listar));
$("#fBusca").oninput = listar;
["#sGarantia", "#sDivida"].forEach((i) => ($(i).oninput = simular));
$("#sMercado").onchange = simular;
$("#sFaixa").oninput = (e) => { $("#sDivida").value = Math.round(((+$("#sGarantia").value || 0) * e.target.value) / 100); simular(); };
$("#btAtualizar").onclick = () => { for (const k in hist) delete hist[k]; carregar(true).then(() => { if (!$("#posicao").hidden) posicao(); }); };
async function abrirCarteiras() {
  $("#cErro").textContent = ""; $("#dlg").showModal();
  try { $("#cEnderecos").value = (await api("ajustes")).carteiras.join("\n"); } catch (e) { $("#cErro").textContent = e.message; }
}
$("#btCarteira").onclick = abrirCarteiras;
$("#cFechar").onclick = () => $("#dlg").close();
$("#cSalvar").onclick = async () => {
  const carteiras = $("#cEnderecos").value.split(/[\s,;]+/).filter(Boolean);
  try { await api("ajustes", { method: "POST", body: JSON.stringify({ carteiras }) }); $("#dlg").close(); aba("posicao"); } catch (e) { $("#cErro").textContent = e.message; }
};
$("#formSenha").onsubmit = async (e) => {
  e.preventDefault();
  senha = $("#senha").value; $("#erroSenha").textContent = "";
  guarda.tirar("senha"); guarda.por("senha", senha, $("#lembrar").checked);
  await carregar();
};
if (senha) carregar(); else mostrarEntrada();
