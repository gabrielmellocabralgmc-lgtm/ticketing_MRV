import "server-only";
// Envio de e-mails a partir dos modelos editáveis. Com RESEND_API_KEY sai pelo Resend
// (domínio ingressos.weareact3.com); sem ela (modo demo/local), fica registrado como "simulado".
// Tudo vai para a tabela `envios` (caixa de saída).
import { dataHora, dataLonga } from "@/lib/formato";
import { formatarCpf } from "@/lib/cpf";
import { CHAVE_LOGO, chaveCapaEvento, chaveMapaEvento, imagensDisponiveis } from "@/lib/imagens";
import { linkTorcedor, siteUrl } from "@/lib/mensagens";
import { canalEmail } from "@/lib/mensagens/email";
import { htmlEmail, preencher } from "@/lib/mensagens/modelos";
import { supabaseServico } from "@/lib/supabase/server";
import { rotuloSetor, type NomesSetores, type Setor, type StatusIngresso } from "@/lib/tipos";
import { ccPara, rotinaDe, type Rotina } from "@/lib/rotinas";
import { criarEnderecoResposta } from "@/lib/mensagens/respostas";

export type Vars = Record<string, string | number | null | undefined>;

export interface ItemEnvio {
  tipo: string;
  para: { nome?: string | null; email: string };
  vars: Vars;
  botao?: { rotulo: string; url: string };
  evento_id?: string | null;
  area_id?: string | null;
  ingresso_id?: string | null;
}

export interface ResultadoEnvio {
  enviados: number;
  simulados: number;
  falhas: number;
  erros: string[];
}

export const envioReal = () => !!process.env.RESEND_API_KEY;

/** Configuração das rotinas (Configurações › Rotinas de e-mail). Sem a tabela, valem os padrões. */
export async function carregarRotinas(): Promise<Map<string, Rotina>> {
  const { data, error } = await (await supabaseServico()).from("rotinas_email").select("chave, nome, quando, automatico, ativo, horas, leva_cc, ordem");
  if (error) return new Map();
  return new Map(((data ?? []) as Rotina[]).map((r) => [r.chave, r]));
}

/** E-mails que o convidado recebe: levam a capa do evento, quando houver. */
/** E-mails dos gestores das áreas: levam o mapa do evento, quando houver. */
const PARA_GESTOR = new Set(["convocacao_area", "lembrete_area"]);
const PARA_CONVIDADO = new Set(["convite_convidado", "galo_id", "ingresso_enviado", "lembrete_facial", "ingresso_digital", "ingresso_resgate", "lembrete_resgate"]);

export async function enviarModelo(itens: ItemEnvio[], opcoes: {
  autor?: string | null; modelo?: { assunto: string; corpo: string }; anexos?: { nome: string; base64: string }[];
  /** Testes ("só para mim"): nunca levam o CC do evento. */
  semCc?: boolean;
} = {}): Promise<ResultadoEnvio> {
  const res: ResultadoEnvio = { enviados: 0, simulados: 0, falhas: 0, erros: [] };
  if (!itens.length) return res;
  const sb = await supabaseServico();
  // shows usam "<chave>_show" quando esse modelo existe
  const evIds = [...new Set(itens.map((i) => i.evento_id).filter(Boolean))] as string[];
  const { data: tiposEv } = evIds.length ? await sb.from("eventos").select("id, tipo, emails_cc").in("id", evIds) : { data: [] };
  const ehShow = new Set(((tiposEv ?? []) as { id: string; tipo: string }[]).filter((e) => e.tipo === "show").map((e) => e.id));
  // CC do evento: só nos e-mails marcados "leva o CC do evento" em Configurações › Rotinas de e-mail
  const ccEvento = new Map(((tiposEv ?? []) as { id: string; emails_cc?: string[] | null }[]).map((e) => [e.id, e.emails_cc ?? []]));
  const rotinas = !opcoes.modelo && !opcoes.semCc && [...ccEvento.values()].some((c) => c.length) ? await carregarRotinas() : new Map<string, Rotina>();
  const tipos = [...new Set(itens.flatMap((i) => [i.tipo, `${i.tipo}_show`]))];
  const { data: modelos } = await sb.from("modelos_email").select("chave, assunto, corpo").in("chave", tipos);
  const porChave = new Map((modelos ?? []).map((m) => [m.chave as string, m as { assunto: string; corpo: string }]));
  const img = await imagensDisponiveis();
  const logoUrl = img[CHAVE_LOGO] ? `${siteUrl()}${img[CHAVE_LOGO]}` : undefined;
  const canal = envioReal() ? canalEmail() : null;

  for (const item of itens) {
    const modelo = opcoes.modelo
      ?? (item.evento_id && ehShow.has(item.evento_id) ? porChave.get(`${item.tipo}_show`) : undefined)
      ?? porChave.get(item.tipo);
    if (!modelo) { res.falhas++; res.erros.push(`Modelo ${item.tipo} não encontrado`); continue; }
    const assunto = preencher(modelo.assunto, item.vars);
    const texto = preencher(modelo.corpo, item.vars);
    const cc = item.evento_id && !opcoes.modelo && !opcoes.semCc && rotinaDe(rotinas, item.tipo).leva_cc ? ccPara(ccEvento.get(item.evento_id) ?? [], item.para.email) : [];
    let status: "enviado" | "simulado" | "falhou" = "simulado";
    let erro: string | null = null;
    // endereços de teste (@*.invalid / @exemplo.com) nunca saem de verdade: só ficam na caixa de saída
    const ficticio = /@([^@]+\.)?(invalid|exemplo\.com|example\.com)$/i.test(item.para.email);
    if (canal && !ficticio) {
      const capa = item.evento_id && PARA_CONVIDADO.has(item.tipo) ? img[chaveCapaEvento(item.evento_id)] : undefined;
      const mapa = item.evento_id && PARA_GESTOR.has(item.tipo) ? img[chaveMapaEvento(item.evento_id)] : undefined;
      // "Tenho uma dúvida": gestor vai para a conversa da área; convidado, para a página do ingresso
      const linkPessoal = typeof item.vars.link === "string" && item.vars.link.includes("/i/") ? item.vars.link : null;
      const duvidaUrl = item.evento_id && item.area_id && PARA_GESTOR.has(item.tipo) ? `${siteUrl()}/eventos/${item.evento_id}/areas/${item.area_id}#duvidas`
        : PARA_CONVIDADO.has(item.tipo) && linkPessoal ? `${linkPessoal}#ajuda` : undefined;
      const html = htmlEmail(texto, {
        logoUrl, botao: item.botao, siteUrl: siteUrl(),
        capaUrl: capa ? `${siteUrl()}${capa}` : undefined, mapaUrl: mapa ? `${siteUrl()}${mapa}` : undefined,
        duvida: { url: duvidaUrl },
      });
      const responderTambem = opcoes.modelo ? null : await criarEnderecoResposta({
        tipo: item.tipo, para_email: item.para.email, para_nome: item.para.nome,
        evento_id: item.evento_id, area_id: item.area_id, ingresso_id: item.ingresso_id,
      });
      const r = await canal.enviar({ para: { nome: item.para.nome ?? "", email: item.para.email }, cc, responderTambem, assunto, texto, html, anexos: opcoes.anexos });
      status = r.ok ? "enviado" : "falhou";
      erro = r.ok ? null : r.erro ?? "erro";
    }
    if (status === "enviado") res.enviados++;
    else if (status === "simulado") res.simulados++;
    else { res.falhas++; res.erros.push(`${item.para.email}: ${erro}`); }
    await sb.from("envios").insert({
      tipo: item.tipo, evento_id: item.evento_id ?? null, area_id: item.area_id ?? null, ingresso_id: item.ingresso_id ?? null,
      para_nome: item.para.nome ?? null, para_email: item.para.email, cc: cc.length ? cc : null, assunto, corpo: texto, status, erro, criado_por: opcoes.autor ?? null,
    });
  }
  return res;
}

