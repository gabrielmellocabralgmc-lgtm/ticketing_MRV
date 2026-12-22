// Mensagens ao convidado. Na v1 o canal WhatsApp é "click-to-chat" (wa.me com texto pronto,
// disparado por uma pessoa da equipe). A interface CanalMensagem permite plugar a API oficial
// do WhatsApp Business e o e-mail (Resend) sem mudar quem chama.
import { dataLonga } from "@/lib/formato";
import { rotuloSetor, type NomesSetores, type Setor } from "@/lib/tipos";

export interface Mensagem {
  para: { nome: string; celular?: string | null; email?: string | null };
  /** Em cópia (só no e-mail). */
  cc?: string[];
  /** Endereço de resposta único deste e-mail (a resposta entra no painel de Dúvidas), além da caixa de ingressos. */
  responderTambem?: string | null;
  assunto: string;
  texto: string;
  html?: string;
  /** Arquivos anexados (só no e-mail). */
  anexos?: { nome: string; base64: string }[];
}

export interface CanalMensagem {
  id: "whatsapp_link" | "whatsapp_api" | "email";
  /** Envia (ou, no click-to-chat, devolve o link para a pessoa da equipe abrir). */
  enviar(m: Mensagem): Promise<{ ok: boolean; link?: string; erro?: string }>;
}

export function linkWhatsApp(celular: string | null | undefined, texto: string) {
  let d = (celular ?? "").replace(/\D/g, "");
  if (d && d.length <= 11) d = `55${d}`;
  return `https://wa.me/${d}?text=${encodeURIComponent(texto)}`;
}

export const whatsappLink: CanalMensagem = {
  id: "whatsapp_link",
  async enviar(m) {
    return { ok: true, link: linkWhatsApp(m.para.celular, m.texto) };
  },
};

/**
 * Endereço público do sistema (vai nos links de e-mail e de convite).
 * No navegador: o próprio endereço aberto. No servidor: SITE_URL (ou o antigo NEXT_PUBLIC_SITE_URL);
 * na Vercel, sem nenhuma das duas, usa o domínio de produção que ela informa sozinha.
 */
export const siteUrl = () => {
  if (typeof window !== "undefined") return window.location.origin;
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : undefined;
  return (process.env.SITE_URL || process.env.NEXT_PUBLIC_SITE_URL || vercel || "http://localhost:3000").replace(/\/$/, "");
};
export const linkTorcedor = (token: string) => `${siteUrl()}/i/${token}`;

interface DadosEvento {
  titulo: string;
  inicio: string;
  abertura_portoes?: string | null;
  nomes_setores?: NomesSetores;
}

export function textoConvite(o: { nome?: string | null; evento: DadosEvento; setor: Setor; area: string; token: string; qtd: number }) {
  return [
    `Olá${o.nome ? `, ${o.nome.split(" ")[0]}` : ""}! A MRV reservou ${o.qtd === 1 ? "um ingresso" : `${o.qtd} ingressos`} para você no ${o.evento.titulo} (${dataLonga(o.evento.inicio)}), ${rotuloSetor(o.setor, o.evento.nomes_setores)}, pela área ${o.area}.`,
    ``,
    `Para garantir, preencha seus dados (nome, CPF e celular) neste link:`,
    linkTorcedor(o.token),
    ``,
    `O pedido só vale depois de preenchido e aprovado pelo Marketing MRV.`,
  ].join("\n");
}

export function textoGaloId(o: { nome: string; evento: DadosEvento; setor: Setor; token: string }) {
  const camarote = o.setor === "camarote";
  return [
    `Olá, ${o.nome.split(" ")[0]}! Seu ingresso MRV para ${o.evento.titulo} (${dataLonga(o.evento.inicio)}) está separado, mas não encontramos a sua facial cadastrada no sistema do Galo.`,
    ``,
    `A entrada na Arena MRV é pelo reconhecimento facial. Já tem a facial cadastrada? Confirme aqui: ${linkTorcedor(o.token)}`,
    ``,
    `Ainda não tem?`,
    `1. Tenha cadastro ativo no Super App do Galo`,
    `2. Faça o cadastro facial em https://ingressos.galonaveia.com.br/`,
    `3. Confirme no mesmo link acima`,
    ``,
    camarote
      ? `Lembrete: o camarote MRV é corporativo. Quem convidou precisa estar presente durante o evento.`
      : `Setor: ${rotuloSetor(o.setor, o.evento.nomes_setores)}.`,
  ].join("\n");
}

export function textoIngressoEnviado(o: { nome: string; evento: DadosEvento; setor: Setor; token: string }) {
  return [
    `${o.nome.split(" ")[0]}, seu ingresso para ${o.evento.titulo} foi enviado pelo sistema do Atlético. 🎟️`,
    ``,
    `Ele está no Super App do Galo. Confirme aqui que recebeu: ${linkTorcedor(o.token)}`,
    o.evento.abertura_portoes ? `Portões abrem ${dataLonga(o.evento.abertura_portoes)}.` : ``,
    `Setor: ${rotuloSetor(o.setor, o.evento.nomes_setores)}. Leve um documento com foto.`,
    `Se não puder ir, avise quem convidou você.`,
  ].filter(Boolean).join("\n");
}
