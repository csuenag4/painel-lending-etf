// Utilidades comuns: rede, senha, armazenamento.
import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual } from "node:crypto";

export const loja = () => getStore({ name: "lending-etf", consistency: "strong" });

export async function ler(chave, padrao = null) {
  try { return (await loja().get(chave, { type: "json" })) ?? padrao; } catch { return padrao; }
}
export const gravar = (chave, valor) => loja().setJSON(chave, valor);

export const json = (dados, status = 200) =>
  new Response(JSON.stringify(dados), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

const resumo = (t) => createHash("sha256").update(String(t)).digest();

// Devolve null quando a senha confere, ou a resposta de erro pronta.
export function exigirSenha(req) {
  const certa = process.env.PAINEL_SENHA;
  if (!certa) return json({ erro: "Falta criar a variável PAINEL_SENHA no Netlify e publicar de novo." }, 500);
  const dada = req.headers.get("x-senha") || "";
  let recebida = "";
  try { recebida = decodeURIComponent(dada); } catch { recebida = ""; }
  if (!timingSafeEqual(resumo(recebida), resumo(certa))) return json({ erro: "Senha incorreta." }, 401);
  return null;
}

export async function buscar(url, opcoes = {}) {
  const { espera = 7000, ...resto } = opcoes;
  const r = await fetch(url, { ...resto, signal: AbortSignal.timeout(espera) });
  if (!r.ok) {
    const e = new Error(`${new URL(url).host} respondeu ${r.status}`);
    e.status = r.status;
    throw e;
  }
  return r.json();
}

// Roda tarefas em paralelo com limite, sem derrubar tudo quando uma falha.
export async function emLotes(itens, limite, fn) {
  const saida = new Array(itens.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(limite, itens.length) }, async () => {
      while (i < itens.length) {
        const k = i++;
        try { saida[k] = await fn(itens[k], k); } catch (e) { saida[k] = { falhou: e.message, status: e.status }; }
      }
    })
  );
  return saida;
}

export const num = (x) => {
  if (x === null || x === undefined || x === "") return null;
  const n = Number(x);
  return Number.isFinite(n) ? n : null;
};
export const inteiro = (x, casas) => { const n = num(x); return n === null ? null : n / 10 ** casas; };
// Data no fuso de Brasília, no formato AAAA-MM-DD.
export const diaBR = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