export function resumoEnvio(r: ResultadoEnvio) {
  const partes = [];
  if (r.enviados) partes.push(`${r.enviados} enviado(s)`);
  if (r.simulados) partes.push(`${r.simulados} registrado(s) na caixa de saída (modo sem envio real)`);
  if (r.falhas) partes.push(`${r.falhas} com falha`);
  return partes.join(", ") || "Nenhum e-mail para enviar.";
}

// ---------------------------------------------------------------- variáveis comuns
export interface EventoVars {
  id: string;
  titulo: string;
  inicio: string;
  abertura_portoes: string | null;
  prazo_solicitacao: string | null;
  prazo_validacao: string | null;
  /** Evento exige facial: os e-mails incluem as orientações do Super App do Galo. */
  exige_facial?: boolean;
  /** "jogo" ou "show": shows usam os modelos "<chave>_show" quando existem. */
  tipo?: string;
  /** Ingresso (PDF/link) enviado pelo sistema por e-mail. */
  ingressos_digitais?: boolean;
  /** Link de resgate de uso único (ex.: Eventim): o convidado resgata pela página pessoal. */
  resgate_unico?: boolean;
  /** Orientações extras do evento para o convidado (idade, documentos etc.). */
  orientacoes_convidado?: string | null;
  /** Nomes dos setores neste evento (ex.: { pista: "Cadeira Inferior" }). */
  nomes_setores?: NomesSetores;
}

/** Passo a passo de como o convidado recebe o ingresso, conforme o evento. */
export function textoComoReceber(ev: Pick<EventoVars, "tipo" | "ingressos_digitais" | "exige_facial" | "resgate_unico">) {
  if (ev.ingressos_digitais && ev.resgate_unico) {
    return "O ingresso é um LINK ÚNICO da Eventim, enviado por e-mail (remetente naoresponda@ingressos.weareact3.com). Antes de resgatar, o próprio convidado precisa baixar o app EVENTIM BRASIL no celular que vai levar ao evento, criar a conta com os próprios dados (nome, CPF e e-mail) e entrar no app. O resgate é feito pela página pessoal do convidado e só pode ser feito UMA VEZ: depois disso o ingresso fica na conta Eventim dele e não pode ser repassado. Por isso o e-mail informado precisa ser o de quem vai ao evento.";
  }
  if (ev.ingressos_digitais) {
    return "O ingresso chega por e-mail (remetente naoresponda@ingressos.weareact3.com), com o botão “Baixar meu ingresso”: pode ser um PDF ou um link da bilheteria, conforme o evento. Ele também fica na página pessoal do convidado, junto com as orientações do dia. Vale conferir a caixa de spam.";
  }
  if (ev.tipo === "jogo" || ev.exige_facial) {
    return "O ingresso é enviado pelo Super App do Galo, até 4h antes do evento, e a entrada na Arena MRV é pelo reconhecimento facial (cadastro em https://ingressos.galonaveia.com.br/).";
  }
  return "A MRV envia o ingresso antes do evento, pelos contatos informados (e-mail e WhatsApp), com as orientações do dia.";
}

const TZ = "America/Sao_Paulo";
const diaSemana = (d: Date) => { const s = new Intl.DateTimeFormat("pt-BR", { weekday: "long", timeZone: TZ }).format(d); return s.charAt(0).toUpperCase() + s.slice(1); };
const diaMes = (d: Date) => new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: TZ }).format(d);
const horaMin = (d: Date) => new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: TZ }).format(d);
/** "Domingo, 11/10 | 16:00h" */
export const quando = (iso: string) => { const d = new Date(iso); return `${diaSemana(d)}, ${diaMes(d)} | ${horaMin(d)}h`; };
/** "Quarta-feira, 07/10, às 16h" (ou 16h30) */
export const prazoCurto = (iso: string) => {
  const d = new Date(iso); const [h, m] = horaMin(d).split(":");
  return `${diaSemana(d)}, ${diaMes(d)}, às ${Number(h)}h${m === "00" ? "" : m}`;
};

export function varsEvento(ev: EventoVars): Vars {
  return {
    jogo: ev.titulo,
    quando: quando(ev.inicio),
    prazo_curto: ev.prazo_solicitacao ? prazoCurto(ev.prazo_solicitacao) : null,
    data: dataLonga(ev.inicio),
    portoes: ev.abertura_portoes ? dataHora(ev.abertura_portoes).split(" ")[1] : null,
    prazo: ev.prazo_solicitacao ? dataLonga(ev.prazo_solicitacao) : null,
    prazo_validacao: ev.prazo_validacao ? dataLonga(ev.prazo_validacao) : null,
    // sem facial no evento, esses trechos somem do e-mail
    requisitos_facial: ev.exige_facial === false ? "" : "2. Tenham cadastro ativo no Super App do Galo, inclusive os acompanhantes.\n3. Concluam o cadastro facial no site https://ingressos.galonaveia.com.br/",
    facial_frase: ev.exige_facial === false ? "" : ", com cadastro facial no Super App do Galo",
    evento: ev.titulo,
    como_receber: textoComoReceber(ev),
    requisito_email: ev.ingressos_digitais ? " e o e-mail (é por ele que o ingresso chega)" : "",
    orientacoes: ev.orientacoes_convidado?.trim() ? ev.orientacoes_convidado.trim().split(/\n+/).map((l) => (/^[•\-*]/.test(l) ? l.replace(/^[-*]\s*/, "• ") : `• ${l}`)).join("\n") : "",
  };
}

const primeiroNome = (n: string | null | undefined) => (n ?? "").trim().split(/\s+/)[0] || null;

// ---------------------------------------------------------------- avisos aos convidados
interface IngressoContato {
  id: string;
  evento_id: string;
  setor: Setor;
  status: string;
  nome: string | null;
  email: string | null;
  cpf: string | null;
  token: string;
}

async function carregarContatos(ids: string[]) {
  if (!ids.length) return { ingressos: [] as IngressoContato[], eventos: new Map<string, EventoVars>() };
  const sb = await supabaseServico();
  const { data } = await sb.from("v_ingressos").select("id, evento_id, setor, status, nome, email, cpf, token").in("id", ids);
  const ingressos = (data ?? []) as IngressoContato[];
  const evIds = [...new Set(ingressos.map((i) => i.evento_id))];
  const { data: evs } = evIds.length
    ? await sb.from("eventos").select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores").in("id", evIds)
    : { data: [] };
  return { ingressos, eventos: new Map(((evs ?? []) as EventoVars[]).map((e) => [e.id, e])) };
}

