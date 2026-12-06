# 3. Todos os comandos

<div class="summary-box"><p>Este capítulo documenta <strong>todos os comandos de barra</strong> do Kex e da Nyx, um por um, e depois os botões e menus de cada tela. As tabelas de parâmetros são geradas do código. No fim do livro há um índice de comandos em ordem alfabética.</p></div>

## 3.1 Como ler esta referência

Cada comando traz:

- **Bot** e **Aparece para:** quem vê o comando na lista do Discord. "todos" = qualquer membro; "Administrador" = só quem tem a permissão Administrador no servidor (o dono do servidor pode liberar para outros cargos em **Configurações do servidor → Integrações**).
- **Parâmetros:** o que se digita depois do comando. Parâmetro com "sugere enquanto você digita" mostra uma lista de opções (produtos, categorias, cupons, sorteios).
- **Quem pode usar:** a regra que o bot confere **de novo**, no servidor, a cada uso. Mesmo que alguém veja o comando, a ação é recusada se não tiver permissão.

Os três níveis de acesso do Kex:

| Nível | Quem é |
|---|---|
| **Administrador da loja** | Quem tem a permissão Administrador no Discord **ou** o cargo de admin definido em `/config cargos admin:` |
| **Equipe** | Os administradores da loja **e** o cargo de suporte (`/config cargos suporte:`) |
| **Cliente** | Qualquer membro do servidor |

A Nyx usa o mesmo conceito de administrador para `/seguranca`, e as permissões próprias do Discord para cada ação de `/moderar` (por exemplo, banir exige **Banir membros**).

> 💡 **Dica:** se um comando não aparecer, o bot pode não ter registrado os comandos ainda. Os bots registram sozinhos ao ligar e ao entrar no servidor. Se precisar forçar: `npm run commands:deploy` (Kex) ou `npm run commands:deploy:nyx` (Nyx). Depois, reabra o Discord (Ctrl+R).

## 3.2 Comandos dos dois bots

### /ping

Confere se o bot está ligado e mostra a latência com o Discord.

{{params /ping}}

- **Quem pode usar:** qualquer pessoa.
- **Resposta:** `🏓 Pong! Latência: 42 ms` (só para quem pediu).
- **Erros comuns:** nenhum. Se não responder, o bot está desligado ou sem conexão.

### /ajuda

Mostra o que o bot faz e os comandos. Para a **equipe** (administrador da loja ou quem tem **Gerenciar servidor**), mostra também os **primeiros passos** com ✅ no que já está pronto e ⬜ no que falta, com o comando para resolver. Na loja de um cliente do Kernyx, a equipe vê o botão **Falar com o Kernyx**.

{{params /ajuda}}

- **Quem pode usar:** qualquer pessoa (o conteúdo muda conforme quem pede).
- **Primeiros passos do Kex:** canais da loja, de logs e de tickets; chave PIX; um produto à venda; painel publicado; cargo de quem atende.
- **Primeiros passos da Nyx:** verificação com código; boas-vindas; anti-spam; registro do servidor; proteção contra ataques.
- **Cliente:** vê como comprar (Kex) ou como entrar no servidor (Nyx).

## 3.3 Comandos de quem compra (Kex)

### /loja

Abre o painel da loja: título, descrição, banner, mais vendidos, nota média e os botões **Ver produtos**, **Carrinho**, **Meus pedidos** e **Suporte** (este só quando os tickets estão configurados). A busca fica na tela de categorias.

{{params /loja}}

- **Quem pode usar:** qualquer pessoa. A resposta aparece só para quem pediu.
- **Depende de:** nada; mas o **painel fixo** no canal da loja precisa ser publicado com `/config publicar-loja` (ou `/config instalar`).

### /produtos

Mostra as categorias ativas, com a quantidade de produtos. Cada categoria abre a lista de produtos (8 por página) com foto, preço, estoque e nota.

{{params /produtos}}

- **Quem pode usar:** qualquer pessoa.
- **Erros comuns:** "nenhuma categoria" quando a loja ainda não cadastrou produtos ativos.

### /comprar

Busca um produto pelo nome e abre a tela dele, pronta para comprar.

{{params /comprar}}

- **Quem pode usar:** qualquer pessoa.
- **Exemplo:** `/comprar produto:vip` (escolha na lista que aparece enquanto digita).
- **Erros comuns:** "Este produto não está disponível no momento." (desativado, removido ou categoria fora da loja).

### /carrinho

