-- Respostas por e-mail entram no painel de Dúvidas.
-- Cada e-mail enviado ganha um endereço de resposta único (r-<token>@<EMAIL_RESPOSTAS_DOMINIO>), além da
-- caixa de ingressos. O Resend recebe a resposta e chama /api/email/recebido; o token diz de qual
-- evento/área/ingresso/conversa é a resposta, e ela vira uma mensagem na conversa certa.
-- Só o servidor lê e grava (service role).

create table respostas_email (
  token text primary key check (token ~ '^[a-z0-9]{16,40}$'),
  tipo text not null,                                    -- qual e-mail gerou (chave do modelo ou "duvida")
  evento_id uuid references eventos (id) on delete cascade,
  area_id uuid references areas (id),
  ingresso_id uuid references ingressos (id) on delete cascade,
  duvida_id uuid references duvidas (id) on delete cascade,
  para_nome text,
  para_email text not null,
  criado_em timestamptz not null default now()
);
create index respostas_email_criado on respostas_email (criado_em);

-- registro de tudo que chegou (inclusive o que foi ignorado), e trava de duplicidade do webhook
create table emails_recebidos (
  id text primary key,                                   -- email_id do Resend
  token text,
  de text,
  assunto text,
  texto text,
  resultado text not null,                               -- 'duvida' | 'ignorado: …'
  duvida_id uuid references duvidas (id) on delete set null,
  criado_em timestamptz not null default now()
);

alter table respostas_email enable row level security;
alter table emails_recebidos enable row level security;
revoke all on respostas_email, emails_recebidos from public, anon, authenticated;
grant all on respostas_email, emails_recebidos to service_role;
