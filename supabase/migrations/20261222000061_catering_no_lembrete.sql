-- Lembrete do catering já traz a sugestão de pedido de bebidas ({{catering}}: pedido no último jogo
-- − o que sobrou, pelo check-list do camarote). Só troca se o texto ainda é o de exemplo da migração 060.
update lembretes_equipe set texto =
  'Lembrete: fazer o pedido de bebidas do camarote para o {{jogo}} ({{quando}}) com a Golden Goal.

Sugestão de pedido:
{{catering}}'
where titulo = 'Comprar o catering (Golden Goal)'
  and texto = 'Lembrete: fazer o pedido de bebidas do camarote para o {{jogo}} ({{quando}}) com a Golden Goal.';