Mostra o carrinho: itens, quantidades, cupom, subtotal e total, com botões para mudar a quantidade, remover, aplicar cupom, esvaziar e finalizar.

{{params /carrinho}}

- **Quem pode usar:** qualquer pessoa (cada um vê o próprio carrinho).
- **Com canais de carrinho ligados:** se o carrinho tem itens, o bot abre (ou mostra) o canal de compra da pessoa.
- **Limites:** até 10 produtos diferentes e 10 unidades de cada.

### /meus-pedidos

Lista os 10 pedidos mais recentes de quem pediu, com o status e um menu para abrir cada um.

{{params /meus-pedidos}}

- **Quem pode usar:** qualquer pessoa (só vê os próprios pedidos).
- **Na loja oficial do Kernyx:** pedidos de plano em ativação mostram a etapa (por exemplo, "💰 Pago · 🛠️ Em processamento") em vez de "Entregue".

### /pedido

Abre um pedido pelo código (ex.: `PED-7K3F9Q2M`).

{{params /pedido}}

- **Quem pode usar:** o dono do pedido; a **equipe** consegue abrir qualquer pedido (e vê os botões de equipe: Confirmar, Recusar, Reembolsar, Recuperar, Reenviar, Ficha do cliente, Ativação).
- **Exemplo:** `/pedido codigo:PED-7K3F9Q2M` (letras minúsculas e espaços são aceitos).
- **Erros comuns:** "Pedido não encontrado. Confira o código (ex.: PED-7K3F9Q2M)." A mesma mensagem aparece se o pedido for de outra pessoa, para não revelar que o código existe.

### /suporte

Abre o formulário de ticket: assunto (Pagamento/comprovante, Problema com a entrega, Dúvida sobre um produto, Outro assunto) e descrição.

{{params /suporte}}

- **Quem pode usar:** qualquer pessoa, dentro do servidor.
- **O que acontece:** o bot cria um canal privado (cliente + equipe) e marca o suporte (capítulo 6).
- **Erros comuns:** "O suporte por ticket ainda não foi configurado. Avise a administração da loja." (falta `/config tickets` ou `/config instalar`). Se a pessoa já tem um ticket aberto, o bot mostra o link dele.

### /ranking

Mostra quem mais comprou na loja, pelo número de compras (sem mostrar valores).

{{params /ranking}}

- **Quem pode usar:** qualquer pessoa.
- **Exemplo:** `/ranking periodo:Desde sempre`.

## 3.4 Configuração da loja: /config (Kex)

Todos os subcomandos de `/config` exigem **administrador da loja**. As mudanças ficam no registro de eventos e, quando faz sentido, o painel da loja se atualiza sozinho.

### /config ver

Mostra todas as configurações e uma lista de **avisos**: canal de logs visível para todos, sem cargo de suporte, painel não publicado, licença vencendo, loja sem chave PIX, Mercado Pago com problema.

{{params /config ver}}

### /config instalar

Instalação em um clique. Cria o que falta e deixa tudo configurado:

- cargo **Suporte**;
- categoria **🛒 Loja** com `#loja` (só leitura, com o painel publicado) e `#avaliacoes`;
- categoria **🔒 Equipe** com `#logs-loja` (privado);
- categorias **🎫 Tickets** e **🛒 Carrinhos** (privadas, só equipe e bot).

O que já existe e ainda está no servidor fica como está.

{{params /config instalar}}

- **Depende de:** o bot precisa de **Gerenciar canais** e **Gerenciar cargos**.
- **Depois:** dar o cargo de suporte a quem atende, configurar o PIX e cadastrar produtos (a tela mostra esses passos).

### /config canais

Define o canal da loja (onde fica o painel), o canal de logs da equipe e o canal de avaliações.

{{params /config canais}}

- **Exemplo:** `/config canais loja:#loja logs:#logs-loja avaliacoes:#avaliacoes`.
- **Erros comuns:** o bot **recusa** um canal de logs que todo mundo vê ("O canal ... está visível para todos..."); o bot precisa de Ver canal, Enviar mensagens, Inserir links e Ver histórico nos canais escolhidos.

### /config tickets

Define a categoria onde os tickets são criados e depois de quantas horas sem mensagem um ticket recebe o aviso de fechamento.

{{params /config tickets}}

- **Exemplo:** `/config tickets categoria:Tickets inatividade_horas:48`.
- **O que acontece:** o botão 🎫 Suporte passa a aparecer na loja.
- **Erros comuns:** "O bot precisa da permissão "Gerenciar canais" nessa categoria para criar tickets."

