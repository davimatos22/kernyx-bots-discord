# 4. Sistema de vendas

<div class="summary-box"><p>Do momento em que o cliente vê um produto até a entrega e o pós-venda, tudo acontece dentro do Discord. Este capítulo explica cada peça: catálogo, estoque, carrinho, pedido, pagamento, entrega, recuperação, histórico, painel e avisos automáticos.</p></div>

{{diagrama fluxo-compra | O caminho de uma compra no PIX manual. No Mercado Pago, o "Já paguei" e a conferência da equipe são feitos pela API.}}

## 4.1 Catálogo: categorias e produtos

**Categorias** organizam a vitrine. Cada uma tem nome (único), descrição, emoji, posição (menor aparece primeiro) e pode ser escondida sem apagar nada.

**Produtos** têm:

| Campo | Regra |
|---|---|
| Nome | 2 a 80 caracteres |
| Preço | R$ 0,01 a R$ 100.000,00, guardado em centavos |
| Categoria | Obrigatória para ativar |
| Descrição | Até 2.000 caracteres, com formatação do Discord |
| Foto | Enviada do celular ou PC (fica numa mensagem do canal de logs) ou link `https://` |
| Entrega | Texto, Link, Chave/código, Arquivo, Manual ou Cargo |
| Estoque | Ilimitado, Contador ou Itens individuais |
| Situação | Ativo (na loja) ou inativo; "removido" é um arquivamento (o histórico fica) |

O produto **nasce inativo**. Para ativar, o bot confere se está tudo pronto: texto ou link de entrega, arquivo, cargo, chaves (estoque de itens) e categoria. Se faltar algo, a mensagem diz o quê.

### Tipos de entrega

| Entrega | Como configurar | O que o cliente recebe |
|---|---|---|
| **Texto** | Botão Conteúdo | O texto, por mensagem privada |
| **Link** | Botão Conteúdo | O link |
| **Chave/código** | Adicionar chaves (estoque Itens individuais) | Uma chave diferente por unidade |
| **Arquivo** | Botão Arquivo (até 8 MB) | O arquivo |
| **Manual** | — | A equipe entrega e clica em **Marcar como entregue** |
| **Cargo** | Botão Cargo (cargo e dias, ou vazio para sempre) | O cargo no servidor, na hora |

Quem comprou **sempre recebe o que valia na hora da compra**: o pedido guarda uma cópia do texto, do link, do arquivo e do cargo. Mudar o produto depois não altera entregas antigas.

### Cargo com prazo (ex.: VIP 30 dias)

- Duas unidades de "30 dias" dão 60 dias. Comprar de novo **soma** os dias ao que falta.
- **3 dias antes** de vencer, o cliente recebe um lembrete com **Renovar agora**. No fim, o cargo sai sozinho e chega um aviso com **Renovar**.
- O reembolso tira os dias daquele pedido (cargo "para sempre" sai na hora).
- O cargo do bot precisa estar **acima** do cargo vendido. Cargos com permissões de moderação ou administração não podem ser vendidos.
- Se o bot não conseguir dar o cargo (por exemplo, falta de permissão), a equipe é avisada e ele tenta de novo a cada 5 minutos.

### Variações

Produtos da mesma categoria podem virar **opções** de um produto principal (ex.: "VIP 30 dias" com as opções "VIP 90 dias" e "VIP 365 dias"). O anúncio e a tela do principal mostram um menu "Escolha a opção", e as variações somem soltas da vitrine.

### Promoção relâmpago

Preço especial por 1 a 720 horas. A loja e os anúncios mostram o preço normal riscado, o desconto e a contagem regressiva. No fim, o preço volta sozinho (tarefa a cada minuto). O preço da promoção vale para pedidos criados durante ela.

## 4.2 Estoque

| Modo | Como funciona |
|---|---|
| **Ilimitado** | Nunca esgota |
| **Contador** | Um número de unidades (ex.: 10). `/admin estoque definir` ou botão Estoque |
| **Itens individuais** | Cada unidade é uma chave. Chaves repetidas são ignoradas |