/**
 * Aprovados com e-mail recebem o passo a passo da facial e passam para "pendente facial".
 * Quem já tem a facial conhecida nem chega aqui (vai direto para pronto para envio).
 * Quem não tem e-mail continua no fluxo do WhatsApp.
 */
export async function avisarAprovados(ids: string[], autor?: string | null): Promise<ResultadoEnvio> {
  const { ingressos, eventos } = await carregarContatos(ids);
  const alvo = ingressos.filter((i) => i.status === "aprovado" && i.email);
  const r = await enviarModelo(alvo.map((i) => ({
    tipo: "galo_id", para: { nome: i.nome, email: i.email! }, evento_id: i.evento_id, ingresso_id: i.id,
    vars: { ...varsEvento(eventos.get(i.evento_id)!), nome: primeiroNome(i.nome), setor: rotuloSetor(i.setor, eventos.get(i.evento_id)?.nomes_setores), link: linkTorcedor(i.token) },
    botao: { rotulo: "JÁ TENHO A FACIAL CADASTRADA", url: linkTorcedor(i.token) },
  })), { autor });
  if (alvo.length) await (await supabaseServico()).rpc("registrar_orientacao", { p_ids: alvo.map((i) => i.id) });
  return r;
}

/** Ingresso marcado como enviado no sistema do Atlético. */
export async function avisarEnviados(ids: string[], autor?: string | null): Promise<ResultadoEnvio> {
  const { ingressos, eventos } = await carregarContatos(ids);
  const alvo = ingressos.filter((i) => i.status === "enviado" && i.email);
  return enviarModelo(alvo.map((i) => ({
    tipo: "ingresso_enviado", para: { nome: i.nome, email: i.email! }, evento_id: i.evento_id, ingresso_id: i.id,
    vars: {
      ...varsEvento(eventos.get(i.evento_id)!),
      nome: primeiroNome(i.nome),
      setor: rotuloSetor(i.setor, eventos.get(i.evento_id)?.nomes_setores),
      cpf: i.cpf ? formatarCpf(i.cpf) : "",
      link: linkTorcedor(i.token)
    },
    botao: { rotulo: "Recebi meu ingresso", url: linkTorcedor(i.token) },
  })), { autor });
}

// ---------------------------------------------------------------- áreas
export interface AreaConvocacao {
  area_id: string;
  area_nome: string;
  cotas: { setor: Setor; cota: number; ocupados: number; solicitados: number }[];
  /** recebeu: já recebeu a convocação deste evento (responsável cadastrado depois pode não ter recebido) */
  responsaveis: { nome: string; email: string; recebeu?: boolean }[];
  ultima_convocacao: string | null;
  ultimo_lembrete: string | null;
}

/** Áreas com cota no evento (arquibancada/pista), seus responsáveis e quando foram avisadas. */
export async function areasParaConvocar(evento: string): Promise<AreaConvocacao[]> {
  const sb = await supabaseServico();
  const [{ data: cotas }, { data: resp }, { data: envs }, { data: ocup }] = await Promise.all([
    sb.from("cotas").select("setor, area_id, quantidade, sob_demanda, areas(nome, ordem, slug)").eq("evento_id", evento).neq("setor", "camarote").gt("quantidade", 0),
    sb.from("area_responsaveis").select("area_id, perfis(nome, email, ativo)"),
    sb.from("envios").select("tipo, area_id, criado_em, para_email, status").eq("evento_id", evento).in("tipo", ["convocacao_area", "lembrete_area"]),
    sb.from("ingressos").select("area_id, setor, status").eq("evento_id", evento).neq("setor", "camarote"),
  ]);
  const mapa = new Map<string, AreaConvocacao & { ordem: number }>();
  for (const c of (cotas ?? []) as unknown as { setor: Setor; area_id: string; quantidade: number; sob_demanda: boolean; areas: { nome: string; ordem: number; slug: string } }[]) {
    if (c.sob_demanda) continue;
    const a = mapa.get(c.area_id) ?? { area_id: c.area_id, area_nome: c.areas.nome, ordem: c.areas.ordem, cotas: [], responsaveis: [], ultima_convocacao: null, ultimo_lembrete: null };
    const doSetor = ((ocup ?? []) as { area_id: string; setor: string; status: string }[]).filter((i) => i.area_id === c.area_id && i.setor === c.setor);
    a.cotas.push({
      setor: c.setor, cota: c.quantidade,
      ocupados: doSetor.filter((i) => !["convite_expirado", "lista_espera", "recusado", "cancelado"].includes(i.status)).length,
      solicitados: doSetor.filter((i) => i.status === "solicitado").length,
    });
    mapa.set(c.area_id, a);
  }
  const convocados = new Set(((envs ?? []) as { tipo: string; area_id: string; para_email: string; status: string }[])
    .filter((e) => e.tipo === "convocacao_area" && e.status !== "falhou").map((e) => `${e.area_id}|${e.para_email.toLowerCase()}`));
  for (const r of (resp ?? []) as unknown as { area_id: string; perfis: { nome: string; email: string; ativo: boolean } | null }[]) {
    const a = mapa.get(r.area_id);
    if (a && r.perfis?.ativo) a.responsaveis.push({ nome: r.perfis.nome, email: r.perfis.email, recebeu: convocados.has(`${r.area_id}|${r.perfis.email.toLowerCase()}`) });
  }
  // área Marketing: quem tem o perfil Marketing MRV responde por ela (mesmo sem estar vinculado na área)
  const mkt = [...mapa.values()].find((a) => (cotas ?? []).some((c) => (c as unknown as { area_id: string; areas: { slug: string } }).area_id === a.area_id
    && (c as unknown as { areas: { slug: string } }).areas.slug === "marketing"));
  if (mkt) {
    const { data: perfisMkt } = await sb.from("perfis").select("nome, email").eq("papel", "marketing").eq("ativo", true);
    for (const p of (perfisMkt ?? []) as { nome: string; email: string }[]) {
      if (!mkt.responsaveis.some((r) => r.email.toLowerCase() === p.email.toLowerCase())) {
        mkt.responsaveis.push({ nome: p.nome, email: p.email, recebeu: convocados.has(`${mkt.area_id}|${p.email.toLowerCase()}`) });
      }
    }
  }
  for (const e of (envs ?? []) as { tipo: string; area_id: string; criado_em: string }[]) {
    const a = mapa.get(e.area_id);
    if (!a) continue;
    if (e.tipo === "convocacao_area" && (!a.ultima_convocacao || e.criado_em > a.ultima_convocacao)) a.ultima_convocacao = e.criado_em;
    if (e.tipo === "lembrete_area" && (!a.ultimo_lembrete || e.criado_em > a.ultimo_lembrete)) a.ultimo_lembrete = e.criado_em;
  }
  return [...mapa.values()].sort((x, y) => x.ordem - y.ordem);
}