### /config carrinhos

Liga os **canais de compra**: cada comprador ganha um canal privado (só ele, a equipe e o bot) onde a compra inteira acontece.

{{params /config carrinhos}}

- **Exemplo:** `/config carrinhos categoria:Carrinhos` · para desligar: `/config carrinhos desligar:true`.
- **Erros comuns:** "Escolha a categoria dos carrinhos (ou use desligar:true)."; falta de **Gerenciar canais** na categoria.

### /config cargos

Define o cargo de administrador da loja, o cargo de suporte (marcado nos avisos) e o cargo de cliente (dado a quem recebe a primeira compra).

{{params /config cargos}}

- **Exemplo:** `/config cargos admin:@Admin suporte:@Suporte cliente:@Cliente`.
- **Erros comuns:** @everyone e cargos de integrações não podem ser usados; o cargo de cliente precisa estar abaixo do cargo do bot e não pode ter permissões de moderação ou administração.

### /config pedidos

Prazos dos pedidos: tempo para pagar, lembrete antes de expirar, lembrete à equipe de um pagamento parado, limite para encerrar um pagamento sem conferência e lembrete de carrinho esquecido.

{{params /config pedidos}}

- **Padrões:** 180 minutos para pagar, lembrete 30 minutos antes, alerta à equipe depois de 30 minutos, encerramento depois de 48 horas, lembrete de carrinho depois de 2 horas.
- **Exemplo:** `/config pedidos expiracao:120 aviso:20`.
- **Erros comuns:** "O aviso (...) precisa acontecer antes da expiração (...)". Os novos tempos valem para os próximos pedidos.

### /config mensagens

Abre um formulário com o título, a descrição, o rodapé, a cor (ex.: `#5865F2`) e a imagem/banner da loja.

{{params /config mensagens}}

### /config pagamentos

Abre a tela de pagamentos (capítulo 5): situação da chave PIX, botão **Configurar PIX** (formulário com tipo da chave, chave, nome e cidade, e um QR de teste de R$ 1,00), e os controles do Mercado Pago (**Conectar Mercado Pago**, **Testar conexão**, **Usar Mercado Pago** / **Voltar ao PIX manual**, **Desconectar**). Enquanto o site do Kernyx não estiver no ar, o botão de conectar aparece desativado.

{{params /config pagamentos}}

- **Erros comuns (PIX):** CPF ou CNPJ com dígitos errados, celular sem DDD ou fixo, e-mail ou chave aleatória inválidos. O nome é limitado a 25 letras e a cidade a 15 (regra do PIX); acentos são removidos.

### /config backup

Faz na hora um backup de todos os dados da loja (produtos, pedidos, clientes, configurações) e mostra os últimos 5, com data e tamanho. É o mesmo backup que o bot faz sozinho uma vez por dia: fica na hospedagem e, se o canal de backups estiver configurado, uma cópia criptografada vai para lá.

{{params /config backup}}

- **Quem pode usar:** administrador da loja. Cada loja faz o backup só dos próprios dados.
- **Erros comuns:** "O último backup foi feito há X min. Espere 10 minutos entre um e outro." (evita encher o disco de cópias iguais).
- **Registro:** o canal de logs recebe "💾 Backup do banco feito na hora", com quem pediu.

### /config publicar-loja

Publica (ou atualiza) o painel da loja no canal da loja. Se a mensagem antiga não puder ser editada, publica outra.

{{params /config publicar-loja}}

- **Depende de:** canal da loja definido (`/config canais loja:`).

### /config remover

Apaga uma configuração de canal ou cargo.

{{params /config remover}}

- **Exemplo:** `/config remover item:categoria dos tickets` (o botão Suporte some da loja).
- **Cargo de cliente:** `/config remover item:cargo de cliente` faz os próximos compradores pararem de ganhar o cargo. Quem já tem continua com ele (o bot não tira cargos).

### /config licencas

**Só na central do Kernyx.** Diz quais cargos de plano valem como licença dos bots dos clientes. O cargo de "ambos" vale para o Kex e para a Nyx.

{{params /config licencas}}

- **Exemplo:** `/config licencas kex:@Cliente Kex nyx:@Cliente Nyx ambos:@Cliente Kex + Nyx`.
- **O que acontece:** salva os cargos, recalcula a licença de todos os clientes na hora e mostra a lista de clientes. Esses cargos também identificam os **planos** para o prazo de ativação de 72 horas (capítulo 7).
- **Erros comuns:** "Esta opção só existe na loja do Kernyx."; "Escolha pelo menos um cargo (kex, nyx ou ambos)."

