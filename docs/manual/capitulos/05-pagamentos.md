# 5. Sistema de pagamentos

<div class="summary-box"><p>Cada loja escolhe em <code>/config pagamentos</code> como recebe: <strong>PIX manual</strong> (padrão: QR code gerado pelo bot, na chave da loja, e a equipe confere no banco) ou <strong>Mercado Pago</strong> (cobrança própria por pedido, confirmada sozinha pela API). O dinheiro vai sempre direto para a loja. O Mercado Pago está implementado e testado com um Mercado Pago simulado, mas <strong>ainda não foi testado com a API real</strong>.</p></div>

## 5.1 Como o valor é definido

O valor do pedido é calculado **no servidor**, na hora de criar o pedido: soma dos preços atuais (com a promoção que estiver valendo) vezes as quantidades, menos o desconto do cupom validado de novo naquele momento. O total nunca fica abaixo de R$ 0,01 (o PIX não aceita cobrança zerada). O valor fica gravado no pedido em centavos e é o mesmo que vai no QR code e na cobrança do Mercado Pago. Nada que o cliente digite muda o valor.

## 5.2 PIX manual

### Configurar a chave

Em `/config pagamentos` → **Configurar PIX**:

| Campo | Regra |
|---|---|
| Tipo | CPF, CNPJ, e-mail, celular ou chave aleatória |
| Chave | Conferida conforme o tipo: dígitos verificadores de CPF e CNPJ; celular com DDD (vira `+55...`); e-mail válido; chave aleatória no formato UUID |
| Nome | Até 25 caracteres, sem acentos (regra do PIX) |
| Cidade | Até 15 caracteres, sem acentos |

O bot mostra um **QR code de teste de R$ 1,00** para conferir, no app do banco, se aparece o nome certo (não precisa pagar). A equipe é avisada no canal de logs sempre que a chave muda, e as telas mostram a chave com parte escondida (ex.: `1234•••5678`). Se a loja não configurar, vale a chave do arquivo de configuração da instalação (`PIX_KEY`), se houver; sem nenhuma, as compras ficam pausadas e a equipe é avisada.

### Como o QR code é gerado

O bot monta o "PIX copia e cola" (BR Code) no padrão do Banco Central, sem depender de banco nem de API:

| Campo | Conteúdo |
|---|---|
| 00 | Versão do formato (`01`) |
| 26 | Conta: `br.gov.bcb.pix`, a chave e uma mensagem com o código do pedido (a mensagem sai se a chave for longa demais, pelo limite de 99 caracteres) |
| 52 · 53 | Categoria `0000` e moeda `986` (real) |
| 54 | Valor exato do pedido |
| 58 · 59 · 60 | País `BR`, nome e cidade de quem recebe |
| 62 | Identificador da transação: o código do pedido (letras e números, até 25) |
| 63 | CRC16, que o app do banco usa para conferir o código |

O mesmo texto vira a imagem do QR code. O pedido **guarda o copia e cola do momento da compra**: se a loja trocar a chave depois, quem já tem pedido continua pagando o PIX que recebeu.

### Confirmação

O PIX manual **não tem como saber sozinho** se o dinheiro entrou: quem confirma é a equipe, olhando o app do banco (capítulo 4, seção 4.7). O botão **Já paguei** só avisa a equipe e para o prazo de expiração. A confirmação só acontece se o pedido estiver "em análise", então dois cliques não confirmam duas vezes.

## 5.3 Mercado Pago (pagamento automático)

### Situação atual

> ⚠️ **Atenção:** o código está pronto e coberto por testes automáticos com um Mercado Pago **simulado**. Para funcionar de verdade faltam: o site do Kernyx no ar com HTTPS (hospedagem e domínio), o aplicativo do Kernyx criado no painel de desenvolvedores do Mercado Pago e testes com contas de teste. Até lá, o botão **Conectar Mercado Pago** aparece desativado e as lojas usam o PIX manual.

{{diagrama mercado-pago | Conexão da conta (uma vez) e cada venda com o Mercado Pago.}}

### Como a loja conecta a própria conta (sem token no Discord)

1. Em `/config pagamentos`, o administrador clica em **Conectar Mercado Pago**. O bot gera um **link assinado** que vale 15 minutos e só serve para aquela loja e aquela pessoa.
2. O link abre o site do Kernyx, que leva ao site do Mercado Pago com **OAuth** e **PKCE** (o padrão seguro de autorização). O dono entra na **própria** conta e autoriza. O Kernyx nunca vê a senha.
3. O Mercado Pago devolve um código ao site do Kernyx, que confere o `state` (uso único, guardado só como resumo SHA-256) e troca o código pelos **acessos da conta**.
4. Os acessos ficam guardados **criptografados** (AES-256-GCM, com chave derivada da `SECRET_KEY`) e nunca aparecem no Discord. A loja vê só o nome da conta e o e-mail com parte escondida.
5. A equipe da loja é avisada no canal de logs. **Testar conexão** confere a conta e cria e cancela um PIX de R$ 1,00 (ninguém é cobrado). **Usar Mercado Pago** liga o modo automático.

Os acessos duram cerca de 180 dias e são renovados sozinhos antes de vencer (uma renovação por vez, para nunca perder a conta por duas renovações simultâneas). Se a autorização for retirada no Mercado Pago, a conta fica marcada e a loja é avisada para conectar de novo. **Desconectar** desliga a conta na hora; os acessos guardados são apagados assim que ela não tiver mais pedidos aguardando pagamento (até lá, servem para conferir esses pedidos). Os pedidos antigos continuam ligados à conta que gerou a cobrança.

