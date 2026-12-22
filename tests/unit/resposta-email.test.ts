import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { assinaturaValida, limparResposta, textoDoHtml, tokenDoEndereco } from "@/lib/resposta-email";

describe("respostas por e-mail", () => {
  it("lê o token do endereço de resposta, só do nosso domínio", () => {
    expect(tokenDoEndereco("r-abcdefgh12345678@respostas.exemplo.com", "respostas.exemplo.com")).toBe("abcdefgh12345678");
    expect(tokenDoEndereco("Ingressos <R-ABCDEFGH12345678@Respostas.exemplo.com>", "respostas.exemplo.com")).toBe("abcdefgh12345678");
    expect(tokenDoEndereco("r-abcdefgh12345678@outro.com", "respostas.exemplo.com")).toBeNull();
    expect(tokenDoEndereco("naoresponda@respostas.exemplo.com", "respostas.exemplo.com")).toBeNull();
  });

  it("tira o e-mail original citado (Gmail, Outlook, iPhone)", () => {
    expect(limparResposta("Posso trocar o convidado?\n\nEm seg., 1 de dez. de 2026 às 10:00, Ingressos MRV <x@y.com> escreveu:\n> Olá")).toBe("Posso trocar o convidado?");
    expect(limparResposta("Ok, obrigado!\n\nOn Mon, Dec 1, 2026 at 10:00 AM Ingressos\n<x@y.com> wrote:\n> Hi")).toBe("Ok, obrigado!");
    expect(limparResposta("Pode sim.\n________________________________\nDe: Ingressos MRV <x@y.com>\nEnviado: ...")).toBe("Pode sim.");
    expect(limparResposta("Linha 1\n> citado\nLinha 2\n\nEnviado do meu iPhone")).toBe("Linha 1\nLinha 2");
  });

  it("HTML vira texto e para no trecho citado", () => {
    expect(textoDoHtml('<div>Oi,<br>tudo bem?</div><div class="gmail_quote">Em ... escreveu</div>').trim()).toBe("Oi,\ntudo bem?");
  });

  it("confere a assinatura do webhook e recusa adulterada ou antiga", async () => {
    const segredoBytes = Buffer.from("segredo-de-teste-do-webhook-123");
    const segredo = `whsec_${segredoBytes.toString("base64")}`;
    const corpo = JSON.stringify({ type: "email.received", data: { email_id: "x" } });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = createHmac("sha256", segredoBytes).update(`msg_1.${ts}.${corpo}`).digest("base64");
    const h = { id: "msg_1", timestamp: ts, assinatura: `v1,outra v1,${sig}` };
    expect(await assinaturaValida(corpo, h, segredo)).toBe(true);
    expect(await assinaturaValida(corpo + " ", h, segredo)).toBe(false);
    expect(await assinaturaValida(corpo, { ...h, id: "msg_2" }, segredo)).toBe(false);
    expect(await assinaturaValida(corpo, h, segredo, Date.now() + 10 * 60e3)).toBe(false);
    expect(await assinaturaValida(corpo, { ...h, assinatura: null }, segredo)).toBe(false);
  });
});