export function itensArea(tipo: "convocacao_area" | "lembrete_area", ev: EventoVars, a: AreaConvocacao): ItemEnvio[] {
  const setorPrincipal = a.cotas[0]?.setor ?? "arquibancada";
  const link = `${siteUrl()}/eventos/${ev.id}/areas/${a.area_id}?setor=${setorPrincipal}`;
  const cota = a.cotas.reduce((n, c) => n + c.cota, 0);
  const saldo = a.cotas.reduce((n, c) => n + Math.max(0, c.cota - c.ocupados), 0);
  const pendentes = a.cotas.reduce((n, c) => n + c.solicitados, 0);
  return a.responsaveis.map((r) => ({
    tipo, para: r, evento_id: ev.id, area_id: a.area_id,
    vars: {
      ...varsEvento(ev), area: a.area_nome, responsavel: primeiroNome(r.nome), cota, saldo, pendentes,
      setor: a.cotas.map((c) => rotuloSetor(c.setor, ev.nomes_setores)).join(" e "), link,
    },
    botao: { rotulo: "Abrir a lista da área", url: link },
  }));
}

// ---------------------------------------------------------------- lembretes automáticos
/** Lembrete às áreas perto do prazo (uma vez por área) e da facial no D-2 e D-1. */
export async function executarLembretes(): Promise<{ areas: ResultadoEnvio; facial: ResultadoEnvio; operacao: ResultadoEnvio }> {
  const sb = await supabaseServico();
  const agora = Date.now();
  const rotinas = await carregarRotinas();
  const rArea = rotinaDe(rotinas, "lembrete_area");
  const rFacial = rotinaDe(rotinas, "lembrete_facial");
  const rOperacao = rotinaDe(rotinas, "operacao_lista");
  const horas = rArea.horas ?? 24;
  const { data: evs } = await sb.from("eventos").select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores, status").in("status", ["aberto", "fechado"]);
  const eventos = (evs ?? []) as (EventoVars & { status: string })[];

  const itensAreas: ItemEnvio[] = [];
  for (const ev of eventos.filter((e) => rArea.ativo && e.status === "aberto" && e.prazo_solicitacao)) {
    const prazo = new Date(ev.prazo_solicitacao!).getTime();
    if (prazo < agora || prazo - agora > horas * 3600e3) continue;
    for (const a of await areasParaConvocar(ev.id)) {
      const saldo = a.cotas.reduce((n, c) => n + Math.max(0, c.cota - c.ocupados), 0);
      const pendentes = a.cotas.reduce((n, c) => n + c.solicitados, 0);
      if (a.ultimo_lembrete || (saldo === 0 && pendentes === 0)) continue;
      itensAreas.push(...itensArea("lembrete_area", ev, a));
    }
  }

  const itensFacial: ItemEnvio[] = [];
  const proximos = eventos.filter((e) => { const d = new Date(e.inicio).getTime() - agora; return rFacial.ativo && e.exige_facial !== false && d > 0 && d <= (rFacial.horas ?? 60) * 3600e3; });
  if (proximos.length) {
    const { data: ings } = await sb.from("v_ingressos").select("id, evento_id, setor, status, nome, email, token")
      .in("evento_id", proximos.map((e) => e.id)).in("status", ["aprovado", "facial_pendente"]);
    const comEmail = ((ings ?? []) as IngressoContato[]).filter((i) => i.email);
    const { data: recentes } = comEmail.length
      ? await sb.from("envios").select("ingresso_id").eq("tipo", "lembrete_facial").gt("criado_em", new Date(agora - 20 * 3600e3).toISOString()).in("ingresso_id", comEmail.map((i) => i.id))
      : { data: [] };
    const jaAvisados = new Set(((recentes ?? []) as { ingresso_id: string }[]).map((r) => r.ingresso_id));
    for (const i of comEmail.filter((x) => !jaAvisados.has(x.id))) {
      const ev = proximos.find((e) => e.id === i.evento_id)!;
      itensFacial.push({
        tipo: "lembrete_facial", para: { nome: i.nome, email: i.email! }, evento_id: i.evento_id, ingresso_id: i.id,
        vars: { ...varsEvento(ev), nome: primeiroNome(i.nome), setor: rotuloSetor(i.setor, ev.nomes_setores), link: linkTorcedor(i.token) },
        botao: { rotulo: "JÁ TENHO A FACIAL CADASTRADA", url: linkTorcedor(i.token) },
      });
    }
  }
  // operação do camarote: lista dos confirmados, uma vez, depois que as solicitações fecham
  const operacao: ResultadoEnvio = { enviados: 0, simulados: 0, falhas: 0, erros: [] };
  for (const ev of eventos.filter((e) => rOperacao.ativo && new Date(e.inicio).getTime() > agora && (e.status === "fechado" || (e.prazo_solicitacao && new Date(e.prazo_solicitacao).getTime() < agora)))) {
    const { data: ja } = await sb.from("envios").select("id").eq("evento_id", ev.id).eq("tipo", "operacao_lista").limit(1);
    if (ja?.length) continue;
    const r = await avisarOperacaoLista(ev.id);
    operacao.enviados += r.enviados; operacao.simulados += r.simulados; operacao.falhas += r.falhas; operacao.erros.push(...r.erros);
  }
  return { areas: await enviarModelo(itensAreas), facial: await enviarModelo(itensFacial), operacao };
}

/** Depois de qualquer aprovação no evento: avisa por e-mail quem foi aprovado e ainda não recebeu o passo a passo. */
export async function avisarAprovadosDoEvento(evento: string, autor?: string | null): Promise<ResultadoEnvio> {
  const sb = await supabaseServico();
  const { data } = await sb.from("v_ingressos").select("id, email, chegada_em").eq("evento_id", evento).eq("status", "aprovado");
  const ids = ((data ?? []) as { id: string; email: string | null; chegada_em: string | null }[])
    .filter((i) => i.email && !i.chegada_em).map((i) => i.id);
  return avisarAprovados(ids, autor);
}

/** Sinalizado "Pendente facial": manda o passo a passo para quem tem e-mail. */
export async function avisarPendenteFacial(ids: string[], autor?: string | null): Promise<ResultadoEnvio> {
  const { ingressos, eventos } = await carregarContatos(ids);
  const alvo = ingressos.filter((i) => i.status === "facial_pendente" && i.email);
  return enviarModelo(alvo.map((i) => ({
    tipo: "lembrete_facial", para: { nome: i.nome, email: i.email! }, evento_id: i.evento_id, ingresso_id: i.id,
    vars: { ...varsEvento(eventos.get(i.evento_id)!), nome: primeiroNome(i.nome), setor: rotuloSetor(i.setor, eventos.get(i.evento_id)?.nomes_setores), link: linkTorcedor(i.token) },
    botao: { rotulo: "JÁ TENHO A FACIAL CADASTRADA", url: linkTorcedor(i.token) },
  })), { autor });
}