- Ao **criar o pedido**, as unidades são **reservadas** (saem do disponível, mas ainda não foram vendidas).
- Ao **confirmar o pagamento**, a reserva vira **venda** (para chaves, a chave é marcada como vendida e entregue).
- Se o pedido **expira, é cancelado ou falha**, a reserva volta ao estoque.
- No **reembolso**, a equipe escolhe se as unidades voltam (só faz sentido para estoque Contador; chaves entregues não voltam).
- Toda mudança fica no histórico de estoque (entrada, ajuste, reserva, devolução, venda), com quem fez.
- **Estoque baixo:** quando uma compra faz um produto chegar a **3 unidades ou menos** (ou esgotar), a equipe recebe um aviso no canal de logs. O painel também lista o estoque baixo.
- **Me avisa quando voltar:** num produto esgotado, o cliente pode pedir aviso. Quando a equipe repõe, ele recebe uma mensagem com **Comprar agora**.

## 4.3 Vitrine, anúncios e painel da loja

- **Painel da loja:** mensagem fixa no canal da loja (`/config publicar-loja`), com título, descrição, banner (gerado com o nome e a cor da loja, ou a imagem escolhida), mais vendidos e nota média. Ele se atualiza sozinho em até 30 segundos quando o catálogo muda.
- **Vitrine:** categorias (8 por página) e produtos (8 por página) com foto, preço, estoque e nota. A busca procura no nome e na descrição.
- **Anúncios:** um produto publicado em qualquer canal, visível para todos, com os botões de compra. As telas que abrem depois aparecem só para quem clicou. O anúncio se atualiza em até 15 segundos quando preço, foto, descrição ou estoque mudam, e desliga os botões se o produto esgotar ou sair da loja. Apagar a mensagem tira o anúncio.

## 4.4 Carrinho

- Até **10 produtos diferentes** e **10 unidades** de cada.
- O carrinho guarda só **produto e quantidade**. O preço é sempre **recalculado no servidor** ao finalizar (com a promoção que estiver valendo).
- **Cupom:** o cliente digita o código; o bot mostra o desconto ou o motivo de não valer (desativado, expirou, esgotou, já usado, compra mínima).
- **Carrinho esquecido:** quem deixa itens e some recebe um lembrete depois de 2 horas (configurável; 0 desliga). Sai de novo só se o carrinho mudar.

### Canais de compra (opcional)

Com `/config carrinhos`, cada comprador ganha um canal `#carrinho-nome`, visível só para ele, a equipe (admin e suporte) e o bot:

- é criado quando a pessoa clica em **Comprar agora**, **Adicionar ao carrinho** ou **Carrinho** (com itens);
- lá a pessoa monta o carrinho (quantidades, cupom) e confere o pedido;
- os botões de compra do canal só funcionam para o dono; a equipe conversa normalmente;
- canal parado por 3 horas, sem pedido em andamento, é apagado (ou antes, pelo botão **Fechar agora** ou `/fechar`);
- ao fechar, a conversa vai em `.txt` para o canal de logs.

**Canal do pedido.** No **Confirmar e pagar**, o bot abre um canal só daquele pedido, `#pedido-nome-código`, na categoria **💳 Pedidos** (criada pelo `/config instalar`, ou escolhida em `/config carrinhos pedidos:`; sem ela, fica na categoria dos carrinhos). É lá que ficam o PIX, o "Já paguei" e a entrega (que também vai por mensagem privada). Assim a equipe vê separado quem só está olhando (carrinhos) e quem está pagando (pedidos). No carrinho fica só o atalho para o pedido, e o canal de carrinho fecha sozinho em 5 minutos (se a pessoa voltar a comprar nele, ele continua aberto). O canal do pedido some **1 hora depois da entrega**, ou 10 minutos depois de o pedido ser cancelado, vencer, ser recusado ou reembolsado (ou antes, pelo **Fechar agora** ou `/fechar`); o pedido continua em **Meus pedidos**.

Se o bot não conseguir criar um desses canais (falta de permissão), a compra segue onde a pessoa está (no carrinho ou em mensagens só para o cliente) e a equipe é avisada.

## 4.5 Criação do pedido

Ao confirmar o carrinho, numa única transação do banco:

1. confere se a loja tem licença em dia (bots de clientes) e se o cliente não está **bloqueado**;
2. confere se o cliente tem menos de **2 pedidos** aguardando pagamento;
3. confere se cada produto continua ativo e com estoque;
4. recalcula preços e valida o cupom de novo (e conta o uso);
5. cria o pedido com um código como `PED-7K3F9Q2M` (letras e números que não se confundem);
6. no PIX manual, guarda o "copia e cola" da chave atual da loja (trocar a chave depois não muda pedidos já feitos);
7. reserva o estoque e esvazia o carrinho.

