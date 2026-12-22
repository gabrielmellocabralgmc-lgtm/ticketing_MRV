"use client";
// Rotinas de e-mail: liga/desliga, antecedência e CC de cada e-mail; e os lembretes livres da equipe.
import Link from "next/link";
import { useState, useTransition } from "react";
import clsx from "clsx";
import { AreaTexto, Aviso, Botao, Entrada, Selecao } from "@/components/ui";
import type { LembreteEquipe } from "@/lib/mensagens/envio";
import type { Rotina } from "@/lib/rotinas";
import { removerLembrete, salvarLembrete, salvarRotina, testarLembrete, type LembreteForm } from "./actions";

type Msg = { ok: boolean; texto: string } | null;
const emDias = (h: number | null) => (h && h >= 24 ? ` (${Number.isInteger(h / 24) ? h / 24 : (h / 24).toFixed(1).replace(".", ",")} dia${h > 24 ? "s" : ""})` : "");

export function EditorRotinas({ rotinas, lembretes, caixa }: { rotinas: Rotina[]; lembretes: LembreteEquipe[]; caixa: string }) {
  const [novo, setNovo] = useState(false);
  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-borda bg-white p-5">
        <h2 className="text-lg font-bold">E-mails automáticos</h2>
        <p className="mb-3 text-sm text-cinza">Saem sozinhos (o sistema confere a cada 30 minutos). Desligue o que não quiser mandar e ajuste a antecedência.</p>
        <div className="divide-y divide-borda">
          {rotinas.filter((r) => r.automatico).map((r) => <LinhaRotina key={r.chave} r={r} />)}
        </div>
      </section>

      <section className="rounded-2xl border border-borda bg-white p-5">
        <h2 className="text-lg font-bold">E-mails disparados pela equipe</h2>
        <p className="mb-3 text-sm text-cinza">Saem quando alguém clica para mandar. Marque os que devem levar em cópia (CC) as pessoas do campo “E-mails em cópia” de cada evento.</p>
        <div className="divide-y divide-borda">
          {rotinas.filter((r) => !r.automatico).map((r) => <LinhaRotina key={r.chave} r={r} />)}
        </div>
      </section>

      <section className="rounded-2xl border border-borda bg-white p-5">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h2 className="text-lg font-bold">Lembretes da equipe</h2>
          {!novo && <button onClick={() => setNovo(true)} className="ml-auto rounded-lg bg-mrv-700 px-3 py-1.5 text-sm font-bold text-white hover:bg-mrv-600">+ Novo lembrete</button>}
        </div>
        <p className="mb-3 text-sm text-cinza">
          Lembretes para a equipe de ingressos (credencial, catering…). Cada um sai uma vez por jogo/evento, X horas antes do início.
          Sem destinatário, vai para <b>{caixa}</b>.
        </p>
        <div className="space-y-3">
          {novo && <FormLembrete aoFechar={() => setNovo(false)} />}
          {lembretes.length === 0 && !novo && <p className="py-4 text-center text-sm text-cinza">Nenhum lembrete ainda.</p>}
          {lembretes.map((l) => <CartaoLembrete key={l.id} l={l} />)}
        </div>
      </section>
    </div>
  );
}