// ---------------------------------------------------------------- camarote: e-mails em ondas
export type GrupoCamarote = "vp" | "diretoria" | "gestor";
export const GRUPOS_CAMAROTE: { id: GrupoCamarote; rotulo: string; quando: string }[] = [
  { id: "vp", rotulo: "VPs / Diretoria executiva", quando: "Recebem primeiro (prioridade)." },
  { id: "diretoria", rotulo: "Diretoria", quando: "Só quando os VPs não tiverem demanda suficiente." },
  { id: "gestor", rotulo: "Gestores", quando: "Só quando a Diretoria não for usar." },
];

/** Para onde os pedidos de camarote vão (o botão do e-mail abre uma mensagem para cá). */
async function contatoCamarote() {
  const { data } = await (await supabaseServico()).from("config").select("valor").eq("chave", "contato_camarote").maybeSingle();
  const c = (data?.valor ?? {}) as { email?: string; whatsapp?: string };
  const email = c.email?.trim() || null;
  const whats = (c.whatsapp ?? "").replace(/\D/g, "") || null;
  return { email, whats, texto: [email, whats && `WhatsApp ${whats.replace(/^(\d{2})(\d{4,5})(\d{4})$/, "($1) $2-$3")}`].filter(Boolean).join(" · ") || "fale com o Marketing MRV" };
}

export async function itensCamarote(grupo: GrupoCamarote, ev: EventoVars, para?: { nome: string; email: string }[]): Promise<ItemEnvio[]> {
  const sb = await supabaseServico();
  const contato = await contatoCamarote();
  const destinatarios = para ?? ((await sb.from("camarote_contatos").select("nome, email").eq("grupo", grupo).eq("ativo", true).order("nome")).data ?? []) as { nome: string; email: string }[];
  const assunto = encodeURIComponent(`Camarote MRV · ${ev.titulo}`);
  const botao = contato.email
    ? { rotulo: "Pedir lugares no camarote", url: `mailto:${contato.email}?subject=${assunto}` }
    : contato.whats ? { rotulo: "Pedir lugares no camarote", url: `https://wa.me/55${contato.whats}?text=${assunto}` } : undefined;
  return destinatarios.map((d) => ({
    tipo: `camarote_${grupo}`, para: d, evento_id: ev.id,
    vars: { ...varsEvento(ev), nome: primeiroNome(d.nome), contato: contato.texto },
    botao,
  }));
}

/** Último envio de cada onda do camarote no evento. */
export async function enviosCamarote(evento: string) {
  const sb = await supabaseServico();
  const [{ data: envs }, { data: contatos }] = await Promise.all([
    sb.from("envios").select("tipo, criado_em").eq("evento_id", evento).in("tipo", ["camarote_vp", "camarote_diretoria", "camarote_gestor", "operacao_lista"]),
    sb.from("camarote_contatos").select("grupo").eq("ativo", true),
  ]);
  const ultimo = (tipo: string) => ((envs ?? []) as { tipo: string; criado_em: string }[]).filter((e) => e.tipo === tipo).map((e) => e.criado_em).sort().at(-1) ?? null;
  return {
    grupos: GRUPOS_CAMAROTE.map((g) => ({ ...g, contatos: (contatos ?? []).filter((c) => c.grupo === g.id).length, enviado_em: ultimo(`camarote_${g.id}`) })),
    operacao_em: ultimo("operacao_lista"),
  };
}

// ---------------------------------------------------------------- operação do camarote
const STATUS_CONFIRMADO = ["aprovado", "facial_pendente", "facial_ok", "enviado", "confirmado", "presente"];

export async function perfisPorPapel(papeis: string[]) {
  const { data } = await (await supabaseServico()).from("perfis").select("nome, email, papel").in("papel", papeis).eq("ativo", true);
  return (data ?? []) as { nome: string; email: string; papel: string }[];
}

/** Lista do camarote para a operação (depois do fechamento das solicitações). */
export async function avisarOperacaoLista(evento: string, autor?: string | null): Promise<ResultadoEnvio> {
  const sb = await supabaseServico();
  const { data: cam } = await sb.from("evento_setores").select("setor").eq("evento_id", evento).eq("setor", "camarote").maybeSingle();
  if (!cam) return { enviados: 0, simulados: 0, falhas: 0, erros: [] }; // evento sem camarote
  const { data: ev } = await sb.from("eventos").select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores").eq("id", evento).single();
  const { data: ings } = await sb.from("v_ingressos").select("nome, convidado_de_nome, area_nome").eq("evento_id", evento).eq("setor", "camarote").in("status", STATUS_CONFIRMADO);
  const lista = ((ings ?? []) as { nome: string | null; convidado_de_nome: string | null; area_nome: string }[])
    .map((i) => `• ${i.nome ?? "(sem nome)"}${i.convidado_de_nome ? ` — convidado de ${i.convidado_de_nome}` : ""}`)
    .sort((a, b) => a.localeCompare(b, "pt-BR"));
  const link = `${siteUrl()}/operacao?evento=${evento}`;
  const itens: ItemEnvio[] = (await perfisPorPapel(["operacao"])).map((p) => ({
    tipo: "operacao_lista", para: { nome: p.nome, email: p.email }, evento_id: evento,
    vars: { ...varsEvento(ev as EventoVars), nome: primeiroNome(p.nome), total: lista.length, lista: lista.join("\n") || "(ninguém confirmado ainda)" },
    botao: { rotulo: "Abrir a lista atualizada", url: link },
  }));
  return enviarModelo(itens, { autor });
}

/** Relatório do jogo para a operação e os Admins (quando é finalizado). */
export async function avisarRelatorioOperacao(evento: string, autor?: string | null): Promise<ResultadoEnvio> {
  const sb = await supabaseServico();
  const [{ data: ev }, { data: rel }, { data: resp }, { data: itens }, { data: beb }, { data: presenca }] = await Promise.all([
    sb.from("eventos").select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores").eq("id", evento).single(),
    sb.from("op_relatorios").select("*").eq("evento_id", evento).maybeSingle(),
    sb.from("op_respostas").select("item_id, status, observacao").eq("evento_id", evento).eq("status", "problema"),
    sb.from("op_itens").select("id, secao, texto"),
    sb.from("op_bebidas_jogo").select("bebida_id, contagem_inicial, contagem_final").eq("evento_id", evento),
    sb.from("ingressos").select("chegada_em").eq("evento_id", evento).eq("setor", "camarote").in("status", STATUS_CONFIRMADO),
  ]);
  const { data: bebidas } = await sb.from("op_bebidas").select("id, nome, unidade");
  const nomeItem = new Map(((itens ?? []) as { id: string; secao: string; texto: string }[]).map((i) => [i.id, `${i.secao}: ${i.texto}`]));
  const nomeBeb = new Map(((bebidas ?? []) as { id: string; nome: string; unidade: string }[]).map((b) => [b.id, b]));
  const r = (rel ?? {}) as Record<string, string | number | null>;
  const pres = (presenca ?? []) as { chegada_em: string | null }[];
  const vars: Vars = {
    ...varsEvento(ev as EventoVars),
    presenca: `${pres.filter((p) => p.chegada_em).length} de ${pres.length} convidados chegaram`,
    horarios: `${String(r.abertura_camarote ?? "—").slice(0, 5)} / ${String(r.encerramento_camarote ?? "—").slice(0, 5)}`,
    avaliacao: r.avaliacao ? `${r.avaliacao} de 5` : "—",
    resumo: r.resumo as string, ocorrencias: (r.ocorrencias as string) || "Nenhuma.", manutencao: (r.manutencao as string) || "Nenhuma.",
    problemas: ((resp ?? []) as { item_id: string; observacao: string | null }[]).map((x) => `• ${nomeItem.get(x.item_id) ?? "Item"} — ${x.observacao ?? ""}`).join("\n") || "Nenhum.",
    bebidas: ((beb ?? []) as { bebida_id: string; contagem_inicial: number | null; contagem_final: number | null }[])
      .filter((b) => b.contagem_inicial !== null && b.contagem_final !== null)
      .map((b) => { const x = nomeBeb.get(b.bebida_id); return `• ${x?.nome ?? "Bebida"}: ${b.contagem_inicial! - b.contagem_final!} ${x?.unidade ?? ""} (sobraram ${b.contagem_final})`; })
      .join("\n") || "Sem contagem.",
  };
  const link = `${siteUrl()}/operacao-camarote/${evento}/imprimir`;
  const itensEnvio: ItemEnvio[] = (await perfisPorPapel(["operacao", "admin"])).map((p) => ({
    tipo: "operacao_relatorio", para: { nome: p.nome, email: p.email }, evento_id: evento, vars,
    botao: { rotulo: "Ver relatório completo (com fotos)", url: link },
  }));
  return enviarModelo(itensEnvio, { autor });
}

