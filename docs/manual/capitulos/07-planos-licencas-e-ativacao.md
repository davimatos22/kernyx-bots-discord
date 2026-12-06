# 7. Planos, licenças e ativação

<div class="summary-box"><p>Os planos são vendidos na <strong>loja oficial do Kernyx</strong> como cargos com prazo de 30 dias. O cargo é a <strong>licença</strong>: a central confere a cada 5 minutos e libera ou limita os bots de cada cliente. Depois do pagamento, a equipe tem <strong>até 72 horas corridas</strong> para ativar os bots do cliente, com acompanhamento, alertas e histórico.</p></div>

## 7.1 Os planos

| Plano | Produto na loja oficial | Libera | Preço |
|---|---|---|---|
| **Kex** | "Kex · 30 dias" (cargo Cliente Kex) | O bot da loja | R$ 29,90 por mês |
| **Nyx** | "Nyx · 30 dias" (cargo Cliente Nyx) | O bot de segurança | R$ 19,90 por mês |
| **Kex + Nyx** | "Kex + Nyx · 30 dias" (cargo Cliente Kex + Nyx) | Os dois | R$ 39,90 por mês |

Diferenças: o Kex traz a loja inteira (capítulos 4 e 5); a Nyx traz a segurança (capítulo 2, seção 2.2); o combinado traz os dois bots, cada um com os próprios comandos, por R$ 9,90 a menos que separados. Todos têm **7 dias grátis** (pedidos por ticket) e nenhum tem fidelidade.

## 7.2 Como o cliente contrata

1. Compra o plano no `#loja` do servidor do Kernyx (ou pede o teste grátis por ticket).
2. Paga o PIX e clica em **Já paguei**.
3. A equipe confere no banco e confirma. Na hora: o cliente ganha o cargo do plano por 30 dias e começa o **prazo de ativação** (seção 7.4).
4. O cliente clica em **🏠 Informar meu servidor** (na mensagem de confirmação ou no pedido, em **Meus pedidos**) e cola o **ID do servidor** onde os bots vão ficar (botão direito no servidor → Copiar ID do servidor, com o Modo desenvolvedor ligado).

## 7.3 Licenças

{{diagrama licencas | De onde vem a licença e o que acontece em cada situação.}}

**De onde vem:** só de compras **confirmadas** na loja oficial (o cargo do plano) ou do teste grátis marcado pela equipe. Nada que o cliente digite muda isso.

**Como chega ao bot do cliente:** a central (o Kex do Kernyx) junta, a cada 5 minutos, os cargos dos planos (`/config licencas`) e os dias de teste de cada **dono** (a conta que comprou, registrada pela equipe com `--dono`) e grava o resultado no banco daquele cliente. O bot do cliente só lê. Os bots de clientes rodam com `LICENSE_ENFORCED=true`; o servidor do próprio Kernyx não tem controle de licença.

| Situação | Kex | Nyx |
|---|---|---|
| Em dia | Tudo funciona | Tudo funciona |
| Faltam 3 dias | O dono recebe da loja oficial o lembrete com **Renovar agora** | O mesmo lembrete |
| Venceu há até 3 dias (tolerância) | Tudo funciona; a equipe da loja é avisada | Tudo funciona; a equipe é avisada |
| Passou da tolerância | **Não aceita pedidos novos**; os já feitos continuam (pagar, entregar, suporte) | Só a **verificação** continua (ninguém fica trancado fora); anti-spam, boas-vindas, registro e proteção contra nuke param |
| Renovou | Volta em poucos minutos | Volta em poucos minutos |

- **Renovação:** comprar de novo soma 30 dias ao que falta.
- **Reembolso:** retira os dias daquele pedido (o cargo pode sair).
- **Trocar o dono:** `npm run cliente -- licenca --id loja-do-joao --dono NOVO_ID`.
- **Teste grátis:** `npm run cliente -- licenca --id loja-do-joao --teste 7` (a partir de hoje; `--teste 0` tira).

**Suspensão pelo Kernyx:** além do plano, a central grava na loja do cliente se ela foi **suspensa** por uso indevido (capítulo 10, seção 10.12). A suspensão vale mais que o plano, não tem tolerância e tem o efeito da licença vencida: a loja não aceita pedidos novos (o comprador vê "Esta loja está suspensa"), os pedidos já feitos continuam e a Nyx mantém só a verificação. A equipe da loja vê o motivo no canal de logs e no `/config ver`.

