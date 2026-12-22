import { NextResponse } from "next/server";
import { executarLembretesEquipe } from "@/lib/mensagens/envio";
import { cronNaoAutorizado } from "../autorizar";

// Lembretes da equipe (credencial, catering…): cada um uma vez por evento, X horas antes.
export async function GET(req: Request) {
  const negado = cronNaoAutorizado(req);
  if (negado) return negado;
  return NextResponse.json(await executarLembretesEquipe());
}
