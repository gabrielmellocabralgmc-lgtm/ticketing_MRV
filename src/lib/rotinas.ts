// Configuração das rotinas de e-mail (tabela rotinas_email): liga/desliga, antecedência e CC.
// Só tipos e regras puras aqui; a leitura do banco fica em src/lib/mensagens/envio.ts.

export interface Rotina {
  chave: string;
  nome: string;
  quando: string;
  automatico: boolean;
  ativo: boolean;
  horas: number | null;
  leva_cc: boolean;
  ordem: number;
}

/** Valores de antes da tela de rotinas (se a tabela ainda não existir ou faltar uma linha). */
export const PADRAO_ROTINAS: Record<string, Pick<Rotina, "ativo" | "horas" | "leva_cc">> = {
  convocacao_area: { ativo: true, horas: null, leva_cc: true },
  lembrete_area: { ativo: true, horas: 24, leva_cc: false },
  camarote_vp: { ativo: true, horas: null, leva_cc: true },
  camarote_diretoria: { ativo: true, horas: null, leva_cc: true },
  camarote_gestor: { ativo: true, horas: null, leva_cc: true },
  operacao_lista: { ativo: true, horas: null, leva_cc: false },
  lembrete_admin: { ativo: true, horas: 48, leva_cc: false },
  resumo_marketing: { ativo: true, horas: 36, leva_cc: false },
  resumo_marketing_final: { ativo: true, horas: 24, leva_cc: false },
  lembrete_facial: { ativo: true, horas: 60, leva_cc: false },
};

/** A versão "_show" de um modelo usa a configuração do modelo base. */
export const chaveRotina = (tipo: string) => tipo.replace(/_show$/, "");

/** Configuração efetiva de uma rotina (o que está no banco, senão o padrão). */
export function rotinaDe(rotinas: Map<string, Rotina>, tipo: string) {
  const k = chaveRotina(tipo);
  const r = rotinas.get(k);
  const p = PADRAO_ROTINAS[k] ?? { ativo: true, horas: null, leva_cc: false };
  return { ativo: r?.ativo ?? p.ativo, horas: r?.horas ?? p.horas, leva_cc: r?.leva_cc ?? p.leva_cc };
}

const RE_EMAIL = /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i;

/** Lista de e-mails digitada (vírgula, ponto e vírgula, espaço ou linha): válidos e sem repetir. */
export function separarEmails(texto: string): { validos: string[]; invalidos: string[] } {
  const partes = texto.split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean);
  const validos = [...new Set(partes.filter((x) => RE_EMAIL.test(x)))];
  const invalidos = partes.filter((x) => !RE_EMAIL.test(x));
  return { validos, invalidos };
}

/** CC de um e-mail: os do evento, menos o próprio destinatário. */
export function ccPara(cc: string[], destinatario: string): string[] {
  const d = destinatario.toLowerCase();
  return cc.filter((x) => x.toLowerCase() !== d);
}

/** Lembrete da equipe: sai uma vez, a partir de X horas antes do início (nunca depois do início). */
export function deveMandarLembrete(inicio: string, agora: number, horasAntes: number, jaEnviado: boolean): boolean {
  const falta = new Date(inicio).getTime() - agora;
  return !jaEnviado && falta > 0 && falta <= horasAntes * 3600e3;
}
