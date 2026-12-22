"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { falha, type Resultado } from "@/lib/erros";
import { deInputLocal } from "@/lib/formato";
import { exigirStaff } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { separarEmails } from "@/lib/rotinas";

/** Título sempre automático: "Galo × Adversário" (jogo) ou o nome do show. */
function tituloEvento(tipo: string, adversario: string | null, atracao: string | null) {
  return tipo === "jogo" ? (adversario ? `Galo × ${adversario}` : "") : atracao ?? "";
}

/** Portões: jogo = 3 h antes do início; show = horário informado, no mesmo dia do show. */
function aberturaPortoes(tipo: string, inicio: string | null, horaShow: string) {
  if (!inicio) return null;
  if (tipo === "jogo") return new Date(new Date(inicio).getTime() - 3 * 3600e3).toISOString();
  if (!/^\d{2}:\d{2}$/.test(horaShow)) return null;
  const dia = inicio.slice(0, 10); // inicio vem como "AAAA-MM-DDTHH:MM:00-03:00" (horário de Brasília)
  return `${dia}T${horaShow}:00-03:00`;
}

function dadosEvento(form: FormData) {
  const cc = separarEmails(String(form.get("emails_cc") ?? ""));
  const tipo = String(form.get("tipo") ?? "jogo");
  const adversario = String(form.get("adversario") ?? "").trim() || null;
  const atracao = String(form.get("atracao") ?? "").trim() || null;
  const inicio = deInputLocal(form.get("inicio"));
  return {
    tipo,
    titulo: tituloEvento(tipo, adversario, atracao),
    adversario: tipo === "jogo" ? adversario : null,
    atracao: tipo === "show" ? atracao : null,
    competicao: String(form.get("competicao") ?? "").trim() || null,
    show_proprio: tipo === "show" ? form.get("show_proprio") === "on" : null,
    inicio,
    abertura_portoes: aberturaPortoes(tipo, inicio, String(form.get("portoes_hora") ?? "")),
    prazo_solicitacao: deInputLocal(form.get("prazo_solicitacao")),
    observacoes: String(form.get("observacoes") ?? "").trim() || null,
    ingressos_digitais: form.get("ingressos_digitais") === "on",
    resgate_unico: form.get("ingressos_digitais") === "on" && form.get("resgate_unico") === "on",
    orientacoes_convidado: String(form.get("orientacoes_convidado") ?? "").trim() || null,
    // nome exibido de cada setor (vazio = padrão)
    nomes_setores: Object.fromEntries((["camarote", "arquibancada", "pista"] as const)
      .map((s) => [s, String(form.get(`nome_setor_${s}`) ?? "").trim().slice(0, 60)]).filter(([, v]) => v)),
    exige_facial: form.get("exige_facial") === "on",
    tem_camarote: form.get("tem_camarote") === "on",
    permite_link: form.get("permite_link") === "on",
    emails_cc: cc.validos,
    cc_invalidos: cc.invalidos,
  };
}

export async function criarEvento(_: unknown, form: FormData): Promise<Resultado> {
  await exigirStaff();
  let cotas: unknown = undefined;
  const cotasTexto = String(form.get("cotas") ?? "");
  if (cotasTexto) {
    try { cotas = JSON.parse(cotasTexto); } catch { return { ok: false, erro: "Cotas personalizadas inválidas." }; }
  }
  const { cc_invalidos, ...dados } = dadosEvento(form);
  if (cc_invalidos.length) return { ok: false, erro: `E-mail em cópia inválido: ${cc_invalidos.join(", ")}` };
  const p = { ...dados, status: String(form.get("status") ?? "rascunho"), duplicar_de: String(form.get("duplicar_de") ?? "") || null, ...(cotas ? { cotas } : {}) };
  if (!p.titulo || !p.inicio) return { ok: false, erro: "Informe o adversário (ou o nome do show) e a data." };
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("criar_evento", { p });
  if (error) return falha(error);
  // colunas que o criar_evento não conhece
  if (p.resgate_unico || p.orientacoes_convidado || Object.keys(p.nomes_setores).length || !p.permite_link || p.emails_cc.length) {
    const { error: e2 } = await supabase.from("eventos")
      .update({ resgate_unico: p.resgate_unico, orientacoes_convidado: p.orientacoes_convidado, nomes_setores: p.nomes_setores, permite_link: p.permite_link, emails_cc: p.emails_cc })
      .eq("id", data as string);
    if (e2) return falha(e2);
  }
  redirect(`/eventos/${data}`);
}

