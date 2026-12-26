// Roda sozinha às 9h40 e às 21h40 de Brasília, depois da coleta dos mercados.
import { coletarRisco } from "../lib/risco.mjs";
export default async () => {
  const r = await coletarRisco({ prazo: 24000, avisar: true });
  console.log(`Risco medido: ${Object.keys(r.vendas || {}).length} tokens, ${Object.keys(r.conc || {}).length} mercados da Morpho`);
};
export const config = { schedule: "40 0,12 * * *" };