Um clique duplo não cria dois pedidos: há uma espera de 5 segundos entre finalizações.

## 4.6 Pagamento

O cliente vê o QR code e o "copia e cola", com o valor exato e o prazo (padrão: **3 horas**). Os mesmos dados chegam por mensagem privada, para pagar pelo celular. O funcionamento do PIX e do Mercado Pago está no capítulo 5.

{{diagrama ciclo-pedido | Situações de um pedido e o que leva de uma para a outra.}}

| Situação | O que significa |
|---|---|
| ⏳ **Aguardando pagamento** | Pedido criado, estoque reservado, prazo correndo |
| 🔎 **Pagamento em análise** | O cliente clicou em Já paguei; o pedido não expira mais |
| 💰 **Pago** | Pagamento confirmado; falta entrega manual |
| ✅ **Entregue** | Tudo entregue |
| 🚫 **Cancelado** | O cliente cancelou enquanto aguardava pagamento |
| ⌛ **Expirado** | O prazo de pagamento acabou |
| ⚠️ **Falhou** | A equipe recusou o pagamento ou a conferência passou do limite |
| ↩️ **Reembolsado** | A equipe registrou a devolução |

## 4.7 Confirmação do pagamento (PIX manual)

1. O cliente clica em **Já paguei** e informa o nome de quem pagou (opcional) e o comprovante (opcional, até 8 MB).
2. O canal de logs recebe o aviso **marcando o cargo de suporte**, com valor, pagador e, logo abaixo, o comprovante.
3. A equipe abre o app do banco, procura um PIX com esse valor (a mensagem do PIX traz o código do pedido) e clica em **Confirmar pagamento** ou **Recusar**.

> ⚠️ **Atenção:** confirme só depois de ver o dinheiro no banco. Comprovante pode ser falso.

- Se o pagamento ficar parado, a equipe é lembrada (padrão: depois de 30 minutos) e, no limite (padrão: 48 horas), o pedido é encerrado e o estoque volta. O cliente é avisado e o pedido pode ser recuperado.
- Duas pessoas clicando ao mesmo tempo não confirmam duas vezes: a confirmação só acontece se o pedido ainda estiver "em análise".

## 4.8 Entrega

Ao confirmar, numa transação: a reserva vira venda, a entrega é copiada para o pedido, os cargos são dados e, se tudo for automático, o pedido vira **Entregue**. Depois:

- o cliente recebe a entrega por **mensagem privada** (e no canal de compra, se houver), com os arquivos anexados;
- ganha o **cargo de cliente** (se configurado), mesmo que a mensagem privada falhe;
- recebe o **pedido de avaliação** (1 a 5 estrelas, comentário opcional), publicada no canal de avaliações, com uma cópia no canal de logs com o botão **Ocultar avaliação**;
- o canal de compra é marcado para fechar em 1 hora.

Entregas **manuais**: o pedido fica **Pago** até a equipe entregar e clicar em **Marcar como entregue**; aí o cliente é avisado.

Se o cliente fechou as mensagens privadas, tudo continua disponível em **Meus pedidos → Ver entrega**, e a equipe pode **Reenviar entrega**.

> 💡 **Loja oficial do Kernyx:** um plano pago também abre a **ativação** (prazo de até 72 horas) e o pedido de avaliação só sai quando o plano é ativado. Ver capítulo 7.

## 4.9 Recuperação, reembolso e reenvio

| Situação | Ação da equipe | O que o sistema faz |
|---|---|---|
| O cliente pagou depois de expirar, ou o pagamento foi recusado por engano | **♻️ Recuperar (cliente pagou)** | Reserva o estoque de novo (se não houver, diz o que repor), conta o cupom e entrega |
| Precisa devolver o dinheiro | **↩️ Reembolsar** (motivo e "devolver ao estoque") | Pedido Reembolsado, cupom devolvido, cargos daquele pedido retirados, cliente avisado. **O dinheiro é devolvido pela equipe no banco** |
| O cliente apagou a mensagem da entrega | **📨 Reenviar entrega** | Manda de novo |

## 4.10 Pedidos expirados e cancelados

- **Lembrete:** 30 minutos antes de expirar (configurável), por mensagem privada e no canal de compra, uma vez.
- **Expiração:** no fim do prazo, o pedido vira Expirado, a reserva volta ao estoque, o cupom é devolvido e o cliente é avisado. Depois do "Já paguei", o pedido não expira mais.
- **Cancelamento:** o cliente pode cancelar enquanto aguarda pagamento. Depois do "Já paguei", só a equipe decide.

