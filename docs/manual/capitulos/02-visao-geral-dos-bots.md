# 2. Visão geral dos dois bots

<div class="summary-box"><p>O <strong>Kex</strong> vende; a <strong>Nyx</strong> protege. Cada um é um bot separado no Discord, com os próprios comandos e permissões, mas os dois de uma mesma loja usam o mesmo banco de dados e se completam.</p></div>

## 2.1 Kex, o bot da loja

**Finalidade:** vender produtos digitais dentro do Discord, do anúncio até a entrega e o pós-venda, sem a equipe precisar ficar no chat.

**Módulo no código:** `loja` (variável `MODULES=loja`).

### Recursos para quem compra

| Recurso | Como funciona |
|---|---|
| Vitrine e busca | `/loja` abre o painel; categorias com fotos, preço, estoque e nota. `/comprar` busca pelo nome |
| Anúncios em canais | Um produto publicado em qualquer canal, com foto, preço e botões de compra. Atualiza sozinho em até 15 segundos quando o produto muda |
| Comprar agora | Um clique coloca o produto no carrinho e abre a confirmação |
| Carrinho | Até 10 produtos diferentes e 10 unidades de cada, com cupom de desconto |
| Canal de compra (opcional) | Um canal privado por cliente, onde acontece a compra inteira. Some 1 hora depois da entrega |
| PIX | QR code com o valor exato e "copia e cola", no Discord e por mensagem privada |
| Já paguei | Avisa a equipe, com nome do pagador e comprovante opcional |
| Entrega automática | Texto, link, chave única por unidade, arquivo ou cargo (com ou sem prazo), por mensagem privada |
| Meus pedidos | Histórico, entrega guardada, cancelamento e ajuda |
| Avaliação | Nota de 1 a 5 e comentário depois da entrega |
| Suporte | Ticket em canal privado |
| Me avisa quando voltar | Aviso quando um produto esgotado volta ao estoque |
| Ranking e sorteios | `/ranking` de quem mais comprou; sorteios com botão Participar |

### Recursos para a equipe

| Recurso | Como funciona |
|---|---|
| Conferência de pagamentos | Aviso no canal de logs marcando o suporte, com Confirmar e Recusar |
| Pós-venda | Recuperar pedido, reembolsar (com ou sem devolver ao estoque), reenviar entrega, marcar como entregue |
| Produtos por botões | Criar, editar, foto, descrição, conteúdo, arquivo, cargo, estoque, variações, anunciar, ativar |
| Promoção relâmpago | Preço especial por algumas horas, com contagem regressiva |
| Cupons | Porcentagem ou valor fixo, mínimo, usos, por cliente, validade |
| Ficha do cliente | Gastos, pedidos, tickets, avaliações; bloquear compras |
| Painel | `/painel`: resumo em imagem (faturamento, comparação com o período anterior e gráfico por dia), mais vendidos, melhores clientes, estoque baixo, pendências e planilha |
| Alertas automáticos | Estoque baixo, pagamento parado, ticket parado, cargo que não pôde ser dado |
| Instalação em um clique | `/config instalar` cria canais, categorias e cargos |
| Ajuda | `/ajuda` mostra os primeiros passos com o que já está pronto |

### Recursos só da central do Kernyx

| Recurso | Para quê |
|---|---|
| Licenças dos clientes | Lê os cargos dos planos e grava a licença no banco de cada cliente (a cada 5 minutos) |
| Ativação dos planos | Prazo de até 72 horas, fila no `/painel`, alertas de prazo (capítulo 7) |
| Monitor dos bots | Avisa no canal de logs quando o bot de um cliente para de dar sinal por mais de 5 minutos |
| `/config licencas` e `/config clientes` | Configurar os cargos dos planos e ver os clientes e o plano de cada um |

### Integrações do Kex

- **Discord:** comandos, botões, menus, formulários (com envio de arquivos), mensagens privadas, canais, cargos.
- **PIX (BR Code):** o QR code é montado pelo próprio bot, no padrão do Banco Central, com a chave da loja (capítulo 5).
- **Mercado Pago (opcional):** cobrança própria por pedido e confirmação automática pela API. Implementado e testado com um Mercado Pago simulado; **ainda não testado com a API real**.
- **PostgreSQL:** todos os dados.

## 2.2 Nyx, o bot de segurança

**Finalidade:** deixar o servidor seguro sem a equipe precisar vigiar o tempo todo.

**Módulo no código:** `seguranca` (variável `MODULES=seguranca`). A Nyx não fala: as mensagens dela são sempre em terceira pessoa.