### /config clientes

**Só na central do Kernyx.** Lista os clientes, o plano de cada um (Kex, Nyx, validade, teste grátis), como cada loja recebe (PIX manual ou Mercado Pago, e a situação da conta) e quem está suspenso (🚫).

{{params /config clientes}}

- **Ficha da loja:** o menu **🏪 Abrir a ficha de uma loja** mostra situação, movimento (vendas de 30 dias, pagos sem entrega, "Já paguei" não confirmados, reembolsos, trocas da chave PIX, avaliações, tickets), sinais de uso indevido e os produtos à venda (os suspeitos com ⚠️). Botões: **Suspender vendas** (pede o motivo) ou **Reativar a loja**, **Atualizar** e **Lista de clientes**. Detalhes no capítulo 10, seção 10.12.

## 3.5 Catálogo e vendas: /admin (Kex)

Todo o `/admin` exige **administrador da loja**. A maior parte também pode ser feita pelos **botões** do cartão do produto (seção 3.12).

### /admin categoria criar

Cria uma categoria da vitrine.

{{params /admin categoria criar}}

- **Exemplo:** `/admin categoria criar nome:Planos emoji:💎 posicao:1`.
- **Erros comuns:** nome de 1 a 50 caracteres; "Já existe uma categoria com esse nome."

### /admin categoria editar

Muda nome, descrição, emoji, posição ou se a categoria aparece na loja. Use `-` para apagar a descrição ou o emoji.

{{params /admin categoria editar}}

- **Exemplo:** `/admin categoria editar categoria:Planos ativo:false` (some da loja, sem apagar nada).

### /admin categoria listar

Lista as categorias, com a quantidade de produtos e se estão ativas.

{{params /admin categoria listar}}

### /admin categoria remover

Remove uma categoria **sem produtos**.

{{params /admin categoria remover}}

- **Erros comuns:** a categoria não pode ter nenhum produto vinculado, nem os já removidos (o histórico de pedidos depende deles). Para esconder da loja, use `/admin categoria editar ativo:false`.

### /admin produto criar

Cria um produto. Ele **nasce desativado**: o cartão do produto mostra os próximos passos (conteúdo, arquivo, cargo, estoque, foto) antes de ativar.

{{params /admin produto criar}}

- **Exemplo:** `/admin produto criar nome:VIP 30 dias preco:19,90 categoria:Planos entrega:Cargo no servidor estoque:Ilimitado`.
- **Tipos de entrega:** Texto, Link, Chave/código (uma por unidade), Arquivo, Manual (a equipe entrega) e Cargo (com ou sem prazo).
- **Erros comuns:** preço de R$ 0,01 a R$ 100.000,00; "Produtos com entrega por chave/código usam estoque de itens individuais"; a foto precisa ser PNG, JPG, GIF ou WEBP até 8 MB; "Configure o canal de logs antes": a foto enviada fica guardada numa mensagem do canal de logs.

### /admin produto editar

Muda nome, preço, categoria ou foto. Pedidos já criados mantêm o preço da compra.

{{params /admin produto editar}}

- **Exemplo:** `/admin produto editar produto:VIP 30 dias preco:24,90`.
- **Erros comuns:** "Informe pelo menos um campo para alterar."; link de imagem temporário do Discord é recusado (use o envio da foto).

### /admin produto status

Ativa ou desativa um produto.

{{params /admin produto status}}

- **Erros comuns ao ativar:** falta o conteúdo (texto/link), o arquivo, o cargo, o estoque de chaves ou a categoria. A mensagem diz o que falta.

### /admin produto descricao

Abre um formulário para a descrição longa (até 2.000 caracteres, com formatação do Discord).

{{params /admin produto descricao}}

### /admin produto conteudo

Abre um formulário para o texto ou o link entregue depois do pagamento (só para entregas Texto e Link). Quem já comprou continua com o conteúdo da época da compra.

{{params /admin produto conteudo}}

- **Erros comuns:** link precisa começar com `https://`; texto de 1 a 3.500 caracteres.

### /admin produto arquivo

Abre um formulário para enviar o arquivo entregue depois do pagamento (até 8 MB). Os compradores anteriores continuam recebendo o arquivo da época da compra.

{{params /admin produto arquivo}}

