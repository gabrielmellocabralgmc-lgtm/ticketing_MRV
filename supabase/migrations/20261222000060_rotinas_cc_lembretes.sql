-- Fase 2 (2027): e-mails configuráveis no sistema.
--   1. CC por evento: quem vai em cópia nos e-mails de convite muda conforme o jogo.
--   2. rotinas_email: liga/desliga, antecedência (horas) e "leva o CC do evento" de cada e-mail.
--   3. lembretes_equipe: lembretes livres para a caixa de ingressos (credencial, catering…),
--      cada um com o seu texto e a sua antecedência.

-- ---------------------------------------------------------------- 1. CC do evento
alter table eventos add column emails_cc text[] not null default '{}';
-- a caixa de saída guarda quem foi em cópia
alter table envios add column cc text[];

-- ---------------------------------------------------------------- 2. rotinas
create table rotinas_email (
  chave text primary key,            -- chave do modelo em modelos_email
  nome text not null,
  quando text not null,              -- explicação de quando sai (texto da tela)
  automatico boolean not null,       -- false = disparado por alguém (só o CC se aplica)
  ativo boolean not null default true,
  horas int check (horas between 1 and 720), -- antecedência em horas (null = não se aplica)
  leva_cc boolean not null default false,
  ordem int not null default 0,
  atualizado_em timestamptz,
  atualizado_por uuid
);
alter table rotinas_email enable row level security;
revoke all on rotinas_email from public, anon;
grant select, update on rotinas_email to authenticated;
grant all on rotinas_email to service_role;
create policy rotinas_ler on rotinas_email for select to authenticated using (eh_staff());
create policy rotinas_editar on rotinas_email for update to authenticated using (eh_admin()) with check (eh_admin());

insert into rotinas_email (chave, nome, quando, automatico, horas, leva_cc, ordem) values
  ('convocacao_area', 'Convocação da área', 'Quando o Admin manda a convocação do evento às áreas.', false, null, true, 10),
  ('lembrete_area', 'Lembrete do prazo de solicitação', 'Horas antes do prazo de solicitação, uma vez por área que ainda tem saldo.', true,
    coalesce((select (valor #>> '{}')::int from config where chave = 'lembrete_area_horas'), 24), false, 20),
  ('camarote_vp', 'Camarote · VPs', 'Quando o Admin manda a onda dos VPs.', false, null, true, 30),
  ('camarote_diretoria', 'Camarote · Diretoria', 'Quando o Admin manda a onda da Diretoria.', false, null, true, 31),
  ('camarote_gestor', 'Camarote · Gestores', 'Quando o Admin manda a onda dos Gestores.', false, null, true, 32),
  ('operacao_lista', 'Operação · lista do camarote', 'Uma vez, quando fecham as solicitações.', true, null, false, 40),
  ('lembrete_admin', 'Admins · lembrete antes do evento', 'Horas antes do início do jogo/evento, uma vez.', true, 48, false, 50),
  ('resumo_marketing', 'Marketing · atualização', 'Horas antes do início do jogo, uma vez.', true, 36, false, 60),
  ('resumo_marketing_final', 'Marketing · atualização final', 'Horas antes do início do jogo, uma vez.', true, 24, false, 61),
  ('lembrete_facial', 'Convidado · lembrete da facial', 'A partir de X horas antes do jogo, no máximo um por dia, para quem está com a facial pendente.', true, 60, false, 70);

-- ---------------------------------------------------------------- 3. lembretes da equipe
create table lembretes_equipe (
  id uuid primary key default gen_random_uuid(),
  titulo text not null check (length(btrim(titulo)) between 1 and 120),
  texto text not null check (length(texto) <= 5000),
  horas_antes int not null check (horas_antes between 1 and 720),
  para text[] not null default '{}',  -- vazio = caixa de ingressos (EMAIL_OPERACIONAL)
  tipo_evento text not null default 'todos' check (tipo_evento in ('todos', 'jogo', 'show')),
  so_com_camarote boolean not null default false,
  ativo boolean not null default true,
  ordem int not null default 0,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz,
  atualizado_por uuid
);
alter table lembretes_equipe enable row level security;
revoke all on lembretes_equipe from public, anon;
grant select, insert, update, delete on lembretes_equipe to authenticated;
grant all on lembretes_equipe to service_role;
create policy lembretes_ler on lembretes_equipe for select to authenticated using (eh_staff());
create policy lembretes_admin on lembretes_equipe for all to authenticated using (eh_admin()) with check (eh_admin());

-- exemplos para começar (a equipe ajusta textos e antecedência na tela)
insert into lembretes_equipe (titulo, texto, horas_antes, tipo_evento, so_com_camarote, ordem) values
  ('Enviar a credencial',
   'Lembrete: enviar a credencial do {{jogo}} ({{quando}}).',
   72, 'todos', false, 10),
  ('Comprar o catering (Golden Goal)',
   'Lembrete: fazer o pedido de bebidas do camarote para o {{jogo}} ({{quando}}) com a Golden Goal.',
   120, 'jogo', true, 20);