| Recurso | Como funciona |
|---|---|
| Verificação com captcha | Quem entra só vê os canais depois de digitar o código de uma imagem. O código vale 5 minutos; 3 erros e a pessoa espera 5 minutos |
| Contas novas barradas | Contas do Discord mais novas que o mínimo (padrão 7 dias) não passam |
| Trava contra invasão | Muitas verificações num minuto (padrão 15) trancam a verificação por 10 minutos e avisam a equipe |
| Boas-vindas com imagem | Arte com a foto de quem chega; aviso no chat geral depois da verificação; aviso de saída |
| Anti-spam (automod) | Convites e links, golpes ("Nitro grátis", sites falsos), flood (6 mensagens em 5 s ou a mesma 3 vezes), menções em massa (padrão 5). Exceções para cargos e canais de parceria |
| Moderação | `/moderar`: avisar, castigo, expulsar, banir, desbanir, limpar e histórico. 3 avisos em 30 dias viram 1 hora de castigo |
| Registro do servidor | Mensagens apagadas e editadas, entradas e saídas, cargos e apelidos, castigos e banimentos, num canal só da equipe |
| Proteção contra nuke | Quem fizer 3 ações destrutivas em 1 minuto (apagar canal ou cargo, banir, expulsar, remover em massa, apagar webhook) perde os cargos e fica 24 horas de castigo; um bot é expulso. A equipe e o dono são avisados |
| Cópia de segurança | Cargos, canais (com permissões) e quem tem cada cargo. Uma por dia, guarda as 7 últimas. Restaura só o que sumiu |
| Cargos por botão | Painel em que cada membro pega ou tira cargos com um clique |

**Integrações da Nyx:** Discord (inclusive o registro de auditoria do servidor, para a proteção contra nuke) e PostgreSQL.

> ⚠️ **Atenção:** a Nyx precisa de duas permissões especiais ligadas no Developer Portal (aba Bot): **Server Members Intent** (boas-vindas, entradas e saídas) e **Message Content Intent** (anti-spam e mensagens apagadas). Sem elas, essas partes ficam desligadas e o bot avisa no terminal.

## 2.3 Tabela comparativa

| Função | Kex | Nyx |
|---|:---:|:---:|
| Vitrine, carrinho, cupons, pedidos | ✅ | — |
| PIX e Mercado Pago | ✅ | — |
| Entrega automática e cargos com prazo | ✅ | — |
| Avaliações, ranking, sorteios | ✅ | — |
| Tickets de suporte e canais de compra | ✅ | — |
| Painel de vendas e planilha | ✅ | — |
| Licenças, ativações e monitor (só central) | ✅ | — |
| Verificação com captcha e trava contra invasão | — | ✅ |
| Boas-vindas com imagem | — | ✅ |
| Anti-spam e moderação | — | ✅ |
| Registro do servidor | — | ✅ |
| Proteção contra nuke e cópia do servidor | — | ✅ |
| Cargos por botão | — | ✅ |
| Backup diário do banco de dados | ✅ | — |
| `/ajuda` e `/ping` | ✅ | ✅ |
| Sinal de vida para o monitor | ✅ | ✅ |

## 2.4 Como os bots trabalham juntos

- **Mesmo banco, configurações compartilhadas.** O Kex e a Nyx de uma loja leem e gravam a mesma tabela de configurações. O cargo de suporte e o canal de logs configurados num valem para o outro.
- **Cada tarefa num bot só.** Tickets, backups do banco e tarefas da loja rodam no Kex. A Nyx tem as tarefas dela (reabrir a verificação, cópia diária do servidor).
- **Reconhecimento mútuo.** Cada bot do Kernyx grava o próprio ID numa lista (`kernyxBotIds`). A proteção contra nuke ignora esses bots, porque o Kex apaga canais de carrinho e de ticket como parte do trabalho.
- **Um bot por tarefa no Discord.** Se o Kex e a Nyx estão no mesmo servidor, cada um registra só os próprios comandos; `/ping` e `/ajuda` existem nos dois.
- **Uma cópia de cada bot.** Uma trava no banco impede ligar o mesmo bot duas vezes (por exemplo, no terminal e no PM2 ao mesmo tempo).

## 2.5 Onde cada bot pode entrar

Cada bot só trabalha no servidor configurado (`DISCORD_GUILD_ID`). Se alguém o adicionar em outro servidor, ele sai na hora. Os bots do Kernyx também ficam com **Public Bot** desligado no Developer Portal, para que só o Kernyx consiga adicioná-los.
