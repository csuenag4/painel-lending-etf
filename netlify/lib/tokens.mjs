// Reconhece ações e ETFs tokenizados e descobre emissor, ticker e tipo.

// Situação de acesso pesquisada em 24/12/2026. Muda sem aviso: confira com o emissor.
export const EMISSORES = {
  robinhood: { nome: "Robinhood", acesso: "livre", texto: "O Brasil não aparece na lista pública de países vetados." },
  xstocks: { nome: "xStocks", acesso: "livre", texto: "A Kraken atende o Brasil pela plataforma global. Alguns apps bloqueiam por região." },
  ondo: { nome: "Ondo", acesso: "condicional", texto: "No Brasil, só investidor qualificado ou profissional, com comprovação." },
  bstocks: { nome: "bStocks", acesso: "vetado", texto: "A Binance não oferece a clientes brasileiros, e o emissor restringe até a posse em alguns países." },
  reality: { nome: "Reality", acesso: "vetado", texto: "Os termos dizem que não é ofertado a quem mora no Brasil." },
  coinbase: { nome: "Coinbase", acesso: "incerto", texto: "Só fora dos EUA, em países elegíveis. Não achei confirmação sobre o Brasil." },
  outro: { nome: "Outro", acesso: "incerto", texto: "Emissor não identificado. Confira antes de usar." },
};

const ETFS = new Set(("SPY QQQ IVV VOO VTI VT VXUS VEA VWO VUG VTV VIG VYM VNQ VGT IWM IWF IWD DIA RSP QQQM SPLG SPYM " +
  "EFA IEFA EEM IEMG ACWI ITOT URTH EWZ EWJ EWY EWT INDA FXI MCHI KWEB ASHR TLT IEF SHY SGOV BIL SHV AGG BND LQD HYG TIP STIP USFR JAAA JPST " +
  "GLD IAU GLDM SLV PPLT PALL USO BNO CPER DBC IBIT FBTC ETHA SMH SOXX SOXL SOXS TQQQ SQQQ UPRO SPXL SPXU TNA " +
  "XLK XLF XLE XLV XLI XLP XLY XLU XLC XLB XLRE XBI XOP ARKK SCHD JEPI JEPQ COPX URA URNM GDX GDXJ LIT ICLN TAN ITA PAVE MAGS").split(" "));
const NOME_ETF = /\b(ETF|iShares|Vanguard|SPDR|ProShares|Direxion|Index Fund|SP ?500|S&P ?500|Nasdaq.?100|Treasury Bond|Silver Trust|QQQ)\b/i;

export const tipoDe = (ticker, nome = "") => (ETFS.has(ticker) || NOME_ETF.test(nome) ? "ETF" : "Ação");

const DOLAR = /^(USD[A-Z0-9₮]{0,5}|[a-z]{0,2}USD[A-Z]?|USDC|USDT|USD₮0|USDG|USD1|DAI|GHO|AUSD|PYUSD|FDUSD|RLUSD|USDS|U|JupUSD|lisUSD)$/;
const NAO_DOLAR = /^(sUSD|stUSD|syrup|wsr|reUSD|sUSDe|sUSDS|USDe$)/;
export const ehDolar = (s = "") => DOLAR.test(s) && !NAO_DOLAR.test(s);

// contexto: { rede, fonte, categorias, zona }
export function reconhecer(simbolo = "", nome = "", contexto = {}) {
  const s = simbolo.trim();
  let emissor = null, ticker = null, m;
  if (/Robinhood Token/i.test(nome)) { emissor = "robinhood"; ticker = s; }
  else if (/Ondo Tokenized/i.test(nome) && (m = s.match(/^w?([A-Z][A-Z.]{0,6})on$/))) { emissor = "ondo"; ticker = m[1]; }
  else if (/Reality Tokenized/i.test(nome) && (m = s.match(/^w?r([A-Z][A-Z.]{0,6})$/))) { emissor = "reality"; ticker = m[1]; }
  else if (/xStock/i.test(nome) && (m = s.match(/^w?([A-Z][A-Z.]{0,6})x$/))) { emissor = "xstocks"; ticker = m[1]; }
  else if (contexto.fonte === "kamino" && (m = s.match(/^([A-Z][A-Z.]{1,6})x$/))) { emissor = "xstocks"; ticker = m[1]; }
  else if (contexto.fonte === "lista" && String(contexto.zona) === "5") {
    if (contexto.rede === "BNB Chain" && (m = s.match(/^([A-Z0-9][A-Z0-9.]{0,7})B$/))) { emissor = "bstocks"; ticker = m[1]; }
    else if (contexto.rede === "Robinhood Chain" && /^[A-Z.]{1,6}$/.test(s)) { emissor = "robinhood"; ticker = s; }
    else if ((m = s.match(/^([A-Z][A-Z.]{0,6})on$/))) { emissor = "ondo"; ticker = m[1]; }
  } else if ((contexto.categorias || []).includes("TOKENIZED_STOCK")) {
    if ((m = s.match(/^([A-Z][A-Z.]{0,6})c$/))) { emissor = "coinbase"; ticker = m[1]; }
    else if ((m = s.match(/^([A-Z][A-Z.]{0,6})x$/))) { emissor = "xstocks"; ticker = m[1]; }
    else if ((m = s.match(/^([A-Z][A-Z.]{0,6})on$/))) { emissor = "ondo"; ticker = m[1]; }
    else { emissor = "outro"; ticker = s; }
  }
  if (!emissor) return null;
  return { emissor, ticker, tipo: tipoDe(ticker, nome) };
}

// Versão só pelo símbolo, usada no radar do DefiLlama (que não informa o nome).
export function pareceEtf(simbolo = "") {
  const partes = simbolo.split(/[-/ ]/);
  if (partes.length !== 1) return null;
  const s = partes[0];
  let m, emissor = null;
  if ((m = s.match(/^W?([A-Z]{2,5})X$/i)) && ETFS.has(m[1].toUpperCase())) emissor = "xstocks";
  else if ((m = s.match(/^([A-Z]{2,5})ON$/i)) && ETFS.has(m[1].toUpperCase())) emissor = "ondo";
  else if ((m = s.match(/^R([A-Z]{2,5})$/i)) && ETFS.has(m[1].toUpperCase())) emissor = "reality";
  else if ((m = s.match(/^([A-Z]{2,5})B$/i)) && ETFS.has(m[1].toUpperCase())) emissor = "bstocks";
  else if ((m = s.match(/^([A-Z]{2,5})C$/i)) && ETFS.has(m[1].toUpperCase())) emissor = "coinbase";
  else if ((m = s.match(/^([A-Z]{2,5})$/)) && ["SPY", "QQQ", "IVV", "VOO", "VTI", "SGOV", "TLT", "GLD", "SLV", "IEFA"].includes(s)) emissor = "robinhood";
  return emissor ? { ticker: m[1].toUpperCase(), emissor } : null;
}
