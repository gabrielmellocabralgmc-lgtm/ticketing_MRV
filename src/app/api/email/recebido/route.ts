import { NextResponse } from "next/server";
import { assinaturaValida } from "@/lib/resposta-email";
import { processarRecebido, type Recebido } from "@/lib/mensagens/respostas";

// Webhook do Resend (evento email.received): a resposta de alguém a um e-mail do sistema vira
// mensagem no painel de Dúvidas. Configurado no Resend › Webhooks; segredo em RESEND_WEBHOOK_SECRET.
export async function POST(req: Request) {
  const corpo = await req.text();
  const ok = await assinaturaValida(corpo, {
    id: req.headers.get("svix-id"), timestamp: req.headers.get("svix-timestamp"), assinatura: req.headers.get("svix-signature"),
  }, process.env.RESEND_WEBHOOK_SECRET ?? "");
  if (!ok) return NextResponse.json({ erro: "assinatura inválida" }, { status: 401 });
  let ev: { type?: string; data?: Recebido };
  try { ev = JSON.parse(corpo); } catch { return NextResponse.json({ erro: "JSON inválido" }, { status: 400 }); }
  if (ev.type !== "email.received" || !ev.data?.email_id) return NextResponse.json({ ok: true, ignorado: ev.type });
  try {
    const resultado = await processarRecebido(ev.data);
    console.log("[email-recebido]", ev.data.email_id, resultado);
    return NextResponse.json({ ok: true, resultado });
  } catch (e) {
    // erro passageiro (banco, API do Resend): 500 faz o Resend tentar de novo
    console.error("[email-recebido] falhou:", e);
    return NextResponse.json({ erro: "falha ao processar" }, { status: 500 });
  }
}