> ⚠️ **Limitação:** a licença é ligada à **conta do dono**, não ao servidor. Dois clientes com o mesmo dono ficam liberados com um plano só. A equipe só cria um segundo cliente para o mesmo dono quando houver um plano para cada servidor.

## 7.4 Ativação: o prazo de até 72 horas

> **Prazo de entrega:** os planos adquiridos na loja oficial Kernyx podem levar até **72 horas corridas**, após a confirmação do pagamento, para serem disponibilizados.

### Por que existe

O cargo do plano chega na hora, mas o produto de verdade (os bots com o nome e a foto da loja, ligados no servidor do cliente) é preparado pela equipe. O prazo diz ao cliente quanto tempo isso pode levar, e o sistema garante que a equipe não esqueça.

### A quem se aplica

Só à **central** (`TENANT_ID=kernyx`) e só a produtos cuja entrega é um **cargo de licença** (os cargos de `/config licencas`). Um cargo VIP comum da loja oficial não abre ativação, e **as lojas dos clientes nunca usam isso**.

{{diagrama ativacao-72h | Linha do tempo do prazo e as etapas da ativação.}}

### Antes da compra

O aviso do prazo aparece na tela do produto, no anúncio, na confirmação do carrinho, no pedido aguardando pagamento e na mensagem privada do PIX.

### Na confirmação do pagamento

Na **mesma transação** que confirma o pagamento (manual, Mercado Pago ou recuperação de pedido), o sistema cria a ativação:

| Campo | Valor |
|---|---|
| Início | O horário da confirmação do pagamento (o mesmo `paid_at` do pedido), não o da criação do pedido |
| Prazo final | Início + 72 horas exatas (a conta é feita em milissegundos, sem depender de fuso) |
| Etapa | Aguardando preparação |

Os horários ficam em UTC no banco e aparecem no fuso de quem vê (relógio do Discord). O servidor da hospedagem precisa estar com o relógio sincronizado.

Logo depois da entrega do cargo:

- o **cliente** recebe por mensagem privada (e no canal de compra) o prazo final e o próximo passo, com o botão **🏠 Informar meu servidor**;
- o **canal de logs** recebe **📦 Nova ativação de plano**, marcando o suporte, com o botão **Abrir ativação**.

Esse aviso de início sai **uma vez só**: reenviar a entrega não repete.

### Servidor do cliente

O botão **🏠 Informar meu servidor** abre um formulário com um campo: o ID do servidor (17 a 20 números). O bot:

- recusa o que não for um ID e o ID do próprio servidor do Kernyx (erro comum de quem copia o servidor errado);
- aceita só o **dono do pedido** e só com a ativação **em aberto** (depois de Ativado, trocar de servidor é combinado com a equipe pelo ticket);
- grava o ID na ativação, mostra ao cliente a confirmação **🏠 Servidor recebido** (com o botão **Trocar servidor**) e avisa a equipe no canal de logs com **🏠 Cliente informou o servidor** (ou **trocou**), com o botão **Abrir ativação**. Mandar o mesmo ID de novo não repete o aviso;
- registra no histórico da ativação, inclusive a troca (ID antigo → novo).

**Renovação:** quando o mesmo cliente compra outro plano, a ativação nova já vem com o servidor da ativação anterior. A mensagem dele diz qual é e mostra **Trocar servidor**; a tela da equipe mostra "da ativação anterior".

O servidor informado **não muda a etapa nem o prazo**: quem muda a etapa é sempre a equipe.

### Etapas

| Etapa | Quando usar | O cliente recebe |
|---|---|---|
| 🕓 **Aguardando preparação** | Começa assim | O aviso de início |
| 🛠️ **Em processamento** | A equipe começou a criar o bot | "Estamos preparando o seu bot" |
| 📬 **Pronto para entrega** | Convite mandado; falta o cliente adicionar | "Seu bot está pronto" |
| ✅ **Ativado** | Bot funcionando no servidor do cliente | "Plano ativado!" e, em seguida, o pedido de avaliação |
| 🚫 **Cancelada** | Automático, quando o pedido é reembolsado antes de ativar | — |

**Atrasado** não é uma etapa gravada: é calculado. Uma ativação em aberto com o prazo vencido aparece como "⏰ Atrasado · (etapa atual)".

