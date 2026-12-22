-- Lembrete aos Admins 48h antes de cada jogo/evento (rotina /api/cron/lembrete-admins, a cada 30 min;
-- uma vez por evento, registro em envios). Mesmos números do Painel do jogo e do resumo ao Marketing.
-- O texto (incluindo os recados fixos da equipe) é editável em Configurações › E-mails.
insert into modelos_email (chave, nome, descricao, assunto, corpo) values
('lembrete_admin', 'Admins · lembrete 48h antes do evento',
 'Enviado aos Admins 48h antes de cada jogo/evento, com os números de cada setor. Escreva no texto os recados que a equipe quer lembrar em todo jogo.',
 'Faltam 48h · {{jogo}} ({{quando}})',
 'Olá, {{nome}}!

Faltam 48 horas para {{jogo}}, {{quando}}. Portões: {{portoes}}.

Como estão os ingressos agora (os mesmos números do Painel do jogo):

{{numeros}}

Áreas que ainda não pediram:
{{sem_pedido}}

Convidados com a facial pendente: {{pendente_facial}}.

Lembretes da equipe:
• Conferir os ingressos prontos para envio.
• (edite este texto em Configurações › E-mails para incluir o que quiser lembrar)')
on conflict (chave) do nothing;
