import { describe, expect, it } from "vitest";
import { calcularCatering, textoCatering } from "@/lib/catering";

const bebidas = [
  { id: "cerveja", nome: "Cerveja", unidade: "lata" },
  { id: "agua", nome: "Água", unidade: "garrafa" },
  { id: "suco", nome: "Suco", unidade: "un." },
];
const contagens = [
  { bebida_id: "cerveja", contratado: 100, contagem_final: 30, inicio: "2026-11-20T19:00:00Z", titulo: "Galo × B" },
  { bebida_id: "cerveja", contratado: 80, contagem_final: 5, inicio: "2026-11-01T19:00:00Z", titulo: "Galo × A" },
  { bebida_id: "agua", contratado: 50, contagem_final: null, inicio: "2026-11-20T19:00:00Z", titulo: "Galo × B" },
];

describe("sugestão de pedido do catering", () => {
  it("usa o último jogo: pedido − sobra", () => {
    const l = calcularCatering(bebidas, contagens);
    expect(l[0]).toMatchObject({ pedido: 100, sobra: 30, sugestao: 70, jogo: "Galo × B" });
    expect(l[1]).toMatchObject({ pedido: 50, sobra: null, sugestao: 50 }); // sobra não contada
    expect(l[2]).toMatchObject({ jogo: null, sugestao: null });
  });
  it("nunca sugere negativo", () => {
    const l = calcularCatering([bebidas[0]], [{ bebida_id: "cerveja", contratado: 10, contagem_final: 40, inicio: "2026-11-20T19:00:00Z", titulo: "X" }]);
    expect(l[0].sugestao).toBe(0);
  });
  it("texto do e-mail", () => {
    const t = textoCatering(calcularCatering(bebidas, contagens));
    expect(t).toContain("• Cerveja: pedir 70 lata (último jogo: pedido 100, sobrou 30)");
    expect(t).toContain("• Água: pedir 50 garrafa (último jogo: pedido 50, sobra não contada)");
    expect(t).toContain("• Suco: sem registro em jogos anteriores");
    expect(t).toContain("Base: Galo × B.");
  });
});
