import { describe, expect, it } from "vitest";
import { BancoTeste } from "./helpers";

// Configurações › Rotinas de e-mail: Admin altera; Marketing só lê; responsável não vê.
describe("rotinas de e-mail e lembretes da equipe", () => {
  it("rotinas com os valores de antes, permissões e CC no evento", async () => {
    const b = await BancoTeste.criar();
    const adm = await b.criarUsuario("Admin Rotinas", "admin");
    const mkt = await b.criarUsuario("Mkt Rotinas", "marketing");
    const resp = await b.criarUsuario("Resp Rotinas", "responsavel", ["dh"]);

    const rot = await b.sql<{ chave: string; horas: number | null; leva_cc: boolean }>(`select chave, horas, leva_cc from rotinas_email order by ordem`);
    expect(rot.find((r) => r.chave === "lembrete_area")?.horas).toBe(24); // veio do config antigo
    expect(rot.find((r) => r.chave === "lembrete_admin")?.horas).toBe(48);
    expect(rot.filter((r) => r.leva_cc).map((r) => r.chave)).toEqual(["convocacao_area", "camarote_vp", "camarote_diretoria", "camarote_gestor"]);

    await b.como(adm, `update rotinas_email set horas = 72 where chave = 'lembrete_admin'`);
    expect((await b.sql<{ horas: number }>(`select horas from rotinas_email where chave = 'lembrete_admin'`))[0].horas).toBe(72);
    // Marketing lê mas não altera (a RLS ignora o update)
    expect((await b.como(mkt, `select chave from rotinas_email`)).length).toBeGreaterThan(5);
    await b.como(mkt, `update rotinas_email set horas = 5 where chave = 'lembrete_admin'`);
    expect((await b.sql<{ horas: number }>(`select horas from rotinas_email where chave = 'lembrete_admin'`))[0].horas).toBe(72);
    expect(await b.como(resp, `select * from rotinas_email`).catch(() => [])).toEqual([]);
    await expect(b.como(adm, `update rotinas_email set horas = 0 where chave = 'lembrete_admin'`)).rejects.toThrow();

    // lembretes: dois exemplos; só Admin cria
    expect((await b.sql(`select 1 from lembretes_equipe`)).length).toBe(2);
    await b.como(adm, `insert into lembretes_equipe (titulo, texto, horas_antes) values ('Teste', 'Texto', 24)`);
    await expect(b.como(mkt, `insert into lembretes_equipe (titulo, texto, horas_antes) values ('X', 'Y', 24)`)).rejects.toThrow();

    // CC do evento
    const [{ id: ev }] = await b.sql<{ id: string }>(`insert into eventos (tipo, titulo, inicio, status, emails_cc) values ('jogo', 'Galo × CC', now() + interval '10 days', 'aberto', '{a@mrv.com.br}') returning id`);
    expect((await b.sql<{ emails_cc: string[] }>(`select emails_cc from eventos where id = $1`, [ev]))[0].emails_cc).toEqual(["a@mrv.com.br"]);
  }, 120_000);
});
