import { describe, expect, it } from "vitest";
import { anoDe, anoEscolhido, anosDisponiveis, limitesAno } from "@/lib/anos";

describe("separação por ano", () => {
  it("usa o horário de Brasília", () => {
    expect(anoDe("2027-01-01T01:00:00Z")).toBe(2026); // 22h de 31/12/2026 em Brasília
    expect(anoDe("2027-01-01T03:00:00Z")).toBe(2027);
  });
  it("limites do ano", () => {
    expect(limitesAno(2026)).toEqual({ desde: "2026-01-01T03:00:00.000Z", ate: "2027-01-01T03:00:00.000Z" });
  });
  it("anos com eventos, sempre com o ano corrente", () => {
    const agora = new Date("2027-01-10T12:00:00Z");
    expect(anosDisponiveis(["2026-10-17T22:00:00Z", "2026-11-30T22:00:00Z"], agora)).toEqual([2027, 2026]);
    expect(anosDisponiveis([], agora)).toEqual([2027]);
  });
  it("lê o ano da URL", () => {
    const agora = new Date("2027-01-10T12:00:00Z");
    expect(anoEscolhido("2026", agora)).toBe(2026);
    expect(anoEscolhido(undefined, agora)).toBe(2027);
    expect(anoEscolhido("abc", agora)).toBe(2027);
  });
});