### /admin produto anunciar

Publica o produto num canal, com foto, preço, estoque, nota e os botões de compra. O anúncio se atualiza sozinho e desliga os botões se o produto esgotar ou sair da loja.

{{params /admin produto anunciar}}

- **Exemplo:** `/admin produto anunciar produto:VIP 30 dias canal:#novidades marcar:@here`.
- **Erros comuns:** o produto precisa estar ativo; o bot precisa de permissão no canal.

### /admin produto promocao

Promoção relâmpago: preço especial por algumas horas. Os anúncios e a loja mostram o preço normal riscado, o desconto e a contagem regressiva; no fim, o preço volta sozinho.

{{params /admin produto promocao}}

- **Exemplo:** `/admin produto promocao produto:VIP 30 dias preco:14,90 horas:6` · encerrar antes: `encerrar:true`.
- **Erros comuns:** "O preço da promoção precisa ser maior que zero e menor que o preço normal."; de 1 a 720 horas.

### /admin produto ver

Abre o **cartão do produto**, com todos os botões de edição (seção 3.12).

{{params /admin produto ver}}

### /admin produto listar

Lista os produtos (até 50), com filtro por categoria, um menu para abrir cada um e o botão **➕ Novo produto** (formulário de criação).

{{params /admin produto listar}}

### /admin produto remover

Remove o produto da loja e dos carrinhos. O histórico de pedidos é mantido.

{{params /admin produto remover}}

- **Exemplo:** `/admin produto remover produto:Teste confirmar:true`.

### /admin estoque definir

Define quantas unidades estão disponíveis (estoque **Contador**). Não conta as unidades reservadas em pedidos em aberto.

{{params /admin estoque definir}}

- **Erros comuns:** "Este produto não usa estoque por contador."

### /admin estoque chaves

Abre o formulário de chaves (estoque **Itens individuais**): cole uma chave por linha ou envie um arquivo `.txt` (até 1 MB, até 5.000 chaves por vez). Linhas vazias e chaves repetidas são ignoradas.

{{params /admin estoque chaves}}

- **Erros comuns:** "Este produto não usa estoque de itens individuais. Use /admin estoque definir."; cada chave pode ter até 500 caracteres.

### /admin estoque ver

Mostra disponível, reservado (em pedidos em aberto) e vendido.

{{params /admin estoque ver}}

### /admin cupom criar

Cria um cupom de desconto.

{{params /admin cupom criar}}

- **Exemplos:** `/admin cupom criar codigo:BEMVINDO10 tipo:Porcentagem (%) valor:10 validade_dias:30` · `/admin cupom criar codigo:5OFF tipo:Valor fixo (R$) valor:5,00 minimo:30,00 usos:100`.
- **Regras:** o código vira MAIÚSCULAS (3 a 20 letras, números, `-` ou `_`); por padrão, cada cliente usa uma vez (`por_cliente:0` = ilimitado); o total nunca fica abaixo de R$ 0,01. Se o pedido for cancelado, expirar ou for reembolsado, o uso volta.
- **Erros comuns:** porcentagem de 1 a 100; "Já existe um cupom com o código ..."

### /admin cupom listar

Lista os cupons com usos, limite, validade e situação.

{{params /admin cupom listar}}

### /admin cupom status

Ativa ou desativa um cupom.

{{params /admin cupom status}}

### /admin cupom remover

Remove um cupom. Pedidos antigos continuam mostrando o código usado.

{{params /admin cupom remover}}

### /admin cliente ver

Abre a **ficha do cliente**: total gasto, pedidos pagos, em aberto, perdidos e reembolsados, primeira e última compra, tickets, avaliações e os pedidos recentes. Tem o botão **🚫 Bloquear compras** (com motivo) e **Desbloquear**.

{{params /admin cliente ver}}

- **O que o bloqueio faz:** a pessoa continua vendo a loja e abrindo tickets, mas não consegue finalizar compras ("Sua conta está impedida de comprar nesta loja...").

## 3.6 Painel e sorteios (Kex)

### /painel

Estatísticas e filas da equipe (capítulo 4, seção 4.12).

{{params /painel}}

- **Quem pode usar:** administrador da loja.
- **Botões:** períodos (Hoje, 7 dias, 30 dias, Tudo), Atualizar, Conferir pagamentos, Entregas, Tickets, Exportar planilha e, na central do Kernyx, **Ativações de planos**.

### /sorteio criar

