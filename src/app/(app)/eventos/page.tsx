import clsx from "clsx";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Escudo } from "@/components/jogo";
import { BotaoLink, Selo, Titulo, Vazio } from "@/components/ui";
import { CHAVE_ESCUDO_ATLETICO, chaveEscudoAdversario, imagensDisponiveis } from "@/lib/imagens";
import { anoEscolhido, anosDisponiveis, limitesAno } from "@/lib/anos";
import { dataLonga, dataHora } from "@/lib/formato";
import { exigirSessao } from "@/lib/sessao";
import { supabaseServidor } from "@/lib/supabase/server";
import { rotuloSetor, rotuloSetorCurto, ROTULO_STATUS_EVENTO, type Evento, type Setor } from "@/lib/tipos";
import { AcoesEvento } from "./acoes-evento";

export const metadata: Metadata = { title: "Eventos" };

export default async function Eventos({ searchParams }: { searchParams: Promise<{ ano?: string }> }) {
  const s = await exigirSessao();
  if (s.papel === "operacao") redirect("/operacao");
  const supabase = await supabaseServidor();
  // Próximos: todos. Anteriores: só os do ano escolhido (padrão: o ano corrente; os outros ficam no histórico)
  const corte = new Date(Date.now() - 6 * 3600e3).toISOString();
  const ano = anoEscolhido((await searchParams).ano);
  const { desde, ate } = limitesAno(ano);
  const [{ data: futuros }, { data: doAno }, { data: inicios }] = await Promise.all([
    supabase.from("eventos").select("*").gte("inicio", corte).order("inicio", { ascending: false }),
    supabase.from("eventos").select("*").lt("inicio", corte < ate ? corte : ate).gte("inicio", desde).order("inicio", { ascending: false }),
    supabase.from("eventos").select("inicio, status").lt("inicio", corte),
  ]);
  const visivel = (e: Pick<Evento, "status">) => s.staff || e.status !== "rascunho";
  const anos = anosDisponiveis(((inicios ?? []) as Pick<Evento, "inicio" | "status">[]).filter(visivel).map((e) => e.inicio));
  const eventos = [...((futuros ?? []) as Evento[]), ...((doAno ?? []) as Evento[])].filter(visivel);
  // Admin e Marketing: total de cada setor + tabelinha por área; responsável, só a cota das próprias áreas
  type Linha = { setor: Setor; rotulo: string; ocupados: number; capacidade: number; em_espera: number };
  type LinhaArea = { setor: Setor; area_nome: string; cota: number; ocupados: number; em_espera: number };
  const porArea: Record<string, LinhaArea[]> = {};
  const resumos = await Promise.all(
    eventos.map(async (e): Promise<readonly [string, Linha[]]> => {
      if (s.verTudo) {
        const [{ data: r }, { data: a }] = await Promise.all([
          supabase.rpc("resumo_setores", { p_evento: e.id }),
          supabase.rpc("resumo_evento", { p_evento: e.id }),
        ]);
        porArea[e.id] = ((a ?? []) as (Omit<LinhaArea, "cota"> & { cota: number | null })[])
          .filter((x): x is LinhaArea => x.cota !== null && x.cota > 0);
        return [e.id, ((r ?? []) as Omit<Linha, "rotulo">[]).map((x) => ({ ...x, rotulo: rotuloSetor(x.setor, e.nomes_setores) }))] as const;
      }
      const { data: r } = await supabase.rpc("resumo_evento", { p_evento: e.id });
      return [e.id, ((r ?? []) as { setor: Setor; area_nome: string; cota: number | null; ocupados: number; em_espera: number }[])
        .filter((x) => x.cota !== null)
        .map((x) => ({ setor: x.setor, rotulo: `${x.area_nome} · ${rotuloSetorCurto(x.setor, e.nomes_setores)} (sua cota)`, ocupados: x.ocupados, capacidade: x.cota!, em_espera: x.em_espera }))] as const;
    }),
  );
  const porEvento = Object.fromEntries(resumos);
  const proximos = eventos.filter((e) => e.inicio >= corte).reverse();
  const passados = eventos.filter((e) => e.inicio < corte);

  const img = await imagensDisponiveis();
  const admin = s.papel === "admin";
  // Admin e Marketing abrem o evento direto no Painel; responsáveis vão para a lista da área
  const abrir = (id: string) => (s.verTudo ? `/eventos/${id}/painel` : `/eventos/${id}`);
  const statusTom = (e: Evento) => (e.status === "aberto" ? "verde" : e.status === "rascunho" ? "amarelo" : "cinza") as "verde" | "amarelo" | "cinza";

  // Próximos: card com faixa preta e escudos; anteriores: linha compacta
  const Cards = ({ itens }: { itens: Evento[] }) =>
    itens.length === 0 ? (
      <Vazio>Nenhum evento programado.</Vazio>
    ) : (
      <div className="grid gap-5 md:grid-cols-2">
        {itens.map((e) => (
          <div key={e.id} className="flex flex-col overflow-hidden rounded-2xl border border-borda bg-white transition hover:border-mrv-600">
          <Link href={abrir(e.id)} className="group flex flex-1 flex-col focus-visible:outline-2 focus-visible:outline-mrv-600">
            <div className={clsx("flex items-center gap-4 p-5", e.tipo === "show" ? "bg-[linear-gradient(45deg,#006B3F,#079D56)]" : "bg-preto")}>
              {e.tipo === "jogo" && <Escudo url={img[CHAVE_ESCUDO_ATLETICO]} nome="do Atlético" />}
              <div className={clsx("min-w-0 flex-1 text-[22px] leading-tight font-extrabold text-white", e.tipo !== "show" && "font-display uppercase")}>{e.titulo}</div>
              {e.tipo === "jogo" && <Escudo url={img[chaveEscudoAdversario(e.id)]} nome={e.adversario ? `do ${e.adversario}` : "do adversário"} />}
            </div>
            <div className="flex flex-1 flex-col gap-3.5 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-cinza first-letter:uppercase">{dataLonga(e.inicio)}{e.competicao && ` · ${e.competicao}`}</span>
                <span className="flex gap-1.5">
                  
                  <Selo tom={statusTom(e)}>{ROTULO_STATUS_EVENTO[e.status]}</Selo>
                </span>
              </div>
              <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2.5">
                {(porEvento[e.id] ?? []).map((r) => (
                  <div key={r.rotulo} className="rounded-xl bg-fundo px-3 py-2.5">
                    <div className="text-xs text-cinza">{r.rotulo}</div>
                    <div className="tabular font-display text-xl font-bold">{r.ocupados}<span className="text-sm text-[#8a8f8c]">/{r.capacidade}</span></div>
                    {s.verTudo && <div className="text-xs font-semibold text-mrv-700">{Math.max(0, r.capacidade - r.ocupados)} disponíveis</div>}
                    {r.em_espera > 0 && <div className="text-xs font-semibold text-laranja-700">{r.em_espera} em espera</div>}
                  </div>
                ))}
              </div>
              {s.verTudo && (porArea[e.id] ?? []).length > 0 && <TabelaAreas linhas={porArea[e.id]} aberto={e.status === "aberto"} multiSetor={new Set(porArea[e.id].map((x) => x.setor)).size > 1} nomes={e.nomes_setores} />}
              {e.prazo_solicitacao && e.status === "aberto" && <p className="text-xs text-cinza">Solicitações até {dataHora(e.prazo_solicitacao)}</p>}
            </div>
          </Link>
          {admin && <AcoesEvento id={e.id} titulo={e.titulo} />}
          </div>
        ))}
      </div>
    );

  const Linhas = ({ itens }: { itens: Evento[] }) => (
    <div className="grid gap-3 md:grid-cols-2">
      {itens.map((e) => (
        <div key={e.id} className="overflow-hidden rounded-2xl border border-borda bg-white hover:border-mrv-600">
        <Link href={abrir(e.id)} className="flex items-center gap-4 px-5 py-4">
          {e.tipo === "jogo" && <Escudo url={img[chaveEscudoAdversario(e.id)]} nome={e.adversario ? `do ${e.adversario}` : "do adversário"} tamanho="p" escuro={false} />}
          <div className="min-w-0">
            <div className={clsx("text-[17px] font-bold", e.tipo !== "show" && "font-display uppercase")}>{e.titulo}</div>
            <div className="text-[13px] text-cinza first-letter:uppercase">{dataLonga(e.inicio)}{e.competicao && ` · ${e.competicao}`}</div>
          </div>
          <span className="ml-auto"><Selo tom={statusTom(e)}>{ROTULO_STATUS_EVENTO[e.status]}</Selo></span>
        </Link>
        {admin && <AcoesEvento id={e.id} titulo={e.titulo} />}
        </div>
      ))}
    </div>
  );

  return (
    <>
      <Titulo
        sub={s.verTudo ? "Jogos e shows na Arena MRV" : `Você responde por: ${s.areas.map((a) => a.nome).join(", ") || "nenhuma área"}`}
        acoes={s.papel === "admin" && <BotaoLink href="/eventos/novo" variante="primario">Novo evento</BotaoLink>}
      >
        Eventos
      </Titulo>
      <h2 className="mb-3 font-display text-[13px] font-bold tracking-[0.08em] text-cinza">PRÓXIMOS</h2>
      <Cards itens={proximos} />
      {(passados.length > 0 || anos.length > 1) && (
        <>
          <div className="mt-10 mb-3 flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-[13px] font-bold tracking-[0.08em] text-cinza">ANTERIORES · {ano}</h2>
            {anos.length > 1 && (
              <nav className="flex flex-wrap gap-1" aria-label="Ano">
                {anos.map((a) => (
                  <Link key={a} href={`/eventos?ano=${a}`} aria-current={a === ano ? "page" : undefined}
                    className={clsx("rounded-full px-3 py-1 text-sm font-semibold", a === ano ? "bg-mrv-700 text-white" : "bg-white text-mrv-700 ring-1 ring-borda")}>{a}</Link>
                ))}
              </nav>
            )}
          </div>
          {passados.length > 0 ? <Linhas itens={passados} /> : <Vazio>Nenhum evento realizado em {ano} ainda.</Vazio>}
        </>
      )}
    </>
  );
}

