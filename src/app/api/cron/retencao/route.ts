import { NextResponse } from "next/server";
import { supabaseServico } from "@/lib/supabase/server";
import { cronNaoAutorizado } from "../autorizar";

// Diário: anonimiza dados pessoais vencidos pela política de retenção (config.retencao_meses)
// e apaga os endereços de resposta / e-mails recebidos com mais de 180 dias.
export async function GET(req: Request) {
  const negado = cronNaoAutorizado(req);
  if (negado) return negado;
  const sb = await supabaseServico();
  const { data, error } = await sb.rpc("anonimizar_por_retencao", { p_meses: null });
  if (error) return NextResponse.json({ erro: error.message }, { status: 500 });
  // endereços de resposta e e-mails recebidos (têm e-mail e texto de pessoas): 180 dias bastam
  const limite = new Date(Date.now() - 180 * 24 * 3600e3).toISOString();
  await sb.from("respostas_email").delete().lt("criado_em", limite);
  await sb.from("emails_recebidos").delete().lt("criado_em", limite);
  return NextResponse.json(data);
}