Publica um sorteio com o botão **Participar** (clicar de novo sai) e a contagem regressiva. No fim, o Kex sorteia sozinho e marca os ganhadores.

{{params /sorteio criar}}

- **Quem pode usar:** a equipe.
- **Exemplo:** `/sorteio criar premio:Plano VIP duracao:2d canal:#sorteios ganhadores:1 so_clientes:true`.
- **Duração:** `30m`, `2h`, `1d`, `1d 12h` ou só o número de minutos; de 1 minuto a 60 dias. De 1 a 20 ganhadores.
- **Erros comuns:** "Não entendi a duração..."; com `so_clientes:true`, quem nunca comprou recebe "Esse sorteio é só para quem já comprou na loja."

### /sorteio encerrar

Encerra agora e sorteia.

{{params /sorteio encerrar}}

- **Erros comuns:** "Esse sorteio já tinha acabado."

### /sorteio sortear-de-novo

Sorteia outros ganhadores de um sorteio encerrado, sem repetir quem já ganhou.

{{params /sorteio sortear-de-novo}}

- **Erros comuns:** "Só dá pra sortear de novo depois que o sorteio acaba."

## 3.7 Segurança: /seguranca (Nyx)

Todos exigem **administrador** do servidor (permissão Administrador ou o cargo de admin configurado).

### /seguranca ver

Mostra a situação de tudo: verificação (canal, cargo, painel, idade mínima, limite de ataque, trancada ou não), números (verificados, barrados, erros), boas-vindas, anti-spam, registro, proteção contra nuke e cópias. Aponta problemas: permissões que faltam, cargo da Nyx abaixo do cargo de verificado, canais que ainda aparecem para quem não se verificou e o canal de boas-vindas escondido de quem já se verificou (só o canal de verificação deve sumir).

{{params /seguranca ver}}

### /seguranca instalar

Instala a segurança em um clique: cria o cargo **Verificado**, a categoria **👋 Entrada** com `#verificacao` e `#boas-vindas`, o canal privado `#logs-seguranca`, e publica o painel de verificação. Com `esconder_canais:true`, também esconde os outros canais de quem ainda não se verificou.

{{params /seguranca instalar}}

- **Depois:** deixe o cargo da Nyx acima do Verificado e teste com uma conta secundária.
- **Boas-vindas para todos:** se o canal de boas-vindas (ou a categoria dele) estiver escondido de quem tem o cargo de verificado, o `/seguranca instalar` tira essa restrição. Só o canal de verificação some depois da verificação.
- **Atenção:** `esconder_canais:true` muda as permissões dos canais do servidor.

### /seguranca configurar

Ajusta a verificação: canal, cargo de verificado, canal de avisos da equipe, idade mínima da conta e limite de verificações por minuto que tranca tudo.

{{params /seguranca configurar}}

- **Exemplo:** `/seguranca configurar canal:#verificacao cargo:@Verificado idade_minima_dias:7 limite_ataque:15`.
- **Erros comuns:** @everyone e cargos de integração não podem ser o cargo de verificado; o canal de avisos não pode ser visível para todos.

### /seguranca boasvindas

Liga as boas-vindas com imagem (foto e nome de quem chega), o aviso "fulano chegou" no canal geral depois da verificação e, se quiser, o aviso de saída.

{{params /seguranca boasvindas}}

- **Exemplo:** `/seguranca boasvindas canal:#boas-vindas geral:#geral mensagem:Leia as regras em #regras saida:true` · testar: `testar:true`.

### /seguranca automod

Liga e ajusta o anti-spam.

{{params /seguranca automod}}

- **Padrões:** bloqueia convites de outros servidores; golpes e flood ligados; menções em massa a partir de 5; castigo de 10 minutos; 3 avisos viram castigo.
- **Exceções:** `liberar_cargo:@Parceiro` e `liberar_canal:#parcerias`; `tirar_cargo:` e `tirar_canal:` desfazem. A equipe nunca é moderada.
- **Depende de:** Message Content Intent ligada no Developer Portal; permissões Gerenciar mensagens e Castigar membros.

### /seguranca registro

Liga o registro do servidor num canal privado: mensagens apagadas e editadas, entradas e saídas (com aviso de conta nova), cargos e apelidos alterados, castigos e banimentos.

{{params /seguranca registro}}

- **Erros comuns:** o canal não pode ser visível para todos.
- **Depende de:** Message Content Intent (mensagens) e Server Members Intent (entradas, saídas e cargos). Sem elas, o bot avisa o que não vai aparecer.