### Como a cobrança é criada

Ao criar o pedido no modo Mercado Pago, o Kex cria uma cobrança PIX na API **Orders** do Mercado Pago, com a conta da loja:

- `external_reference` = o identificador interno do pedido;
- valor = o total do pedido;
- e-mail do pagador = um e-mail técnico gerado a partir do código do pedido (não é o e-mail do comprador);
- validade = o prazo do pedido (mínimo de 30 minutos, máximo de 30 dias);
- **chave de idempotência** fixa por pedido (`kernyx-order-<id>`): se a criação for repetida, o Mercado Pago devolve a mesma cobrança.

A resposta é conferida (pedido, valor e se veio o código PIX). O "copia e cola" devolvido vira o QR code mostrado ao cliente. Se o Mercado Pago não responder, o pedido mostra "Gerando o PIX" e o bot tenta de novo.

### Como ocorre a confirmação

Um pedido **só vira pago quando o Kex consulta a API do Mercado Pago com a conta da própria loja** e confere:

1. que a cobrança é daquela conta;
2. que o `external_reference` é aquele pedido;
3. que o valor e a moeda batem;
4. que o status é pago (`processed` ou `accredited`).

Comprovante, clique do cliente ou aviso (webhook) sozinhos **não confirmam nada**: eles só fazem o Kex consultar a API mais cedo. Se algo não confere, nada é entregue, o caso fica registrado e a equipe recebe **🚨 Pagamento não confere**.

| Status no Mercado Pago | O que o Kex faz |
|---|---|
| `processed`, `accredited` | Confirma e entrega |
| `action_required`, `created`, `processing` | Continua aguardando |
| `canceled`, `expired`, `failed` | Encerra o pedido (estoque volta) |
| `refunded`, `charged_back` | Registra o reembolso |

A consulta acontece: quando chega um aviso do Mercado Pago; a cada **30 segundos** para os pedidos em aberto; e quando o cliente clica em **Verificar pagamento** (no máximo uma vez a cada 5 segundos). No fim do prazo, o pedido automático é conferido uma última vez (o PIX pode ter caído no último segundo); se não foi pago, a cobrança é cancelada e o pedido encerrado (o estoque volta). Se o Mercado Pago não responder, o bot espera até 1 hora e encerra mesmo assim, avisando a equipe, para não prender o estoque. Se o PIX cair depois de o pedido expirar, o pedido é **recuperado** sozinho (se ainda houver estoque; senão, a equipe é avisada para reembolsar).

### Como funcionam os avisos (webhooks)

1. O Mercado Pago chama `POST /mp/webhook` no site do Kernyx.
2. O site confere a **assinatura** (`x-signature`): um HMAC-SHA256 do identificador do recurso, do `x-request-id` e do horário, com o segredo `MP_WEBHOOK_SECRET`. Aviso sem assinatura válida é ignorado.
3. O aviso é **gravado no banco antes de responder**, com uma chave para descartar repetições.
4. O site avisa o bot certo pelo `LISTEN/NOTIFY` do PostgreSQL. Se o bot estiver desligado, o site reenvia os avisos pendentes a cada 60 segundos, e o próprio bot também confere os pedidos a cada 30 segundos.

### Erros e duplicidades

| Situação | Tratamento |
|---|---|
| Criação repetida da cobrança | Chave de idempotência: mesma cobrança |
| Aviso repetido | Descartado pela chave de repetição |
| Duas confirmações ao mesmo tempo | Atualização condicional: só a primeira muda o pedido; a outra não faz nada |
| Mercado Pago fora do ar | Erro temporário: tenta de novo nas próximas rodadas |
| Autorização vencida ou retirada | Conta marcada; compras pausadas com aviso à equipe ("Os pagamentos da loja estão em manutenção agora...") |
| Cobrança que não confere | Nada é entregue; evento registrado; alerta à equipe |
| Reembolso | Pelo botão Reembolsar, a devolução é pedida à API (pedidos automáticos) |

Cada conversa com o Mercado Pago sobre um pedido (criar, conferir, cancelar, reembolsar) fica no histórico `payment_events`, sem dados sensíveis, para reconciliação e suporte.

## 5.4 Como as credenciais são protegidas

| Credencial | Onde fica | Proteção |
|---|---|---|
| Acessos do Mercado Pago de cada loja | Banco de dados | Criptografados (AES-256-GCM) com chave derivada da `SECRET_KEY`; qualquer alteração é detectada |
| `SECRET_KEY` | Arquivo `.env` da hospedagem (e uma cópia fora dela) | Nunca no Git nem no chat; sem ela, os acessos e as cópias de backup não podem ser lidos |
| Aplicativo do Kernyx no Mercado Pago (`MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`) | `.env` da central | Copiados para os clientes só o necessário (`npm run cliente -- atualizar`) |
| Links de conexão | — | Assinados com HMAC e com prazo de 15 minutos |
| Pedidos de conexão em andamento | Banco | `state` guardado só como resumo; código PKCE criptografado; uso único |

Os registros (logs) escondem automaticamente campos como token, senha, segredo e conteúdo de entrega.

## 5.5 Trocar a forma de pagamento

- **PIX manual → Mercado Pago:** conectar, testar e clicar em **Usar Mercado Pago**. Pedidos antigos continuam como estavam.
- **Mercado Pago → PIX manual:** **Voltar ao PIX manual**. Os pedidos automáticos em aberto continuam sendo conferidos.
- **Outra conta:** **Conectar outra conta**. A anterior fica desconectada; os pedidos antigos continuam ligados a ela.
