import { describe, expect, it } from "vitest";
import { ccPara, chaveRotina, deveMandarLembrete, rotinaDe, separarEmails, type Rotina } from "@/lib/rotinas";
import { etapaResumoMarketing, deveLembrarAdmins } from "@/lib/resumo-marketing";

const jogo = "2027-02-05T19:00:00Z";
const h = (n: number) => new Date(jogo).getTime() - n * 3600e3;

describe("configuração das rotinas", () => {
  it("show usa a configuração do modelo base; sem linha no banco vale o padrão", () => {
    expect(chaveRotina("convocacao_area_show")).toBe("convocacao_area");
    const m = new Map<string, Rotina>([["convocacao_area", { chave: "convocacao_area", nome: "", quando: "", automatico: false, ativo: true, horas: null, leva_cc: false, ordem: 0 }]]);
    expect(rotinaDe(m, "convocacao_area_show").leva_cc).toBe(false);
    expect(rotinaDe(new Map(), "camarote_vp").leva_cc).toBe(true);
    expect(rotinaDe(new Map(), "lembrete_area").horas).toBe(24);
    expect(rotinaDe(new Map(), "ingresso_enviado")).toEqual({ ativo: true, horas: null, leva_cc: false });
  });

  it("separa e-mails digitados e aponta os inválidos", () => {
    expect(separarEmails("Ana@MRV.com.br; joao@mrv.com.br\nana@mrv.com.br, errado@")).toEqual({
      validos: ["ana@mrv.com.br", "joao@mrv.com.br"], invalidos: ["errado@"],
    });
  });

  it("CC não repete o próprio destinatário", () => {
    expect(ccPara(["a@x.com", "b@x.com"], "A@x.com")).toEqual(["b@x.com"]);
  });

  it("lembrete da equipe: uma vez, a partir de X horas antes", () => {
    expect(deveMandarLembrete(jogo, h(121), 120, false)).toBe(false);
    expect(deveMandarLembrete(jogo, h(119), 120, false)).toBe(true);
    expect(deveMandarLembrete(jogo, h(50), 120, true)).toBe(false);
    expect(deveMandarLembrete(jogo, h(-1), 120, false)).toBe(false);
  });
});

describe("horários ajustáveis", () => {
  it("resumo ao Marketing com outras antecedências e com a final desligada", () => {
    const cfg = { horas: 72, ativo: true, horasFinal: 12, ativoFinal: true };
    expect(etapaResumoMarketing(jogo, h(70), new Set(), cfg)).toBe("resumo_marketing");
    expect(etapaResumoMarketing(jogo, h(11), new Set(["resumo_marketing"]), cfg)).toBe("resumo_marketing_final");
    const semFinal = { ...cfg, ativoFinal: false };
    expect(etapaResumoMarketing(jogo, h(5), new Set(), semFinal)).toBe("resumo_marketing");
    expect(etapaResumoMarketing(jogo, h(5), new Set(), { ...semFinal, ativo: false })).toBeNull();
  });
  it("lembrete aos Admins com outra antecedência", () => {
    expect(deveLembrarAdmins(jogo, h(70), false, 72)).toBe(true);
    expect(deveLembrarAdmins(jogo, h(70), false)).toBe(false);
  });
});