function LinhaRotina({ r }: { r: Rotina }) {
  const [d, setD] = useState({ ativo: r.ativo, horas: r.horas, leva_cc: r.leva_cc });
  const [msg, setMsg] = useState<Msg>(null);
  const [pendente, iniciar] = useTransition();
  const mudou = d.ativo !== r.ativo || d.horas !== r.horas || d.leva_cc !== r.leva_cc;
  return (
    <div className={clsx("grid grid-cols-2 items-center gap-x-4 gap-y-2 py-3 lg:grid-cols-[minmax(0,1fr)_90px_190px_170px_80px_auto]", !d.ativo && "opacity-60")}>
      <div className="col-span-2 lg:col-span-1">
        <div className="font-semibold">{r.nome}</div>
        <div className="text-xs text-cinza">{r.quando}</div>
      </div>
      {r.automatico ? (
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={d.ativo} onChange={(e) => setD({ ...d, ativo: e.target.checked })} className="accent-mrv-700" /> Ligado
        </label>
      ) : <span className="hidden lg:block" />}
      {r.horas !== null ? (
        <label className="flex items-center gap-1.5 text-sm whitespace-nowrap">
          <Entrada type="number" min={1} max={720} value={d.horas ?? ""} onChange={(e) => setD({ ...d, horas: e.target.value ? Number(e.target.value) : null })}
            className="w-20" aria-label={`Horas de antecedência · ${r.nome}`} />
          horas{emDias(d.horas)}
        </label>
      ) : <span className="hidden text-sm text-cinza lg:block">—</span>}
      <label className="flex items-center gap-1.5 text-sm" title="Leva em cópia os e-mails do campo “E-mails em cópia” do evento">
        <input type="checkbox" checked={d.leva_cc} onChange={(e) => setD({ ...d, leva_cc: e.target.checked })} className="accent-mrv-700" /> Leva o CC do evento
      </label>
      <Link href="/admin/emails" className="text-xs font-semibold text-mrv-700 hover:underline">Editar texto</Link>
      <Botao type="button" variante="secundario" disabled={!mudou || pendente || (r.horas !== null && !d.horas)}
        onClick={() => iniciar(async () => { const x = await salvarRotina(r.chave, d); setMsg({ ok: x.ok, texto: x.ok ? x.mensagem ?? "" : x.erro }); })}>
        {pendente ? "Salvando…" : "Salvar"}
      </Botao>
      {msg && <div className="col-span-full"><Aviso tom={msg.ok ? "ok" : "erro"}>{msg.texto}</Aviso></div>}
    </div>
  );
}

const ROTULO_TIPO = { todos: "Jogos e shows", jogo: "Só jogos", show: "Só shows" } as const;

function CartaoLembrete({ l }: { l: LembreteEquipe }) {
  const [editando, setEditando] = useState(false);
  const [msg, setMsg] = useState<Msg>(null);
  const [pendente, iniciar] = useTransition();
  if (editando) return <FormLembrete l={l} aoFechar={() => setEditando(false)} />;
  return (
    <div className={clsx("rounded-xl border border-borda p-4", !l.ativo && "opacity-60")}>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-semibold">{l.titulo}</span>
        <span className="text-sm text-cinza">{l.horas_antes} horas antes{emDias(l.horas_antes)} · {ROTULO_TIPO[l.tipo_evento]}{l.so_com_camarote ? " com camarote" : ""}{!l.ativo && " · desligado"}</span>
        <span className="ml-auto flex gap-2">
          <button onClick={() => setEditando(true)} className="text-sm font-semibold text-mrv-700 hover:underline">Editar</button>
          <button disabled={pendente} onClick={() => confirm(`Remover o lembrete “${l.titulo}”?`) && iniciar(async () => { const x = await removerLembrete(l.id); if (!x.ok) setMsg({ ok: false, texto: x.erro }); })}
            className="text-sm font-semibold text-red-700 hover:underline">Remover</button>
        </span>
      </div>
      <p className="mt-1 text-xs text-cinza">Para: {l.para.length ? l.para.join(", ") : "caixa de ingressos"}</p>
      <p className="mt-2 text-sm whitespace-pre-line">{l.texto}</p>
      {msg && <div className="mt-2"><Aviso tom={msg.ok ? "ok" : "erro"}>{msg.texto}</Aviso></div>}
    </div>
  );
}