### /seguranca antinuke

Liga a proteção contra nuke e ajusta quantas ações destrutivas em 1 minuto disparam a proteção. Ao ligar, faz a primeira cópia de segurança se ainda não houver.

{{params /seguranca antinuke}}

- **Depende de:** a Nyx precisa de Ver registro de auditoria, Gerenciar cargos, Castigar membros e Expulsar membros, e o cargo dela no topo da lista.

### /seguranca backup

Sem opções: faz uma cópia de segurança agora (cargos, canais com permissões e quem tem cada cargo). Com `restaurar:true`: mostra o que sumiu desde a última cópia, com o botão para recriar **só o que falta** (devolvendo os cargos a quem tinha).

{{params /seguranca backup}}

- **Erros comuns:** "Ainda não há cópia de segurança. Rode /seguranca backup para criar uma."

### /seguranca cargos

Abre o formulário de um **painel de cargos por botão** (título, descrição e até 25 cargos) e publica no canal escolhido. Cada membro clica para pegar ou tirar o cargo.

{{params /seguranca cargos}}

### /seguranca publicar

Publica (ou atualiza) o painel de verificação no canal de verificação.

{{params /seguranca publicar}}

### /seguranca trancar

Pausa a verificação (ninguém novo entra), por alguns minutos ou até destrancar. Útil durante um ataque.

{{params /seguranca trancar}}

### /seguranca destrancar

Reabre a verificação.

{{params /seguranca destrancar}}

## 3.8 Moderação: /moderar (Nyx)

Cada ação exige a permissão do Discord correspondente (abaixo). Quem recebe é avisado por mensagem privada e tudo fica no canal da equipe e no histórico. Ninguém pode punir a si mesmo, o dono do servidor, a própria Nyx ou alguém com cargo igual ou acima do seu, e o cargo da Nyx precisa estar acima do alvo.

### /moderar avisar

Dá um aviso. No limite de avisos (padrão 3 em 30 dias), vira 1 hora de castigo automático.

{{params /moderar avisar}}

- **Permissão:** Castigar membros.

### /moderar castigo

Silencia o membro por um tempo (até 28 dias).

{{params /moderar castigo}}

- **Permissão:** Castigar membros. O Discord não deixa colocar administradores de castigo.

### /moderar tirar-castigo

Tira o castigo antes da hora.

{{params /moderar tirar-castigo}}

- **Permissão:** Castigar membros.

### /moderar expulsar

Tira o membro do servidor (ele pode voltar com um convite).

{{params /moderar expulsar}}

- **Permissão:** Expulsar membros.

### /moderar banir

Bane do servidor, opcionalmente apagando as mensagens dos últimos dias (0 a 7).

{{params /moderar banir}}

- **Permissão:** Banir membros.

### /moderar desbanir

Tira o banimento pelo ID do Discord.

{{params /moderar desbanir}}

- **Permissão:** Banir membros.
- **Erros comuns:** "ID inválido. Copie o ID da pessoa (só números)."; "Essa pessoa não está banida."

### /moderar limpar

Apaga as últimas mensagens do canal (1 a 100), opcionalmente só de um membro.

{{params /moderar limpar}}

- **Permissão:** Gerenciar mensagens.
- **Limite do Discord:** mensagens com mais de 14 dias não podem ser apagadas em massa (o bot avisa quantas sobraram).

### /moderar historico

Mostra os avisos, castigos e punições de um membro.

{{params /moderar historico}}

- **Permissão:** Castigar membros.

## 3.9 Botões, menus e formulários

Quase tudo no Kernyx também pode ser feito por botões. Esta seção lista os principais, tela por tela. A lista técnica completa (com os identificadores internos) está no Apêndice A.

### Painel da loja e vitrine

| Botão ou menu | O que faz |
|---|---|
| Ver produtos | Abre as categorias |
| Menu de categoria / produto | Abre a categoria ou o produto escolhido |
| Buscar · Nova busca | Formulário de busca por nome ou descrição (na tela de categorias e nos resultados) |
| Comprar agora | Põe 1 unidade no carrinho e abre a confirmação |
| Adicionar ao carrinho · Quantidade | Põe no carrinho / escolhe a quantidade (1 a 10) |
| Escolha a opção | Menu das variações (ex.: 30, 90 ou 365 dias) |
| Me avisa quando voltar | Liga ou desliga o aviso de reposição de um produto esgotado |
| Carrinho · Meus pedidos · Suporte | Atalhos |