### Regras que nunca mudam

- Só a equipe muda a etapa. **Nada é marcado como ativado sozinho**, nem quando o prazo vence.
- O prazo vencido **não cancela** o pedido, **não tira** nenhum direito e **não impede** reembolso.
- Duas pessoas clicando ao mesmo tempo não se atropelam: a mudança só vale se a ativação ainda estiver na etapa que a pessoa viu.
- Uma ativação marcada como Ativado por engano pode ser **reaberta** (volta para Em processamento), e isso fica no histórico.

### Acompanhamento pela equipe

- `/painel` mostra "🚀 N ativação(ões) de plano em aberto · ⏰ M atrasada(s)" e o botão **Ativações de planos**.
- A **fila** lista as ativações em aberto, as de prazo mais curto (e as atrasadas) primeiro, com cliente, plano, etapa, prazo e tempo restante ("faltam 13 h" ou "atrasado há 2 h"). As que ainda não têm o servidor do cliente aparecem com "🏠 sem servidor".
- A **tela da ativação** mostra cliente, plano, etapa, horário do pagamento, prazo final e tempo restante, o **servidor do cliente** (com quando foi informado), quem mexeu por último, a observação, os tickets do cliente (com atalhos) e o **histórico** de todas as mudanças, com quem fez e quando. Botões: as etapas, **Observação**, **Ver pedido** e **Fila de ativações**.
- No pedido (`/pedido`), a equipe vê o bloco da ativação e o botão **Ativação**.

### Alertas automáticos

A cada 5 minutos (só na central), o sistema confere as ativações em aberto e manda ao canal de logs, marcando o suporte:

| Momento | Alerta |
|---|---|
| Faltam 24 horas | ⏳ Ativação de plano: faltam 24 horas |
| Faltam 12 horas | ⏳ Ativação de plano: faltam 12 horas |
| Faltam 3 horas | ⚠️ Ativação de plano: faltam 3 horas |
| O prazo passou | ⏰ Ativação de plano atrasada (fica registrado no histórico) |

Cada alerta sai **uma vez** por ativação. Se o bot ficou desligado e mais de um limite passou, sai só o mais urgente.

### Acompanhamento pelo cliente

Em **Meus pedidos**, o pedido do plano mostra "💰 Pago · (etapa)" e, dentro dele, o bloco **📦 Ativação do plano** com a situação, a hora do pagamento, o prazo final, o servidor informado e o que fazer, além do botão **Informar meu servidor** (ou **Trocar servidor**) enquanto a ativação estiver em aberto. Se atrasar, o texto pede desculpas e diz que a equipe foi avisada.

## 7.5 Contratar um bot ou os dois

- **Um bot:** o plano Kex ou Nyx; a equipe cria um aplicativo no Developer Portal.
- **Os dois:** o plano Kex + Nyx (ou os dois planos separados); a equipe cria dois aplicativos e o cliente adiciona os dois bots. Eles usam o mesmo banco.
- **Acrescentar o outro depois:** comprar o outro plano; as licenças se somam.

## 7.6 Passo a passo da equipe para ativar

1. Recebeu **📦 Nova ativação de plano**: abra a ativação e mude para **Em processamento** quando começar.
2. Confira o **Servidor do cliente** na tela da ativação. Se ainda não veio, peça pelo ticket que ele clique em **Informar meu servidor** (anote na **Observação** se estiver esperando o cliente).
3. No **seu** Developer Portal, crie o aplicativo (e o da Nyx, se for o caso) com o nome e a foto da loja; desligue **Public Bot**.
4. Na hospedagem: `npm run cliente -- novo --id ... --app ... --servidor ID_DO_SERVIDOR_DO_CLIENTE --dono ID_DO_CLIENTE` com os módulos do plano (`--modulos loja` para o Kex, `--modulos seguranca` para a Nyx, `--nyx-app ...` para o Kex + Nyx). O token é pedido sem aparecer na tela. Depois, `npm run build` e `pm2 reload ecosystem.config.cjs`. O passo a passo com o montador do comando está em `docs/guia-de-ativacao/index.html`.
5. Mande os convites no ticket e mude para **Pronto para entrega**.
6. Quando o bot entrar (os comandos aparecem sozinhos e o dono recebe os primeiros passos), confira e mude para **Ativado**.

O passo a passo completo do terminal está no capítulo 9.
