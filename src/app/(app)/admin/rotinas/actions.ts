"use server";
import { revalidatePath } from "next/cache";
import { falha, type Resultado } from "@/lib/erros";
import { cateringAntesDe, enviarModelo, perfisPorPapel, resumoEnvio } from "@/lib/mensagens/envio";
import { EXEMPLO } from "@/lib/mensagens/modelos";
import { separarEmails } from "@/lib/rotinas";
import { exigirAdmin } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";

const horasValidas = (h: number | null) => h === null || (Number.isInteger(h) && h >= 1 && h <= 720);

/** Liga/desliga, antecedência e "leva o CC do evento" de uma rotina. */
export async function salvarRotina(chave: string, r: { ativo: boolean; horas: number | null; leva_cc: boolean }): Promise<Resultado> {
  const s = await exigirAdmin();
  if (!horasValidas(r.horas)) return { ok: false, erro: "A antecedência vai de 1 a 720 horas (30 dias)." };
  const sb = await supabaseServidor();
  const { error } = await sb.from("rotinas_email")
    .update({ ativo: r.ativo, horas: r.horas, leva_cc: r.leva_cc, atualizado_em: new Date().toISOString(), atualizado_por: s.userId })
    .eq("chave", chave);
  if (error) return falha(error);
  await sb.rpc("registrar_auditoria", { p_acao: "alterar", p_entidade: "rotina_email", p_entidade_id: chave, p_detalhes: r });
  revalidatePath("/admin/rotinas");
  return { ok: true, mensagem: "Rotina salva." };
}

export interface LembreteForm {
  id?: string; titulo: string; texto: string; horas_antes: number; para: string;
  tipo_evento: "todos" | "jogo" | "show"; so_com_camarote: boolean; ativo: boolean;
}

/** Cria ou altera um lembrete da equipe. */
export async function salvarLembrete(l: LembreteForm): Promise<Resultado> {
  const s = await exigirAdmin();
  if (!l.titulo.trim() || !l.texto.trim()) return { ok: false, erro: "Preencha o título e o texto." };
  if (!horasValidas(l.horas_antes)) return { ok: false, erro: "A antecedência vai de 1 a 720 horas (30 dias)." };
  const { validos, invalidos } = separarEmails(l.para);
  if (invalidos.length) return { ok: false, erro: `E-mail inválido: ${invalidos.join(", ")}` };
  const linha = {
    titulo: l.titulo.trim(), texto: l.texto.trim(), horas_antes: l.horas_antes, para: validos,
    tipo_evento: l.tipo_evento, so_com_camarote: l.so_com_camarote, ativo: l.ativo,
    atualizado_em: new Date().toISOString(), atualizado_por: s.userId,
  };
  const sb = await supabaseServidor();
  const { error } = l.id ? await sb.from("lembretes_equipe").update(linha).eq("id", l.id) : await sb.from("lembretes_equipe").insert(linha);
  if (error) return falha(error);
  await sb.rpc("registrar_auditoria", { p_acao: "alterar", p_entidade: "lembrete_equipe", p_entidade_id: l.id ?? l.titulo, p_detalhes: null });
  revalidatePath("/admin/rotinas");
  return { ok: true, mensagem: l.id ? "Lembrete salvo." : "Lembrete criado." };
}

export async function removerLembrete(id: string): Promise<Resultado> {
  await exigirAdmin();
  const sb = await supabaseServidor();
  const { error } = await sb.from("lembretes_equipe").delete().eq("id", id);
  if (error) return falha(error);
  await sb.rpc("registrar_auditoria", { p_acao: "excluir", p_entidade: "lembrete_equipe", p_entidade_id: id, p_detalhes: null });
  revalidatePath("/admin/rotinas");
  return { ok: true, mensagem: "Lembrete removido." };
}

/** Manda o lembrete (como está na tela) para os Admins, com um jogo de exemplo. */
export async function testarLembrete(titulo: string, texto: string): Promise<Resultado> {
  const s = await exigirAdmin();
  if (!titulo.trim() || !texto.trim()) return { ok: false, erro: "Preencha o título e o texto." };
  const para = (await perfisPorPapel(["admin"])).map((a) => ({ nome: a.nome, email: a.email }));
  if (!para.some((p) => p.email.toLowerCase() === s.email.toLowerCase())) para.push({ nome: s.nome, email: s.email });
  // {{catering}} no teste: a conta real, com base no último jogo que já aconteceu
  const vars = texto.includes("{{catering}}") ? { ...EXEMPLO, catering: await cateringAntesDe(new Date().toISOString()) } : EXEMPLO;
  const r = await enviarModelo(para.map((p) => ({ tipo: "teste", para: p, vars })),
    { autor: s.userId, modelo: { assunto: `[TESTE] ${titulo.trim()} · {{jogo}} ({{quando}})`, corpo: texto } });
  return r.falhas ? { ok: false, erro: r.erros.join("; ") } : { ok: true, mensagem: `Teste para ${para.length} Admin(s): ${resumoEnvio(r)}.` };
}
