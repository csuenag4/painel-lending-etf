// Roda sozinha 2 vezes por dia (9h20 e 21h20 de Brasília): varredura completa, foto do dia e radar.
import { coletar, gravarHistorico, radarOutros } from "../lib/coleta.mjs";
export default async () => {
  const dados = await coletar({ profunda: true });
  await gravarHistorico(dados);
  try { await radarOutros(); } catch (e) { console.log("Radar de outros protocolos falhou:", e.message); }
  console.log(`Coleta feita: ${dados.mercados.length} mercados`, JSON.stringify(dados.fontes));
};
export const config = { schedule: "20 0,12 * * *" };
