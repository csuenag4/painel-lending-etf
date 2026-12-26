// GET /api/mercados              último dado gravado (rápido)
// GET /api/mercados?atualizar=1  busca de novo nos protocolos
import { exigirSenha, json, ler } from "../lib/base.mjs";
import { coletar, gravarHistorico } from "../lib/coleta.mjs";
import { EMISSORES } from "../lib/tokens.mjs";
import { anexarRisco, fichas, pendentesRisco } from "../lib/risco.mjs";

const MIN = 60000;
export default async (req) => {
  const erro = exigirSenha(req);
  if (erro) return erro;
  let dados = await ler("mercados");
  const idade = () => (dados ? Date.now() - Date.parse(dados.em) : Infinity);
  if (new URL(req.url).searchParams.get("atualizar") && idade() > MIN) {
    try {
      dados = await coletar();
      await gravarHistorico(dados);
    } catch (e) {
      if (!dados) return json({ erro: `Não consegui buscar os mercados: ${e.message}` }, 502);
    }
  }
  const [radar, risco] = await Promise.all([ler("radar", { eventos: [], outros: {} }), ler("risco", {})]);
  if (dados) anexarRisco(dados.mercados, risco);
  return json({
    ...(dados || { em: null, fontes: {}, mercados: [] }),
    velho: idade() > 10 * MIN,
    emissores: EMISSORES,
    fichas: fichas(risco),
    riscoPendente: dados ? pendentesRisco(dados.mercados, risco) : 0,
    radar: { eventos: radar.eventos.slice(0, 60), outros: Object.values(radar.outros || {}).sort((a, b) => (b.tvl || 0) - (a.tvl || 0)).slice(0, 60), outrosEm: radar.outrosEm || null },
  });
};
export const config = { path: "/api/mercados", rateLimit: { windowLimit: 40, windowSize: 60, aggregateBy: ["ip", "domain"] } };
