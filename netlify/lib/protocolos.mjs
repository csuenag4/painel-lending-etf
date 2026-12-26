// Ficha de cada protocolo, pesquisada em 26/12/2026. Incidentes novos entram sozinhos pelo DefiLlama.
// peso: "atencao" quando afetou o protocolo inteiro; "info" quando ficou restrito ou sem perda.
export const PESQUISA = "2026-12-26";
export const FICHAS = {
  Morpho: {
    desenho: "Cada mercado é separado, então um problema em um não contamina os outros. A sua garantia não é emprestada a ninguém.",
    codigo: "Auditado por OpenZeppelin, Spearbit e Cantina, com prova matemática de partes do código feita com a Certora.",
    incidentes: [{ data: "2026-03-22", peso: "info", texto: "A quebra da moeda USR deu prejuízo a quem emprestava por uns 15 cofres montados por terceiros. O contrato da Morpho não falhou." }],
    links: [["Auditorias", "https://docs.morpho.org/get-started/resources/audits/"], ["Caso USR", "https://thedefiant.io/newsletter/defi-daily/defi-s-curator-model-faces-scrutiny"]],
  },
  Lista: {
    desenho: "Segue o desenho da Morpho, com mercados separados e código próprio modificado. O contrato pode ser atualizado pela equipe.",
    codigo: "Auditado por BlockSec e Cantina. A Cantina achou 2 falhas graves em uma revisão: uma foi corrigida e a outra, reconhecida pela equipe.",
    fixo: "Uma falha grave de auditoria consta como reconhecida, e não como corrigida.",
    incidentes: [{ data: "2026-12-24", peso: "info", texto: "A própria Lista diz que fechou 2026 sem incidente nem perda de fundos." }],
    links: [["Cantina", "https://cantina.xyz/portfolio/951d175e-edf0-45c1-85f2-59b83fba8a2e"], ["BlockSec", "https://blocksec.com/audit-report/audit-report-lista-lending"], ["Relatório de 2026", "https://blog.lista.org/lista-dao-2026-annual-report"]],
  },
  "Jupiter Lend": {
    desenho: "O dinheiro fica em um pool comum, e a garantia depositada pode ser reaproveitada. A Jupiter admitiu isso em dezembro de 2025, depois de anunciar risco zero de contágio.",
    codigo: "7 auditorias de 4 empresas, segundo a Jupiter, e prova matemática da Certora em 2026.",
    incidentes: [{ data: "2026-10-30", peso: "atencao", texto: "Saques de USDC e JupUSD ficaram travados por falta de dinheiro livre, no susto com a invasão da Binance. A Jupiter disse que não teve prejuízo, e os saques reabriram." }],
    links: [["Auditorias", "https://www.jup.ag/lend/transparency"], ["Saques travados", "https://unchainedcrypto.com/jupiter-lends-414-million-usdc-vault-still-has-almost-nothing-free-to-withdraw/"], ["Reuso da garantia", "https://unchainedcrypto.com/jupiter-coo-says-vaults-zero-contagion-claim-was-not-fully-accurate/"]],
  },
  Kamino: {
    desenho: "O dinheiro é comum dentro de cada mercado, e o mercado de ações é separado do principal. A garantia também pode ser tomada emprestada por outros.",
    codigo: "15 auditorias e 4 provas matemáticas do código, segundo a Kamino.",
    incidentes: [{ data: "2026-10-30", peso: "info", texto: "Pausou empréstimos em SOL e BTC depois da invasão da Binance. A Kamino diz que não teve prejuízo desde novembro de 2023." }],
    links: [["Auditorias", "https://kamino.com/docs/security/audits"], ["Risco", "https://kamino.com/docs/risk"]],
  },
  "Aave V4": {
    desenho: "Mercados com regras próprias ligados a um caixa central. O dinheiro é comum entre as garantias do mesmo mercado.",
    codigo: "Cerca de um ano de auditorias com Certora, ChainSecurity, Trail of Bits e Blackthorn.",
    desde: "2026-03-30",
    incidentes: [{ data: "2026-04-18", peso: "info", texto: "A versão anterior, V3, ficou com cerca de US$ 124 mi de dívida sem lastro depois da invasão da KelpDAO. A V4 é outro código." }],
    links: [["Segurança da V4", "https://aave.com/blog/aave-v4-security-by-design"], ["Caso KelpDAO", "https://crypto.news/stani-kulechov-defends-aave-after-8-45b-defi-bank-run-shock/"]],
  },
  Fluid: {
    desenho: "Todos os cofres usam a mesma camada de dinheiro, então um problema em uma garantia pode atingir o conjunto.",
    codigo: "8 auditorias de 4 empresas.",
    incidentes: [
      { data: "2026-03-22", peso: "atencao", texto: "A quebra da moeda USR deixou uns US$ 21 mi de dívida sem lastro. O valor foi coberto pela equipe, pelo caixa do protocolo e pela Resolv." },
      { data: "2026-05-31", peso: "info", texto: "Uma chave vazada do sistema de recompensas causou uma perda pequena, fora dos cofres." },
    ],
    links: [["Análise da Yearn", "https://curation.yearn.fi/report/fluid/"], ["Dívida coberta", "https://www.mexc.com/news/1084712"]],
  },
};
export const NOMES = { Morpho: /^morpho\b/i, Lista: /^lista\b/i, "Jupiter Lend": /^jupiter\b/i, Kamino: /^kamino\b/i, "Aave V4": /^aave\b/i, Fluid: /^(fluid|instadapp)\b/i };
