import { Titulo } from "@/components/ui";
import { CHAVE_LOGO, imagensDisponiveis } from "@/lib/imagens";
import { envioReal } from "@/lib/mensagens/envio";
import { exigirAdmin } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { EditorEmails, type Envio, type Modelo } from "./editor";

export const metadata = { title: "E-mails" };

export default async function Emails() {
  await exigirAdmin();
  const supabase = await supabaseServidor();
  const [{ data: modelos }, { data: envios }, img] = await Promise.all([
    supabase.from("modelos_email").select("chave, nome, descricao, assunto, corpo, atualizado_em").order("chave"),
    supabase.from("envios").select("id, tipo, para_nome, para_email, cc, assunto, corpo, status, erro, criado_em").order("id", { ascending: false }).limit(300),
    imagensDisponiveis(),
  ]);
  const ordem = ["convocacao_area", "convocacao_area_show", "lembrete_area", "lembrete_area_show", "camarote_vp", "camarote_diretoria", "camarote_gestor", "operacao_lista", "operacao_relatorio", "resumo_marketing", "resumo_marketing_final", "lembrete_admin", "ingresso_digital", "ingresso_resgate", "lembrete_resgate", "convite_convidado", "convite_convidado_show", "galo_id", "ingresso_enviado", "ingresso_enviado_show", "lembrete_facial"];
  // "Lista para validar" saiu das rotinas (dez/2026): o modelo fica no banco, mas não aparece mais
  const lista = ((modelos ?? []) as Modelo[]).filter((m) => m.chave !== "validacao_pendente").sort((a, b) => ordem.indexOf(a.chave) - ordem.indexOf(b.chave));
  return (
    <>
      <Titulo voltar={{ href: "/admin", rotulo: "Configurações" }} sub={`Textos que o sistema manda às áreas e aos convidados. Quem responder a um e-mail cai na caixa ${process.env.EMAIL_RESPONDER_PARA || process.env.EMAIL_OPERACIONAL || "ingresso.mrv@weareact3.com"}.`}>E-mails</Titulo>
      <EditorEmails modelos={lista} envios={(envios ?? []) as Envio[]} logoUrl={img[CHAVE_LOGO]} envioReal={envioReal()} />
    </>
  );
}
