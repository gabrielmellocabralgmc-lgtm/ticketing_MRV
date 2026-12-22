// Respostas por e-mail: partes puras (testáveis) — assinatura do webhook (Svix, usado pelo Resend),
// token no endereço de resposta e limpeza do texto (tira o e-mail original citado).

/** "r-<token>@dominio" → token (ou null). */
export function tokenDoEndereco(endereco: string, dominio: string): string | null {
  const m = endereco.trim().toLowerCase().match(/<?r-([a-z0-9]{16,40})@([^>\s]+)>?$/);
  return m && m[2] === dominio.toLowerCase() ? m[1] : null;
}

const CORTES = [
  /^\s*(em|on)\s.{0,200}\s(escreveu|wrote)\s*:?\s*$/i, // "Em seg., 1 de dez. ... escreveu:" / "On ... wrote:"
  /^\s*-{2,}\s*(mensagem original|original message|forwarded message|mensagem encaminhada)/i,
  /^\s*(de|from)\s*:\s.+@/i,                             // cabeçalho do Outlook: "De: Fulano <x@y>"
  /^\s*_{10,}\s*$/,                                      // linha do Outlook antes do cabeçalho
  /^\s*enviado do meu (iphone|android|celular)/i,
  /^\s*sent from my /i,
];

/** Só o que a pessoa escreveu: corta no início do e-mail citado e tira linhas "> ...". */
export function limparResposta(texto: string): string {
  const linhas = texto.replace(/\r\n/g, "\n").split("\n");
  const out: string[] = [];
  for (let i = 0; i < linhas.length; i++) {
    const l = linhas[i];
    // Gmail às vezes quebra o "Em ... escreveu:" em duas linhas
    const juntas = `${l} ${linhas[i + 1] ?? ""}`;
    if (CORTES.some((re) => re.test(l)) || (/^\s*(em|on)\s/i.test(l) && /(escreveu|wrote)\s*:?\s*$/i.test(juntas))) break;
    if (/^\s*>/.test(l)) continue;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 4000);
}

/** HTML → texto simples (quando o e-mail chega sem a parte de texto). */
export function textoDoHtml(html: string): string {
  return html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<blockquote[\s\S]*$/i, "")                     // daqui para baixo é o e-mail citado
    .replace(/<div class="gmail_quote[\s\S]*$/i, "")
    .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|li|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

/**
 * Assinatura do webhook (padrão Svix, usado pelo Resend): HMAC-SHA256 de "id.timestamp.corpo" com o
 * segredo (base64, depois de "whsec_"); o cabeçalho traz uma ou mais "v1,<base64>". Recusa se o
 * horário estiver a mais de 5 min do relógio (evita reenvio de um pedido antigo).
 */
export async function assinaturaValida(corpo: string, h: { id: string | null; timestamp: string | null; assinatura: string | null }, segredo: string, agora = Date.now()): Promise<boolean> {
  if (!h.id || !h.timestamp || !h.assinatura || !segredo) return false;
  const ts = Number(h.timestamp);
  if (!Number.isFinite(ts) || Math.abs(agora / 1000 - ts) > 300) return false;
  const chave = Uint8Array.from(atob(segredo.replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const k = await crypto.subtle.importKey("raw", chave, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const esperada = b64(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(`${h.id}.${h.timestamp}.${corpo}`)));
  return h.assinatura.split(" ").some((p) => {
    const [versao, sig] = p.split(",");
    return versao === "v1" && sig?.length === esperada.length && iguais(sig, esperada);
  });
}

function iguais(a: string, b: string) {
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