## 4.11 Histórico de compras

- **Cliente:** `/meus-pedidos` (10 mais recentes) e `/pedido codigo:`. Em cada pedido: itens, totais, situação, progresso ("✅ Pedido › ✅ Pagamento › ⏳ Conferência › ▫️ Entrega"), entrega e ajuda.
- **Equipe:** `/pedido` abre qualquer pedido; a **ficha do cliente** mostra o histórico dele; o painel tem as filas.

## 4.12 Painel administrativo (/painel)

| Bloco | Conteúdo |
|---|---|
| Período | Hoje, 7 dias, 30 dias ou Tudo (fuso de São Paulo) |
| Resumo (imagem) | Uma imagem no visual da loja com o **faturamento em destaque**, a **comparação com o período anterior** (▲ ou ▼, sempre até o mesmo ponto: hoje até agora contra ontem até a mesma hora; 7 ou 30 dias contra os 7 ou 30 anteriores), pedidos pagos, ticket médio, conversão e um **gráfico de barras por dia** (o melhor dia em destaque). Se a imagem não puder ser gerada, o resumo aparece em texto |
| Números | Logo abaixo da imagem: faturamento, pedidos pagos, ticket médio, conversão (pagos sobre criados, com barra), cancelados/expirados, uso de cupons e avaliação geral |
| Rankings | Mais vendidos, melhores clientes, estoque baixo |
| Pendências | Só o que a equipe precisa resolver: pagamentos para conferir, entregas pendentes, tickets abertos e, na central, ativações de planos. Sem nada pendente, aparece **✅ Tudo em dia**. Os pedidos esperando o cliente pagar o PIX aparecem numa linha discreta |
| Planilha | **Exportar planilha**: arquivo CSV do período (até 5.000 pedidos), com pedido, datas, status, cliente, itens, valores, cupom, forma de pagamento e cobrança do Mercado Pago. Abre no Excel e no Google Planilhas e é protegido contra fórmulas maliciosas |

## 4.13 Gerenciamento de clientes

- **Ficha do cliente** (`/admin cliente ver` ou botão no pedido): total gasto, pedidos pagos, em aberto, perdidos e reembolsados, primeira e última compra, tickets, avaliações e pedidos recentes.
- **Bloquear compras:** para quem age de má-fé (por exemplo, "Já paguei" falso). A pessoa ainda vê a loja e abre tickets. O desbloqueio é pela mesma ficha.
- **Cargo de cliente:** dado na primeira entrega.
- **Ranking:** `/ranking` mostra quem mais comprou, pelo número de compras, sem valores.
- **Sorteios:** podem ser só para quem já comprou.

## 4.14 Avisos automáticos

### Para o cliente (mensagem privada)

| Quando | Aviso |
|---|---|
| Pedido criado | PIX com QR code e copia e cola |
| Perto de expirar | Lembrete com o prazo |
| Expirou | Aviso (e como pedir ajuda se já pagou) |
| Pagamento confirmado | Entrega com os itens e arquivos |
| Pagamento recusado ou encerrado sem conferência | Aviso com o motivo |
| Entrega manual concluída | Aviso |
| Reembolso | Aviso com o motivo |
| Depois da entrega | Pedido de avaliação |
| Cargo com prazo | Lembrete 3 dias antes e aviso no vencimento, com Renovar |
| Produto voltou | Aviso com Comprar agora |
| Carrinho esquecido | Lembrete |
| Plano da loja oficial | Prazo de ativação e cada etapa (capítulo 7) |

### Para a equipe (canal de logs)

| Quando | Aviso |
|---|---|
| Cliente clicou em Já paguei | Conferência com Confirmar/Recusar, marcando o suporte |
| Pagamento parado | Lembrete marcando o suporte |
| Estoque baixo | Lista dos produtos |
| Cargo não pôde ser dado | Aviso (o bot tenta de novo) |
| Avaliação nova | Cópia com Ocultar avaliação |
| Ticket ou canal de compra fechado | Histórico em `.txt` |
| Eventos importantes | Registro (produtos, pedidos, configurações, erros com código) |
| Central do Kernyx | Ativações de planos, licenças, bot de cliente fora do ar, problemas no Mercado Pago |
