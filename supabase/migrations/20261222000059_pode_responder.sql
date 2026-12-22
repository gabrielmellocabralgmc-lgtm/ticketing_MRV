-- Os e-mails podem ser respondidos: a resposta cai na caixa de ingressos (reply-to = EMAIL_RESPONDER_PARA).
-- Tira o "Não responda" que ainda sobrou (camarote e resumo ao Marketing). Só troca o texto original:
-- se alguém já editou o modelo em Configurações › E-mails, a edição fica como está.
update modelos_email set corpo = replace(corpo, 'Este é um e-mail automático. Não responda.' || chr(10) || chr(10), '');
update modelos_email set corpo = replace(corpo, 'Este é um e-mail automático. Não responda.', '');
update modelos_email set corpo = replace(corpo,
  'Este é um e-mail automático. Para pedir, use o botão abaixo (não responda a este endereço).',
  'Para pedir, use o botão abaixo. Ficou com dúvida? É só responder este e-mail.');