// ---------------------------------------------------------------- ingressos digitais (shows)
/**
 * Convidados prontos para envio que já têm ingresso digital atribuído e ainda não receberam.
 * Manda o e-mail com o botão "Baixar meu ingresso" e devolve quem recebeu (para marcar como enviado)
 * e quem ficou de fora por não ter e-mail.
 */
export async function enviarIngressosDigitais(evento: string, autor?: string | null) {
  const sb = await supabaseServico();
  const [{ data: ev }, { data: digs }] = await Promise.all([
    sb.from("eventos").select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores").eq("id", evento).single(),
    sb.from("ingressos_digitais").select("ingresso_id, enviado_em").eq("evento_id", evento),
  ]);
  const pendentes = ((digs ?? []) as { ingresso_id: string | null; enviado_em: string | null }[])
    .filter((d) => d.ingresso_id && !d.enviado_em).map((d) => d.ingresso_id!);
  const res = { enviados: [] as string[], semEmail: [] as string[], falhas: [] as string[], simulado: !envioReal() };
  if (!pendentes.length) return res;
  const { data: ings } = await sb.from("v_ingressos").select("id, nome, email, setor, token, status").in("id", pendentes);
  for (const i of (ings ?? []) as { id: string; nome: string | null; email: string | null; setor: Setor; token: string; status: string }[]) {
    if (i.status !== "facial_ok") continue; // só quem está pronto para envio
    if (!i.email) { res.semEmail.push(i.nome ?? i.id); continue; }
    const r = await enviarModelo([itemIngressoDigital(ev as EventoVars, { ...i, email: i.email })], { autor });
    if (r.enviados || r.simulados) res.enviados.push(i.id);
    else res.falhas.push(`${i.nome}: ${r.erros.join("; ")}`);
  }
  return res;
}

function itemIngressoDigital(ev: EventoVars, i: { id: string; nome: string | null; email: string; setor: Setor; token: string }): ItemEnvio {
  const resgate = !!ev.resgate_unico;
  return {
    tipo: resgate ? "ingresso_resgate" : "ingresso_digital", para: { nome: i.nome, email: i.email }, evento_id: ev.id, ingresso_id: i.id,
    vars: { ...varsEvento(ev), nome: primeiroNome(i.nome), setor: rotuloSetor(i.setor, ev.nomes_setores), link: linkTorcedor(i.token) },
    // resgate único: o link da Eventim nunca vai no e-mail; o botão leva ao passo a passo
    botao: resgate
      ? { rotulo: "Ver passo a passo e resgatar", url: linkTorcedor(i.token) }
      : { rotulo: "Baixar meu ingresso", url: `${siteUrl()}/i/${i.token}/ingresso` },
  };
}

/**
 * Reenvia o e-mail do ingresso (ex.: depois de corrigir o e-mail do convidado). Manda o mesmo ingresso e o
 * mesmo link de antes para o e-mail atual; não mexe na distribuição, no "Enviado" nem no resgate.
 */
export async function reenviarIngressoDigital(ingresso: string, autor?: string | null): Promise<ResultadoEnvio> {
  const sb = await supabaseServico();
  const { data: dig } = await sb.from("ingressos_digitais").select("evento_id, enviado_em").eq("ingresso_id", ingresso).maybeSingle();
  if (!dig?.enviado_em) throw new Error("Este ingresso ainda não foi enviado. Use “Enviar ingressos”.");
  const [{ data: ev }, { data: i }] = await Promise.all([
    sb.from("eventos").select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores").eq("id", dig.evento_id).single(),
    sb.from("v_ingressos").select("id, nome, email, setor, token, status").eq("id", ingresso).maybeSingle(),
  ]);
  if (!i || i.status === "cancelado") throw new Error("Convidado não encontrado ou cancelado.");
  if (!i.email) throw new Error("Este convidado está sem e-mail. Cadastre o e-mail antes de reenviar.");
  return enviarModelo([itemIngressoDigital(ev as EventoVars, i as { id: string; nome: string | null; email: string; setor: Setor; token: string })], { autor });
}

/** Quem recebeu o link de resgate único e ainda não resgatou (e tem e-mail). */
export async function pendentesDeResgate(evento: string) {
  const sb = await supabaseServico();
  const { data: digs } = await sb.from("ingressos_digitais").select("ingresso_id, enviado_em, resgate_aberto_em").eq("evento_id", evento);
  const ids = ((digs ?? []) as { ingresso_id: string | null; enviado_em: string | null; resgate_aberto_em: string | null }[])
    .filter((d) => d.ingresso_id && d.enviado_em && !d.resgate_aberto_em).map((d) => d.ingresso_id!);
  if (!ids.length) return [];
  const { data: ings } = await sb.from("v_ingressos").select("id, nome, email, setor, token, status").in("id", ids);
  return ((ings ?? []) as { id: string; nome: string | null; email: string | null; setor: Setor; token: string; status: string }[])
    .filter((i) => i.status !== "cancelado");
}

/** Lembrete de resgate (botão manual): mesmo link de antes, só para quem ainda não resgatou. */
export async function lembrarResgate(evento: string, autor?: string | null) {
  const sb = await supabaseServico();
  const { data: ev } = await sb.from("eventos").select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores").eq("id", evento).single();
  if (!(ev as EventoVars | null)?.resgate_unico) throw new Error("Este evento não usa link de resgate de uso único.");
  const pendentes = await pendentesDeResgate(evento);
  const semEmail = pendentes.filter((i) => !i.email).map((i) => i.nome ?? i.id);
  const r = await enviarModelo(pendentes.filter((i) => i.email).map((i) => ({
    ...itemIngressoDigital(ev as EventoVars, { ...i, email: i.email! }),
    tipo: "lembrete_resgate",
  })), { autor });
  return { ...r, semEmail };
}