/** Uso da cota de cada área (Admin e Marketing), com destaque para quem ainda não pediu nada. */
function TabelaAreas({ linhas, aberto, multiSetor, nomes }: {
  linhas: { setor: Setor; area_nome: string; cota: number; ocupados: number; em_espera: number }[];
  aberto: boolean; multiSetor: boolean; nomes?: Record<string, string>;
}) {
  return (
    <table className="w-full text-[13px] [&_td]:py-1 [&_th]:pb-1 [&_th]:text-[11px] [&_th]:font-semibold [&_th]:tracking-wide [&_th]:text-cinza [&_th]:uppercase [&_tbody_tr]:border-t [&_tbody_tr]:border-[#edeeed]">
      <thead><tr><th className="text-left">Área</th><th className="text-right">Usados</th><th className="pl-3 text-right">Espera</th></tr></thead>
      <tbody>
        {linhas.map((l) => (
          <tr key={`${l.setor}-${l.area_nome}`}>
            <td className="pr-2">
              {l.area_nome}
              {multiSetor && <span className="text-cinza"> · {rotuloSetorCurto(l.setor, nomes)}</span>}
              {aberto && l.ocupados === 0 && <span className="ml-1.5 rounded bg-laranja-100 px-1.5 py-0.5 text-[11px] font-semibold text-laranja-700">ainda não pediu</span>}
            </td>
            <td className={clsx("tabular text-right font-semibold whitespace-nowrap", l.ocupados >= l.cota ? "text-mrv-700" : "text-tinta")}>
              {l.ocupados}<span className="font-normal text-[#8a8f8c]">/{l.cota}</span>
            </td>
            <td className={clsx("tabular pl-3 text-right", l.em_espera > 0 ? "font-semibold text-laranja-700" : "text-[#b0b3b1]")}>{l.em_espera || "–"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
