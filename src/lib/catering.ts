// Sugestão de pedido de bebidas do camarote (Golden Goal) para o próximo jogo:
// pedido no último jogo − o que sobrou nele (a sobra fica no estoque para o próximo).
// Dados do check-list do camarote (op_bebidas_jogo). Só regras e texto, para poder testar.

export interface BebidaCatering { id: string; nome: string; unidade: string }
export interface ContagemJogo { bebida_id: string; contratado: number | null; contagem_final: number | null; inicio: string; titulo: string }

export interface LinhaCatering { nome: string; unidade: string; pedido: number | null; sobra: number | null; sugestao: number | null; jogo: string | null }

/** Para cada bebida, o último jogo (antes do atual) que tem pedido ou sobra registrados. */
export function calcularCatering(bebidas: BebidaCatering[], contagens: ContagemJogo[]): LinhaCatering[] {
  return bebidas.map((b) => {
    const ult = contagens
      .filter((c) => c.bebida_id === b.id && (c.contratado !== null || c.contagem_final !== null))
      .sort((x, y) => y.inicio.localeCompare(x.inicio))[0];
    if (!ult) return { nome: b.nome, unidade: b.unidade, pedido: null, sobra: null, sugestao: null, jogo: null };
    const sugestao = ult.contratado === null ? null : Math.max(0, ult.contratado - (ult.contagem_final ?? 0));
    return { nome: b.nome, unidade: b.unidade, pedido: ult.contratado, sobra: ult.contagem_final, sugestao, jogo: ult.titulo };
  });
}

/** Bloco de texto para o e-mail ({{catering}}). */
export function textoCatering(linhas: LinhaCatering[]): string {
  if (!linhas.length) return "Nenhuma bebida cadastrada no check-list do camarote.";
  const jogos = [...new Set(linhas.map((l) => l.jogo).filter(Boolean))];
  const corpo = linhas.map((l) => {
    if (l.jogo === null) return `• ${l.nome}: sem registro em jogos anteriores`;
    if (l.sugestao === null) return `• ${l.nome}: sem o pedido do último jogo registrado (sobrou ${l.sobra ?? "?"} ${l.unidade})`;
    const sobra = l.sobra === null ? "sobra não contada" : `sobrou ${l.sobra}`;
    return `• ${l.nome}: pedir ${l.sugestao} ${l.unidade} (último jogo: pedido ${l.pedido}, ${sobra})`;
  });
  const base = jogos.length === 1 ? `Base: ${jogos[0]}.` : jogos.length ? `Base: último jogo com registro de cada bebida (${jogos.join("; ")}).` : "";
  return [...corpo, "", `Conta: pedido no último jogo − o que sobrou (a sobra continua no estoque). ${base}`].join("\n").trim();
}