export async function atualizarEvento(id: string, _: unknown, form: FormData): Promise<Resultado> {
  await exigirStaff();
  const { cc_invalidos, ...p } = dadosEvento(form);
  if (!p.titulo || !p.inicio) return { ok: false, erro: "Informe o adversário (ou o nome do show) e a data." };
  if (cc_invalidos.length) return { ok: false, erro: `E-mail em cópia inválido: ${cc_invalidos.join(", ")}` };
  const campos: Partial<typeof p> = { ...p };
  delete campos.tipo; // o tipo não muda depois de criado
  delete campos.tem_camarote; // não é coluna: liga/desliga o setor camarote (abaixo)
  const supabase = await supabaseServidor();
  const { error } = await supabase.from("eventos").update(campos).eq("id", id);
  if (error) return falha(error);
  const { data: cam } = await supabase.from("evento_setores").select("setor").eq("evento_id", id).eq("setor", "camarote").maybeSingle();
  if (!!cam !== p.tem_camarote) {
    const { error: e2 } = await supabase.rpc("definir_camarote", { p_evento: id, p_ativo: p.tem_camarote });
    if (e2) return falha(e2);
  }
  revalidatePath(`/eventos/${id}`, "layout");
  return { ok: true, mensagem: "Evento atualizado." };
}

export async function mudarStatusEvento(id: string, status: string): Promise<Resultado> {
  await exigirStaff();
  const supabase = await supabaseServidor();
  if (status === "fechado") {
    const { data, error } = await supabase.rpc("fechar_prazo", { p_evento: id });
    if (error) return falha(error);
    revalidatePath(`/eventos/${id}`);
    return { ok: true, mensagem: `Prazo encerrado. ${data} ingresso(s) não solicitados voltaram para o pool.` };
  }
  const { error } = await supabase.from("eventos").update({ status }).eq("id", id);
  if (error) return falha(error);
  revalidatePath(`/eventos/${id}`);
  return { ok: true };
}

/**
 * Salva de uma vez as cotas de um setor (e a capacidade). Remanejar é só tirar de uma área e pôr
 * em outra na mesma edição. Reduções vão primeiro, para o saldo nunca passar da capacidade no meio.
 */
export async function salvarCotas(
  evento: string, setor: string, capacidade: number, cotas: Record<string, number>, motivo: string,
): Promise<Resultado> {
  await exigirStaff();
  if (!motivo.trim()) return { ok: false, erro: "Informe o motivo da alteração (fica no histórico)." };
  const supabase = await supabaseServidor();
  const [{ data: atuais }, { data: set }] = await Promise.all([
    supabase.from("cotas").select("area_id, quantidade").eq("evento_id", evento).eq("setor", setor),
    supabase.from("evento_setores").select("capacidade, cota_por_area").eq("evento_id", evento).eq("setor", setor).single(),
  ]);
  const antes = new Map((atuais ?? []).map((c) => [c.area_id as string, c.quantidade as number]));
  const soma = Object.values(cotas).reduce((n, v) => n + v, 0);
  if (set?.cota_por_area && soma > capacidade) return { ok: false, erro: `A soma das áreas (${soma}) passa da capacidade (${capacidade}).` };
  const mudancas = Object.entries(cotas).filter(([a, v]) => v !== (antes.get(a) ?? 0)).sort((x, y) => (x[1] - (antes.get(x[0]) ?? 0)) - (y[1] - (antes.get(y[0]) ?? 0)));
  const passos: { area: string | null; qtd: number }[] = [];
  // capacidade: se diminui, depois das reduções; se aumenta, antes dos aumentos
  const capMuda = set && capacidade !== set.capacidade;
  for (const [a, v] of mudancas.filter(([a, v]) => v < (antes.get(a) ?? 0))) passos.push({ area: a, qtd: v });
  if (capMuda) passos.push({ area: null, qtd: capacidade });
  for (const [a, v] of mudancas.filter(([a, v]) => v > (antes.get(a) ?? 0))) passos.push({ area: a, qtd: v });
  for (const p of passos) {
    const { error } = await supabase.rpc("ajustar_cota", { p_evento: evento, p_setor: setor, p_area: p.area, p_quantidade: p.qtd, p_motivo: motivo });
    if (error) {
      revalidatePath(`/eventos/${evento}`, "layout");
      return falha(error);
    }
  }
  revalidatePath(`/eventos/${evento}`, "layout");
  return { ok: true, mensagem: passos.length ? `${passos.length} alteração(ões) salva(s).` : "Nada mudou." };
}

/** Excluir o evento e tudo dele (só Admin). */
export async function excluirEvento(id: string): Promise<Resultado> {
  const s = await exigirStaff();
  if (s.papel !== "admin") return { ok: false, erro: "Só o Admin pode excluir eventos." };
  const supabase = await supabaseServidor();
  const { data, error } = await supabase.rpc("excluir_evento", { p_evento: id });
  if (error) return falha(error);
  revalidatePath("/eventos");
  return { ok: true, mensagem: `“${data}” foi excluído.` };
}
