// Separação por ano (histórico): o ano de um evento é o do horário de Brasília (UTC−3, sem horário de verão).

const OFFSET_MS = 3 * 3600e3;

/** Ano do evento no horário de Brasília (um jogo às 22h de 31/12 é do ano que termina). */
export const anoDe = (iso: string | Date) => new Date(new Date(iso).getTime() - OFFSET_MS).getUTCFullYear();

/** Início e fim (exclusivo) do ano, em horário de Brasília, como ISO UTC. */
export const limitesAno = (ano: number) => ({
  desde: new Date(Date.UTC(ano, 0, 1) + OFFSET_MS).toISOString(),
  ate: new Date(Date.UTC(ano + 1, 0, 1) + OFFSET_MS).toISOString(),
});

/** Anos que têm eventos, mais recente primeiro; o ano corrente sempre aparece. */
export function anosDisponiveis(inicios: string[], agora: Date = new Date()): number[] {
  return [...new Set([anoDe(agora), ...inicios.map(anoDe)])].sort((a, b) => b - a);
}

/** Lê "?ano=2026"; inválido ou ausente → ano corrente. */
export function anoEscolhido(valor: string | undefined, agora: Date = new Date()): number {
  const n = Number(valor);
  return Number.isInteger(n) && n >= 2000 && n <= 2100 ? n : anoDe(agora);
}
