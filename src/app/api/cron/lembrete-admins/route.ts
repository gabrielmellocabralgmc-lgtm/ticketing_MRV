import { NextResponse } from "next/server";
import { executarLembreteAdmins } from "@/lib/mensagens/envio";
import { cronNaoAutorizado } from "../autorizar";

// Lembrete aos Admins 48h antes de cada jogo/evento (uma vez por evento).
export async function GET(req: Request) {
  const negado = cronNaoAutorizado(req);
  if (negado) return negado;
  return NextResponse.json(await executarLembreteAdmins());
}
