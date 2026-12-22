import { beforeAll, describe, expect, it } from "vitest";
import { assinarSessao, DURACAO_SESSAO_S, renovarSessao, verificarSessao } from "../../src/lib/auth/sessao-cookie";

const uid = "6661966b-3cf2-4f3d-9dba-0afa7d97815a";
beforeAll(() => { process.env.AUTH_SECRET = "segredo-de-teste-com-mais-de-32-caracteres!"; });

describe("cookie de sessão", () => {
  it("assina e confere", async () => {
    expect(await verificarSessao(await assinarSessao(uid))).toBe(uid);
  });
  it("recusa adulterado, de outro segredo ou expirado", async () => {
    const c = await assinarSessao(uid);
    const [, exp, sig] = c.split(".");
    expect(await verificarSessao(`aaaaaaaa-3cf2-4f3d-9dba-0afa7d97815a.${exp}.${sig}`)).toBeNull();
    expect(await verificarSessao(`${uid}.${Number(exp) + 1}.${sig}`)).toBeNull();
    expect(await verificarSessao(c, Date.now() + (DURACAO_SESSAO_S + 60) * 1000)).toBeNull();
    process.env.AUTH_SECRET = "outro-segredo-diferente-com-mais-de-32-caracteres";
    expect(await verificarSessao(c)).toBeNull();
    expect(await verificarSessao("lixo")).toBeNull();
  });
  it("renova sozinha depois de 1 dia de uso; sessão curta (Entrar como) não renova", async () => {
    process.env.AUTH_SECRET = "segredo-de-teste-com-mais-de-32-caracteres!";
    const agora = Date.now();
    const c = await assinarSessao(uid, agora);
    expect(await renovarSessao(c, agora + 3600e3)).toBeNull(); // renovada há menos de 1 dia
    const dias = (n: number) => agora + n * 24 * 3600e3;
    const nova = await renovarSessao(c, dias(100));
    expect(nova).not.toBeNull();
    // a renovada vale 180 dias a partir do dia 100
    expect(await verificarSessao(nova, dias(270))).toBe(uid);
    expect(await verificarSessao(c, dias(270))).toBeNull();
    const curta = await assinarSessao(uid, agora, 8 * 3600);
    expect(await renovarSessao(curta, agora + 2 * 3600e3)).toBeNull();
    expect(await renovarSessao("lixo")).toBeNull();
  });
});
