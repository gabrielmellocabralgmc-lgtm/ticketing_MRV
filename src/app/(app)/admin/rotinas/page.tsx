import { Titulo } from "@/components/ui";
import { caixaIngressos, type LembreteEquipe } from "@/lib/mensagens/envio";
import type { Rotina } from "@/lib/rotinas";
import { exigirAdmin } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { EditorRotinas } from "./editor";

export const metadata = { title: "Rotinas de e-mail" };

export default async function Rotinas() {
  await exigirAdmin();
  const sb = await supabaseServidor();
  const [{ data: rotinas }, { data: lembretes }] = await Promise.all([
    sb.from("rotinas_email").select("chave, nome, quando, automatico, ativo, horas, leva_cc, ordem").order("ordem"),
    sb.from("lembretes_equipe").select("id, titulo, texto, horas_antes, para, tipo_evento, so_com_camarote, ativo, ordem").order("ordem").order("horas_antes", { ascending: false }),
  ]);
  return (
    <>
      <Titulo voltar={{ href: "/admin", rotulo: "Configurações" }}
        sub="Quando cada e-mail sai, quais levam as pessoas em cópia (CC) do evento e os lembretes da equipe. Os textos ficam em Configurações › E-mails.">
        Rotinas de e-mail
      </Titulo>
      <EditorRotinas rotinas={(rotinas ?? []) as Rotina[]} lembretes={(lembretes ?? []) as LembreteEquipe[]} caixa={caixaIngressos()} />
    </>
  );
}
