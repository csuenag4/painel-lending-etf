// GET e POST /api/ajustes  endereços públicos das carteiras (nunca chaves ou frases).
import { exigirSenha, json, ler, gravar } from "../lib/base.mjs";
const EVM = /^0x[0-9a-fA-F]{40}$/, SOL = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
export default async (req) => {
  const erro = exigirSenha(req);
  if (erro) return erro;
  if (req.method === "POST") {
    const c = await req.json().catch(() => null);
    const l = (Array.isArray(c?.carteiras) ? c.carteiras : []).map((x) => String(x).trim()).filter(Boolean);
    if (l.length > 6) return json({ erro: "Dá para cadastrar até 6 endereços." }, 400);
    const ruim = l.find((x) => !EVM.test(x) && !SOL.test(x));
    if (ruim) return json({ erro: "Há um endereço inválido. Use só o endereço público, nunca a chave ou a frase de recuperação." }, 400);
    await gravar("ajustes", { carteiras: [...new Set(l)] });
  }
  return json(await ler("ajustes", { carteiras: [] }));
};
export const config = { path: "/api/ajustes" };