### Carrinho e checkout

| Botão | O que faz |
|---|---|
| ➕ / ➖ / Remover / Esvaziar | Mudam os itens |
| Cupom / Tirar cupom | Aplica ou remove um cupom (formulário) |
| Finalizar compra | Abre a confirmação (com o aviso de prazo, se for plano da loja oficial) |
| Confirmar e pagar com PIX | Cria o pedido, reserva o estoque e mostra o PIX |
| Fechar agora | No canal de compra: fecha o canal (o histórico vai para os logs) |

### Pedido (cliente)

| Botão | O que faz |
|---|---|
| Já paguei | Formulário com o nome do pagador e o comprovante (opcional) |
| Verificar pagamento | No Mercado Pago: confere a cobrança na hora |
| Copia e cola | Mostra o código PIX para copiar |
| Cancelar pedido | Só enquanto aguarda pagamento |
| Ver entrega | Mostra de novo o que foi entregue |
| Preciso de ajuda | Abre um ticket ligado ao pedido |

### Pedido e conferência (equipe)

| Botão | O que faz |
|---|---|
| Confirmar pagamento | Marca como pago e entrega o que for automático |
| Recusar | Pede confirmação; o pedido falha e o estoque volta |
| Marcar como entregue | Para entregas manuais |
| Reenviar entrega | Manda de novo a entrega ao cliente |
| Reembolsar | Formulário com motivo e "devolver ao estoque" |
| Recuperar (cliente pagou) | Para pedidos expirados, recusados ou cancelados |
| Conferir no Mercado Pago | Consulta a cobrança na API |
| Ficha do cliente | Abre a ficha, com bloquear e desbloquear |
| Ativação | Na central: abre a ativação do plano (capítulo 7) |

### Cartão do produto (administração)

| Botão | O que faz |
|---|---|
| Editar | Nome, preço e categoria |
| Ativar / Desativar | Mostra ou esconde da loja (confere se está tudo pronto) |
| Estoque / Adicionar chaves | Contador ou chaves (texto ou arquivo .txt) |
| Descrição | Texto longo |
| 🖼️ Foto | Envia a foto do celular ou PC, ou um link |
| Conteúdo / Arquivo / Cargo | O que o cliente recebe (conforme a entrega) |
| Anunciar | Publica num canal, com ou sem marcar o servidor |
| Variações | Liga outros produtos da categoria como opções |
| Remover | Pede confirmação e arquiva |

### Pagamentos (/config pagamentos)

| Botão | O que faz |
|---|---|
| Configurar PIX | Formulário da chave PIX, com QR de teste de R$ 1,00 |
| Conectar Mercado Pago / Conectar outra conta | Link de 15 minutos para autorizar no Mercado Pago |
| Testar conexão | Cria e cancela um PIX de R$ 1,00 (ninguém é cobrado) |
| Usar Mercado Pago / Voltar ao PIX manual | Troca a forma de receber |
| Desconectar | Pede confirmação e desliga a conta |
| Atualizar | Recarrega a tela |

### Ativações de planos (central, equipe)

| Botão ou menu | O que faz |
|---|---|
| Ativações de planos (no /painel) | Fila das ativações em aberto, atrasadas primeiro |
| Abrir ativação | Nos alertas do canal de logs |
| Em processamento / Pronto para entrega / Ativado (entregue) | Muda a etapa e avisa o cliente |
| Reabrir (ativado por engano) | Volta para Em processamento |
| Observação | Nota interna da equipe |
| Ver pedido · Fila de ativações · Ticket #… | Atalhos |

### Tickets, avaliações, sorteios, verificação e cargos

| Botão | O que faz |
|---|---|
| Assumir · Fechar · Confirmar fechamento | Atendimento do ticket (capítulo 6) |
| ⭐ 1 a 5 | Avaliação (abre o formulário de comentário) |
| Ocultar avaliação | No canal de logs: some do canal e das médias |
| Participar | Entra ou sai de um sorteio |
| Verificar-me · Digitar código · Outra imagem | Verificação da Nyx |
| Botão de cargo | Pega ou tira o cargo de um painel de cargos |
| Ver o que sumiu · Restaurar agora | No alerta de nuke ou em `/seguranca backup restaurar:true` |

## 3.10 Resumo de todos os comandos

Tabelas geradas do código, com a descrição que aparece no Discord.

### Kex

{{resumo-comandos kex}}

### Nyx

{{resumo-comandos nyx}}