// ---------------------------------------------------------------- anexo da convocação (PDF)
/** PDF que pode ir anexado na convocação das áreas (ex.: o passo a passo para os gestores). Um só para todos os eventos. */
export interface AnexoConvocacao { nome: string; caminho: string; tamanho: number; atualizado_em: string }

export async function anexoConvocacao(): Promise<AnexoConvocacao | null> {
  const { data } = await (await supabaseServico()).from("config").select("valor").eq("chave", "anexo_convocacao").maybeSingle();
  const v = data?.valor as AnexoConvocacao | null | undefined;
  return v?.caminho ? v : null;
}

/** O PDF pronto para anexar (base64), ou null se não houver. */
export async function arquivoAnexoConvocacao(): Promise<{ nome: string; base64: string } | null> {
  const a = await anexoConvocacao();
  if (!a) return null;
  const { lerFoto } = await import("@/lib/fotos");
  const dados = await lerFoto(a.caminho);
  return dados ? { nome: a.nome, base64: Buffer.from(dados).toString("base64") } : null;
}

// ---------------------------------------------------------------- resumo ao Marketing (36h e 24h antes)
/**
 * Atualização do jogo para o time de Marketing: 36h antes e a final 24h antes. Os números são os
 * mesmos do Painel do jogo (src/lib/contagem.ts). Cada etapa sai uma vez por evento.
 */
export async function executarResumoMarketing(agora = Date.now()): Promise<ResultadoEnvio & { eventos: number }> {
  const { etapaResumoMarketing } = await import("@/lib/resumo-marketing");
  const sb = await supabaseServico();
  const total: ResultadoEnvio & { eventos: number } = { enviados: 0, simulados: 0, falhas: 0, erros: [], eventos: 0 };
  const { data: evs } = await sb.from("eventos")
    .select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores, status, visivel")
    .in("status", ["aberto", "fechado"])
    .gt("inicio", new Date(agora).toISOString())
    .lte("inicio", new Date(agora + 30 * 24 * 3600e3).toISOString());
  const eventos = ((evs ?? []) as (EventoVars & { status: string; visivel?: boolean })[]).filter((e) => e.visivel !== false);
  const rotinas = await carregarRotinas();
  const r1 = rotinaDe(rotinas, "resumo_marketing");
  const r2 = rotinaDe(rotinas, "resumo_marketing_final");
  const cfg = { horas: r1.horas, ativo: r1.ativo, horasFinal: r2.horas, ativoFinal: r2.ativo };
  if (!eventos.length) return total;
  const para = await perfisPorPapel(["marketing"]);
  if (!para.length) return total;
  for (const ev of eventos) {
    const { data: ja } = await sb.from("envios").select("tipo").eq("evento_id", ev.id).in("tipo", ["resumo_marketing", "resumo_marketing_final"]).neq("status", "falhou");
    const etapa = etapaResumoMarketing(ev.inicio, agora, new Set(((ja ?? []) as { tipo: string }[]).map((x) => x.tipo)), cfg);
    if (!etapa) continue;
    const r = await enviarResumoMarketing(ev, etapa, para);
    total.eventos++;
    total.enviados += r.enviados; total.simulados += r.simulados; total.falhas += r.falhas; total.erros.push(...r.erros);
  }
  return total;
}

/** Lembrete aos Admins 48h antes de cada jogo/evento, com os mesmos números do resumo ao Marketing. */
export async function executarLembreteAdmins(agora = Date.now()): Promise<ResultadoEnvio & { eventos: number }> {
  const { deveLembrarAdmins } = await import("@/lib/resumo-marketing");
  const sb = await supabaseServico();
  const total: ResultadoEnvio & { eventos: number } = { enviados: 0, simulados: 0, falhas: 0, erros: [], eventos: 0 };
  const rotina = rotinaDe(await carregarRotinas(), "lembrete_admin");
  if (!rotina.ativo) return total;
  const horas = rotina.horas ?? 48;
  const { data: evs } = await sb.from("eventos")
    .select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores, status")
    .in("status", ["aberto", "fechado"])
    .gt("inicio", new Date(agora).toISOString())
    .lte("inicio", new Date(agora + horas * 3600e3).toISOString());
  const eventos = (evs ?? []) as EventoVars[];
  if (!eventos.length) return total;
  const para = await perfisPorPapel(["admin"]);
  if (!para.length) return total;
  for (const ev of eventos) {
    const { data: ja } = await sb.from("envios").select("id").eq("evento_id", ev.id).eq("tipo", "lembrete_admin").neq("status", "falhou").limit(1);
    if (!deveLembrarAdmins(ev.inicio, agora, !!ja?.length, horas)) continue;
    const r = await enviarResumoMarketing(ev, "lembrete_admin", para, `${siteUrl()}/eventos/${ev.id}`);
    total.eventos++;
    total.enviados += r.enviados; total.simulados += r.simulados; total.falhas += r.falhas; total.erros.push(...r.erros);
  }
  return total;
}

// ---------------------------------------------------------------- lembretes da equipe (credencial, catering…)
export interface LembreteEquipe {
  id: string; titulo: string; texto: string; horas_antes: number; para: string[];
  tipo_evento: "todos" | "jogo" | "show"; so_com_camarote: boolean; ativo: boolean; ordem: number;
}

/** Caixa que recebe os lembretes da equipe quando o lembrete não diz para quem. */
export const caixaIngressos = () => process.env.EMAIL_OPERACIONAL || process.env.EMAIL_RESPONDER_PARA || "ingresso.mrv@weareact3.com";

/**
 * Lembretes livres da equipe (Configurações › Rotinas de e-mail): cada um sai uma vez por evento,
 * a partir de X horas antes do início. Tipo no registro de envios: "lembrete_equipe:<id>".
 */
export async function executarLembretesEquipe(agora = Date.now()): Promise<ResultadoEnvio & { lembretes: number }> {
  const { deveMandarLembrete } = await import("@/lib/rotinas");
  const sb = await supabaseServico();
  const total: ResultadoEnvio & { lembretes: number } = { enviados: 0, simulados: 0, falhas: 0, erros: [], lembretes: 0 };
  const { data: lems, error } = await sb.from("lembretes_equipe").select("*").eq("ativo", true).order("ordem");
  if (error || !lems?.length) return total;
  const lembretes = lems as LembreteEquipe[];
  const maxHoras = Math.max(...lembretes.map((l) => l.horas_antes));
  const { data: evs } = await sb.from("eventos")
    .select("id, titulo, inicio, abertura_portoes, prazo_solicitacao, prazo_validacao, exige_facial, tipo, ingressos_digitais, resgate_unico, orientacoes_convidado, nomes_setores, status")
    .in("status", ["aberto", "fechado"])
    .gt("inicio", new Date(agora).toISOString())
    .lte("inicio", new Date(agora + maxHoras * 3600e3).toISOString());
  const eventos = (evs ?? []) as EventoVars[];
  if (!eventos.length) return total;
  const { data: cams } = await sb.from("evento_setores").select("evento_id").eq("setor", "camarote").in("evento_id", eventos.map((e) => e.id));
  const comCamarote = new Set(((cams ?? []) as { evento_id: string }[]).map((c) => c.evento_id));
  const { data: envs } = await sb.from("envios").select("evento_id, tipo").in("tipo", lembretes.map((l) => `lembrete_equipe:${l.id}`)).neq("status", "falhou")
    .in("evento_id", eventos.map((e) => e.id));
  const ja = new Set(((envs ?? []) as { evento_id: string; tipo: string }[]).map((e) => `${e.evento_id}|${e.tipo}`));
  for (const ev of eventos) {
    for (const l of lembretes) {
      const tipo = `lembrete_equipe:${l.id}`;
      if (l.tipo_evento !== "todos" && l.tipo_evento !== ev.tipo) continue;
      if (l.so_com_camarote && !comCamarote.has(ev.id)) continue;
      if (!deveMandarLembrete(ev.inicio, agora, l.horas_antes, ja.has(`${ev.id}|${tipo}`))) continue;
      const r = await enviarLembreteEquipe(l, ev);
      total.lembretes++;
      total.enviados += r.enviados; total.simulados += r.simulados; total.falhas += r.falhas; total.erros.push(...r.erros);
    }
  }
  return total;
}

