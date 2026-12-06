# 6. Tickets e suporte

<div class="summary-box"><p>O suporte do Kex acontece em <strong>tickets</strong>: canais privados criados na hora, só com o cliente e a equipe. Cada ticket tem número, assunto, quem está atendendo e, ao fechar, o histórico completo salvo em arquivo.</p></div>

## 6.1 Preparação (equipe)

1. Defina a categoria onde os tickets nascem: `/config tickets categoria:Tickets` (ou use `/config instalar`, que cria a categoria **🎫 Tickets** privada).
2. Defina o cargo de suporte: `/config cargos suporte:@Suporte`. Ele é marcado em cada ticket novo.
3. Opcional: ajuste o fechamento automático com `/config tickets inatividade_horas:48` (0 = nunca fechar sozinho).

O bot precisa de **Gerenciar canais** na categoria. Com os tickets configurados, o botão **🎫 Suporte** aparece no painel da loja.

## 6.2 Como o cliente abre um ticket

Três caminhos, todos dentro do servidor:

| Caminho | Diferença |
|---|---|
| Botão **🎫 Suporte** no painel da loja | Ticket geral |
| Comando `/suporte` | Ticket geral |
| **Preciso de ajuda** dentro de um pedido | O ticket já nasce **ligado ao pedido**, e o pedido aparece no canal |

O formulário pede o **assunto** e uma descrição:

| Assunto | Para quê |
|---|---|
| 💳 Pagamento / comprovante | Dúvidas sobre o PIX ou envio de comprovante |
| 📦 Problema com a entrega | Não recebi, chave inválida, link com erro... |
| ❓ Dúvida sobre um produto | Antes de comprar |
| 💬 Outro assunto | Qualquer outra coisa |

**Só na loja oficial do Kernyx** aparece primeiro o assunto **🚀 Ativação do plano** ("Acompanhar a ativação do bot que você comprou"). Ele já vem marcado quando o ticket é aberto pelo **Preciso de ajuda** de um plano em ativação. Aberto pelo botão **Suporte** ou pelo `/suporte`, o ticket é ligado sozinho ao plano em ativação mais recente do cliente, e aparece na tela da ativação (capítulo 7). As lojas dos clientes do Kernyx não têm esse assunto.

Também só na loja oficial, o assunto **🚨 Denunciar uma loja** ("Golpe, produto proibido ou loja que não entrega") recebe quem foi enganado numa loja de cliente. O ticket já mostra ao comprador o que mandar (nome e link da loja, código do pedido, prints) e o que fazer com o dinheiro: como o PIX vai direto para o vendedor, pedir a devolução pelo banco (MED) e registrar um boletim de ocorrência. A equipe confere a loja pela ficha (capítulo 10, seção 10.12).

Cada pessoa pode ter **um ticket aberto por vez**. Se já houver um, o bot mostra o link do canal existente.

## 6.3 O canal do ticket

- Nome: `ticket-0007-nome-do-cliente` (número sequencial e nome sem acentos).
- Fica na categoria de tickets, visível só para o cliente, a equipe (admin e suporte) e o bot.
- A primeira mensagem mostra o número, o assunto, a descrição, o pedido ligado (se houver) e marca o cargo de suporte.
- Botões: **✋ Assumir** (mostra a todos quem está atendendo) e **🔒 Fechar**.

## 6.4 Fechamento e histórico

- **Quem fecha:** o próprio cliente ou alguém da equipe. O bot pede confirmação.
- Ao fechar, o bot monta o **histórico** (até 500 mensagens) em `.txt`, envia ao **canal de logs** (para a equipe) e ao **cliente por mensagem privada**, registra no histórico de eventos e apaga o canal **10 segundos** depois.
- Se o bot reiniciar antes de apagar o canal, uma tarefa a cada 5 minutos termina o serviço. Clicar em **Fechar** num ticket já fechado também apaga o canal que sobrou.

> ⚠️ **Atenção:** o texto das mensagens só entra no histórico se a **Message Content Intent** estiver ligada no Developer Portal (aba Bot).

## 6.5 Tickets parados

A cada 15 minutos o bot confere os tickets abertos. Ticket sem mensagens pelo tempo configurado (padrão **48 horas**) recebe um aviso no canal. Se ninguém responder em **12 horas**, ele fecha sozinho (motivo "sem resposta"). Qualquer mensagem nova cancela o aviso.

## 6.6 Gestão pela equipe

- `/painel` → **Tickets** lista os tickets abertos: número, canal, cliente, assunto, quem está atendendo (ou "⚠️ sem atendente") e há quanto tempo está aberto, com atalhos para os canais.
- O ticket ligado a um pedido permite resolver tudo ali: a equipe abre o pedido com `/pedido` e usa os botões de pós-venda (recuperar, reembolsar, reenviar).
- Na loja oficial, a tela de cada **ativação de plano** mostra os tickets ligados ao pedido e os tickets abertos do cliente (capítulo 7).

## 6.7 Notificações

| Quando | Quem é avisado |
|---|---|
| Ticket aberto | Cargo de suporte, marcado no canal do ticket |
| Ticket parado | Mensagem de aviso no próprio canal |
| Ticket fechado | Canal de logs (com o histórico) e o cliente (por mensagem privada, com o histórico) |

## 6.8 Exemplos

**Cliente que pagou e o pedido expirou**

1. O cliente abre o pedido em **Meus pedidos** e clica em **Preciso de ajuda**, assunto "Pagamento / comprovante".
2. Envia o comprovante no canal do ticket.
3. A equipe confere o PIX no banco, abre o pedido (`/pedido codigo:PED-...`) e clica em **♻️ Recuperar (cliente pagou)**. O cliente recebe a entrega.
4. A equipe fecha o ticket; o histórico vai para os logs.

**Equipe assumindo a fila**

1. `/painel` → **Tickets** mostra dois tickets "sem atendente".
2. A atendente abre o canal e clica em **✋ Assumir**.
3. Resolve e clica em **🔒 Fechar**.

## 6.9 Suporte do Kernyx aos clientes

Os donos de loja pedem ajuda ao Kernyx do mesmo jeito: ticket no servidor do Kernyx (que usa o próprio Kex). O `/ajuda` da loja de cada cliente tem o botão **Falar com o Kernyx**, que leva ao servidor do Kernyx.

Os **compradores** das lojas dos clientes veem um link discreto **Denuncie ao Kernyx**: no rodapé do `/ajuda`, no pedido quando o problema persiste ("Já paguei" ou pago sem entrega há mais de 24 horas, ou pagamento recusado), e nas mensagens de pagamento recusado ou não conferido. O link só aparece nos bots dos clientes (não na loja do Kernyx nem numa instalação própria). As regras de atendimento estão nas diretrizes (capítulo 11).
