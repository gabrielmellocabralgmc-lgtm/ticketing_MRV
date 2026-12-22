import { beforeAll, describe, expect, it, vi } from "vitest";
import { criarCliente } from "../../src/lib/db/cliente";
import { BancoTeste } from "./helpers";

// A resposta de alguém a um e-mail do sistema vira mensagem no painel de Dúvidas.
let b: BancoTeste;
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({
  supabaseServico: async () => criarCliente({
    transacao: (fn) => b.db.transaction(async (tx) => {
      await tx.exec("reset role");
      return fn({ query: async (sql, params) => ({ rows: (await tx.query(sql, params as unknown[])).rows as never[] }) });
    }),
  }, null, { papelServico: "service_role" }),
}));

const { criarEnderecoResposta, processarRecebido } = await import("@/lib/mensagens/respostas");
const DOM = "respostas.exemplo.com";

beforeAll(async () => {
  b = await BancoTeste.criar();
  process.env.EMAIL_RESPOSTAS_DOMINIO = DOM;
}, 120_000);

const conteudo = (text: string) => async () => ({ text, html: null, headers: { from: "Ana Gestora <ana@mrv.com.br>" } });

describe("respostas por e-mail", () => {
  it("convocação respondida abre uma conversa da área; a mesma resposta não entra duas vezes", async () => {
    const dh = await b.areaId("dh");
    const [{ id: ev }] = await b.sql<{ id: string }>(`insert into eventos (tipo, titulo, inicio, status) values ('jogo', 'Galo × Resposta', now() + interval '10 days', 'aberto') returning id`);
    const end = await criarEnderecoResposta({ tipo: "convocacao_area", para_email: "ana@mrv.com.br", para_nome: "Ana Gestora", evento_id: ev, area_id: dh });
    expect(end).toMatch(new RegExp(`^r-[a-z0-9]{20}@${DOM.replace(/\./g, "\\.")}$`));

    const r = await processarRecebido({ email_id: "em_1", from: "ana@mrv.com.br", to: [end!, "ingresso.mrv@weareact3.com"], subject: "Re: convocação" },
      conteudo("Posso pedir 2 a mais?\n\nEm seg., 1 de dez. de 2026, Ingressos MRV escreveu:\n> texto"));
    expect(r).toBe("duvida");
    const [d] = await b.sql<{ id: string; autor_tipo: string; area_id: string; status: string }>(`select id, autor_tipo, area_id, status from duvidas where evento_id = $1`, [ev]);
    expect(d).toMatchObject({ autor_tipo: "gestor", area_id: dh, status: "aguardando" });
    const msgs = await b.sql<{ texto: string; de: string }>(`select texto, de from duvida_mensagens where duvida_id = $1`, [d.id]);
    expect(msgs).toEqual([{ de: "gestor", texto: "Posso pedir 2 a mais?\n\n(respondido por e-mail)" }]);

    expect(await processarRecebido({ email_id: "em_1", from: "ana@mrv.com.br", to: [end!] }, conteudo("de novo"))).toBe("repetido");

    // resposta ao aviso da conversa: continua a mesma
    const end2 = await criarEnderecoResposta({ tipo: "duvida", para_email: "ana@mrv.com.br", evento_id: ev, area_id: dh, duvida_id: d.id });
    await processarRecebido({ email_id: "em_2", from: "outra@gmail.com", to: [end2!] }, conteudo("Obrigada!"));
    const msgs2 = await b.sql<{ texto: string }>(`select texto from duvida_mensagens where duvida_id = $1 order by id`, [d.id]);
    expect(msgs2.at(-1)?.texto).toBe("Obrigada!\n\n(respondido por e-mail de outra@gmail.com)");
    expect((await b.sql(`select 1 from duvidas where evento_id = $1`, [ev])).length).toBe(1);
  });

  it("ignora e-mail sem endereço nosso, endereço desconhecido, resposta vazia e e-mails internos", async () => {
    expect(await processarRecebido({ email_id: "em_3", from: "x@y.com", to: [`naoresponda@${DOM}`] }, conteudo("oi"))).toMatch(/^ignorado/);
    expect(await processarRecebido({ email_id: "em_4", from: "x@y.com", to: [`r-zzzzzzzzzzzzzzzzzzzz@${DOM}`] }, conteudo("oi"))).toBe("ignorado: endereço desconhecido");
    const [{ id: ev }] = await b.sql<{ id: string }>(`insert into eventos (tipo, titulo, inicio, status) values ('jogo', 'Galo × Vazio', now() + interval '10 days', 'aberto') returning id`);
    const end = await criarEnderecoResposta({ tipo: "convocacao_area", para_email: "a@b.com", evento_id: ev });
    expect(await processarRecebido({ email_id: "em_5", from: "a@b.com", to: [end!] }, conteudo("> só citação"))).toBe("ignorado: resposta vazia");
    expect(await criarEnderecoResposta({ tipo: "resumo_marketing", para_email: "a@b.com", evento_id: ev })).toBeNull();
    expect(await criarEnderecoResposta({ tipo: "lembrete_equipe:1", para_email: "a@b.com", evento_id: ev })).toBeNull();
    const reg = await b.sql<{ id: string }>(`select id from emails_recebidos order by id`);
    expect(reg.map((r) => r.id)).toEqual(["em_1", "em_2", "em_3", "em_4", "em_5"]);
  });
});
