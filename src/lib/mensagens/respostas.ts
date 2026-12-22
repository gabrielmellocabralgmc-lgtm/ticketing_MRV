import "server-only";
// Respostas por e-mail → painel de Dúvidas. Liga quando EMAIL_RESPOSTAS_DOMINIO estiver configurado
// (domínio com recebimento ativo no Resend) e RESEND_WEBHOOK_SECRET (assinatura do webhook).
import { randomBytes } from "node:crypto";
import { buscarDuvida, novaDuvida, registrarMensagem } from "@/lib/duvidas";
import { limparResposta, textoDoHtml, tokenDoEndereco } from "@/lib/resposta-email";
import { supabaseServico } from "@/lib/supabase/server";

export const dominioRespostas = () => process.env.EMAIL_RESPOSTAS_DOMINIO?.trim().toLowerCase() || null;

/** E-mails internos (para a própria equipe): a resposta não vira dúvida. */
const INTERNOS = new Set(["lembrete_admin", "resumo_marketing", "resumo_marketing_final", "operacao_lista", "operacao_relatorio", "teste"]);
export const aceitaResposta = (tipo: string) => !INTERNOS.has(tipo.replace(/_show$/, "")) && !tipo.startsWith("lembrete_equipe");

/** Cria o endereço de resposta único deste e-mail (ou null se o recebimento não está configurado). */
export async function criarEnderecoResposta(ctx: {
  tipo: string; para_email: string; para_nome?: string | null;
  evento_id?: string | null; area_id?: string | null; ingresso_id?: string | null; duvida_id?: string | null;
}): Promise<string | null> {
  const dominio = dominioRespostas();
  if (!dominio || !aceitaResposta(ctx.tipo) || (!ctx.evento_id && !ctx.duvida_id)) return null;
  const token = [...randomBytes(20)].map((b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
  const { error } = await (await supabaseServico()).from("respostas_email").insert({
    token, tipo: ctx.tipo, evento_id: ctx.evento_id ?? null, area_id: ctx.area_id ?? null, ingresso_id: ctx.ingresso_id ?? null,
    duvida_id: ctx.duvida_id ?? null, para_nome: ctx.para_nome ?? null, para_email: ctx.para_email,
  });
  if (error) { console.error("[respostas] não criou o endereço:", error.message); return null; }
  return `r-${token}@${dominio}`;
}

export interface Recebido { email_id: string; from: string; to?: string[]; cc?: string[]; received_for?: string[]; subject?: string }
export interface Conteudo { text: string | null; html: string | null; headers?: Record<string, string> }

/** Conteúdo do e-mail recebido (o webhook só traz os metadados). */
export async function buscarConteudo(id: string): Promise<Conteudo> {
  const r = await fetch(`https://api.resend.com/emails/receiving/${encodeURIComponent(id)}`, {
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, cache: "no-store",
  });
  if (!r.ok) throw new Error(`Resend ${r.status}: ${await r.text()}`);
  const j = await r.json() as Conteudo;
  return { text: j.text ?? null, html: j.html ?? null, headers: j.headers };
}

/** Nome de quem mandou, a partir do cabeçalho "From: Nome <email>". */
const nomeDoCabecalho = (from?: string) => from?.match(/^\s*"?([^"<]+?)"?\s*</)?.[1]?.trim() || null;

/** Recebe a resposta e coloca na conversa certa. Devolve o que foi feito (fica em emails_recebidos). */
export async function processarRecebido(d: Recebido, buscar = buscarConteudo): Promise<string> {
  const sb = await supabaseServico();
  const { data: ja } = await sb.from("emails_recebidos").select("id").eq("id", d.email_id).maybeSingle();
  if (ja) return "repetido";
  const registrar = async (resultado: string, extra: { token?: string | null; texto?: string | null; duvida_id?: string | null } = {}) => {
    await sb.from("emails_recebidos").insert({ id: d.email_id, de: d.from, assunto: d.subject ?? null, resultado, token: extra.token ?? null, texto: extra.texto ?? null, duvida_id: extra.duvida_id ?? null });
    return resultado;
  };
  const dominio = dominioRespostas();
  if (!dominio) return registrar("ignorado: recebimento não configurado");
  const token = [...(d.to ?? []), ...(d.cc ?? []), ...(d.received_for ?? [])].map((e) => tokenDoEndereco(e, dominio)).find(Boolean) ?? null;
  if (!token) return registrar("ignorado: sem endereço de resposta");
  const { data: ctx } = await sb.from("respostas_email").select("*").eq("token", token).maybeSingle();
  if (!ctx) return registrar("ignorado: endereço desconhecido", { token });
  const c = ctx as { tipo: string; evento_id: string | null; area_id: string | null; ingresso_id: string | null; duvida_id: string | null; para_nome: string | null; para_email: string };

  const conteudo = await buscar(d.email_id);
  const texto = limparResposta(conteudo.text ?? textoDoHtml(conteudo.html ?? ""));
  if (!texto) return registrar("ignorado: resposta vazia", { token });
  const de = d.from.trim().toLowerCase();
  const nome = nomeDoCabecalho(conteudo.headers?.from) ?? c.para_nome ?? de;
  // respondeu de outro endereço (encaminhou, conta pessoal): fica anotado na mensagem
  const msg = `${texto}${de !== c.para_email.toLowerCase() ? `\n\n(respondido por e-mail de ${de})` : "\n\n(respondido por e-mail)"}`;

  // resposta a um aviso de dúvida: continua a mesma conversa
  if (c.duvida_id) {
    const dv = await buscarDuvida(c.duvida_id);
    if (dv) {
      await registrarMensagem(dv.id, dv.autor_tipo === "convidado" ? "convidado" : "gestor", null, nome, msg);
      return registrar("duvida", { token, texto, duvida_id: dv.id });
    }
  }
  if (!c.evento_id) return registrar("ignorado: e-mail sem evento", { token, texto });
  // convidado (e-mail do ingresso) ou gestor/diretor (convocação, camarote…): abre uma conversa
  let autorUser: string | null = null;
  if (!c.ingresso_id) {
    const { data: p } = await sb.from("perfis").select("user_id").eq("email", c.para_email).maybeSingle();
    autorUser = (p?.user_id as string | undefined) ?? null;
  }
  const id = await novaDuvida({
    evento_id: c.evento_id, area_id: c.area_id, ingresso_id: c.ingresso_id,
    autor_tipo: c.ingresso_id ? "convidado" : "gestor", autor_user: autorUser,
    autor_nome: c.para_nome || nome, autor_email: c.para_email,
  }, msg);
  return registrar("duvida", { token, texto, duvida_id: id });
}