/** {{catering}}: sugestão de pedido de bebidas (pedido no último jogo antes de `inicio` − o que sobrou). */
export async function cateringAntesDe(inicio: string): Promise<string> {
  const { calcularCatering, textoCatering } = await import("@/lib/catering");
  const sb = await supabaseServico();
  const [{ data: bebs }, { data: anteriores }] = await Promise.all([
    sb.from("op_bebidas").select("id, nome, unidade").eq("ativo", true).order("ordem"),
    sb.from("eventos").select("id, titulo, inicio").lt("inicio", inicio).order("inicio", { ascending: false }).limit(30),
  ]);
  const evs = (anteriores ?? []) as { id: string; titulo: string; inicio: string }[];
  const { data: conts } = evs.length
    ? await sb.from("op_bebidas_jogo").select("evento_id, bebida_id, contratado, contagem_final").in("evento_id", evs.map((e) => e.id))
    : { data: [] };
  const porId = new Map(evs.map((e) => [e.id, e]));
  const contagens = ((conts ?? []) as { evento_id: string; bebida_id: string; contratado: number | null; contagem_final: number | null }[])
    .map((c) => ({ ...c, inicio: porId.get(c.evento_id)!.inicio, titulo: porId.get(c.evento_id)!.titulo }));
  return textoCatering(calcularCatering((bebs ?? []) as { id: string; nome: string; unidade: string }[], contagens));
}

/** Manda um lembrete da equipe para um evento (também usado pelo botão "Enviar teste"). */
export async function enviarLembreteEquipe(l: Pick<LembreteEquipe, "id" | "titulo" | "texto" | "para">, ev: EventoVars, opcoes: { autor?: string | null; teste?: boolean } = {}): Promise<ResultadoEnvio> {
  const destinos = (l.para.length ? l.para : [caixaIngressos()]).map((email) => ({ nome: "Equipe de ingressos", email }));
  const vars: Vars = { ...varsEvento(ev), nome: "equipe" };
  if (l.texto.includes("{{catering}}")) vars.catering = await cateringAntesDe(ev.inicio);
  const assunto = `${opcoes.teste ? "[TESTE] " : ""}${l.titulo} · {{jogo}} ({{quando}})`;
  return enviarModelo(destinos.map((p) => ({
    tipo: opcoes.teste ? "teste" : `lembrete_equipe:${l.id}`, para: p, evento_id: opcoes.teste ? null : ev.id, vars,
    botao: { rotulo: "Abrir o evento", url: `${siteUrl()}/eventos/${ev.id}` },
  })), { autor: opcoes.autor, modelo: { assunto, corpo: l.texto } });
}

/** Resumo com os números do jogo (Marketing 36h/24h e lembrete dos Admins 48h). */
async function enviarResumoMarketing(ev: EventoVars, tipo: "resumo_marketing" | "resumo_marketing_final" | "lembrete_admin", para: { nome: string; email: string }[], link = `${siteUrl()}/eventos/${ev.id}/painel`): Promise<ResultadoEnvio> {
  const { contarSetor } = await import("@/lib/contagem");
  const { textoSetores, textoSemPedido } = await import("@/lib/resumo-marketing");
  const sb = await supabaseServico();
  const [{ data: setores }, { data: ings }, { data: cotas }] = await Promise.all([
    sb.from("evento_setores").select("setor, capacidade").eq("evento_id", ev.id).order("setor"),
    sb.from("ingressos").select("setor, area_id, status, reservado_para").eq("evento_id", ev.id),
    sb.from("cotas").select("setor, area_id, quantidade, sob_demanda, areas(nome, ordem)").eq("evento_id", ev.id).gt("quantidade", 0),
  ]);
  const lista = (ings ?? []) as { setor: Setor; area_id: string; status: StatusIngresso; reservado_para: string | null }[];
  const consome = (s: StatusIngresso) => !["convite_expirado", "lista_espera", "recusado", "cancelado"].includes(s);
  const facial = ev.exige_facial !== false;
  const blocos = ((setores ?? []) as { setor: Setor; capacidade: number }[]).map((st) => {
    const doSetor = lista.filter((i) => i.setor === st.setor);
    const porQuem = new Map<string, number>();
    for (const i of doSetor) if (i.status === "reservado") {
      const q = i.reservado_para?.trim() || "Sem nome";
      porQuem.set(q, (porQuem.get(q) ?? 0) + 1);
    }
    return {
      rotulo: rotuloSetor(st.setor, ev.nomes_setores),
      c: contarSetor(doSetor.map((i) => i.status), st.capacidade, doSetor.filter((i) => consome(i.status)).length, facial),
      reservas: [...porQuem].sort((a, b) => b[1] - a[1]).map(([q, n]) => `${n} · ${q}`),
    };
  });
  const areas = ((cotas ?? []) as unknown as { setor: Setor; area_id: string; quantidade: number; sob_demanda: boolean; areas: { nome: string; ordem: number } }[])
    .filter((c) => !c.sob_demanda && c.setor !== "camarote")
    .sort((a, b) => a.areas.ordem - b.areas.ordem)
    .map((c) => ({
      area: c.areas.nome, setor: rotuloSetor(c.setor, ev.nomes_setores), cota: c.quantidade,
      ocupados: lista.filter((i) => i.setor === c.setor && i.area_id === c.area_id && consome(i.status)).length,
    }));
  const vars: Vars = {
    ...varsEvento(ev),
    numeros: textoSetores(blocos, facial),
    sem_pedido: textoSemPedido(areas),
    pendente_facial: blocos.reduce((n, b) => n + b.c.facial, 0),
  };
  return enviarModelo(para.map((p) => ({
    tipo, para: { nome: p.nome, email: p.email }, evento_id: ev.id,
    vars: { ...vars, nome: primeiroNome(p.nome) },
    botao: { rotulo: tipo === "lembrete_admin" ? "Abrir o evento" : "Abrir o painel do jogo", url: link },
  })));
}
