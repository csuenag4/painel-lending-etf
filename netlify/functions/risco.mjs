// GET /api/risco  mede venda da garantia e concentração do que ainda falta ou venceu.
import { exigirSenha, json, ler } from "../lib/base.mjs";
import { coletarRisco, pendentesRisco } from "../lib/risco.mjs";
export default async (req) => {
  const erro = exigirSenha(req);
  if (erro) return erro;
  const risco = await coletarRisco({ prazo: 25000 });
  return json({ faltam: pendentesRisco((await ler("mercados"))?.mercados || [], risco) });
};
export const config = { path: "/api/risco", rateLimit: { windowLimit: 12, windowSize: 60, aggregateBy: ["ip", "domain"] } };