function FormLembrete({ l, aoFechar }: { l?: LembreteEquipe; aoFechar: () => void }) {
  const [d, setD] = useState<LembreteForm>({
    id: l?.id, titulo: l?.titulo ?? "", texto: l?.texto ?? "", horas_antes: l?.horas_antes ?? 72, para: (l?.para ?? []).join(", "),
    tipo_evento: l?.tipo_evento ?? "todos", so_com_camarote: l?.so_com_camarote ?? false, ativo: l?.ativo ?? true,
  });
  const [msg, setMsg] = useState<Msg>(null);
  const [pendente, iniciar] = useTransition();
  return (
    <div className="space-y-3 rounded-xl bg-mrv-50/50 p-4 ring-1 ring-mrv-600/30">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <label className="text-sm"><span className="font-semibold">Título</span>
          <Entrada value={d.titulo} onChange={(e) => setD({ ...d, titulo: e.target.value })} placeholder="Ex.: Enviar a credencial" className="mt-1" />
        </label>
        <label className="text-sm"><span className="font-semibold">Quantas horas antes do jogo</span>
          <span className="mt-1 flex items-center gap-2">
            <Entrada type="number" min={1} max={720} value={d.horas_antes || ""} onChange={(e) => setD({ ...d, horas_antes: Number(e.target.value) })} className="w-24" />
            <span className="text-xs text-cinza">{emDias(d.horas_antes)}</span>
          </span>
        </label>
      </div>
      <label className="block text-sm"><span className="font-semibold">Texto</span>
        <AreaTexto rows={4} value={d.texto} onChange={(e) => setD({ ...d, texto: e.target.value })} className="mt-1"
          placeholder="Ex.: Lembrete: enviar a credencial do {{jogo}} ({{quando}})." />
        <span className="text-xs text-cinza">Dá para usar {"{{jogo}}"}, {"{{quando}}"}, {"{{data}}"}, {"{{portoes}}"}, {"{{prazo}}"} e {"{{catering}}"} (sugestão de pedido de bebidas: pedido no último jogo − o que sobrou, pelo check-list do camarote).</span>
      </label>
      <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto]">
        <label className="text-sm"><span className="font-semibold">Para (opcional)</span>
          <Entrada value={d.para} onChange={(e) => setD({ ...d, para: e.target.value })} placeholder="vazio = caixa de ingressos; vários separados por vírgula" className="mt-1" />
        </label>
        <label className="text-sm"><span className="font-semibold">Em quais eventos</span>
          <Selecao value={d.tipo_evento} onChange={(e) => setD({ ...d, tipo_evento: e.target.value as LembreteForm["tipo_evento"] })} className="mt-1">
            <option value="todos">Jogos e shows</option><option value="jogo">Só jogos</option><option value="show">Só shows</option>
          </Selecao>
        </label>
        <div className="flex flex-col justify-end gap-1 text-sm">
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={d.so_com_camarote} onChange={(e) => setD({ ...d, so_com_camarote: e.target.checked })} className="accent-mrv-700" /> Só se tiver camarote</label>
          <label className="flex items-center gap-1.5"><input type="checkbox" checked={d.ativo} onChange={(e) => setD({ ...d, ativo: e.target.checked })} className="accent-mrv-700" /> Ligado</label>
        </div>
      </div>
      {msg && <Aviso tom={msg.ok ? "ok" : "erro"}>{msg.texto}</Aviso>}
      <div className="flex flex-wrap gap-2">
        <Botao type="button" disabled={pendente} onClick={() => iniciar(async () => {
          const x = await salvarLembrete(d);
          if (!x.ok) return setMsg({ ok: false, texto: x.erro });
          aoFechar();
        })}>{pendente ? "Salvando…" : "Salvar"}</Botao>
        <Botao type="button" variante="secundario" disabled={pendente} onClick={() => iniciar(async () => {
          const x = await testarLembrete(d.titulo, d.texto);
          setMsg({ ok: x.ok, texto: x.ok ? x.mensagem ?? "" : x.erro });
        })}>Enviar teste para os Admins</Botao>
        <Botao type="button" variante="fantasma" onClick={aoFechar}>Cancelar</Botao>
      </div>
    </div>
  );
}
