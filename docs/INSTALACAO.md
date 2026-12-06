# Kernyx: instalação, configuração e uso

Guia completo para instalar, configurar e operar os bots. A apresentação do projeto está no [README](../README.md).

> 📘 **Manual oficial completo** (comandos, vendas, pagamentos, planos, arquitetura, instalação e segurança): [docs/manual/Kernyx-Manual.pdf](manual/Kernyx-Manual.pdf).

**Kernyx** é um bot de vendas e segurança para Discord, com dois personagens:

- **Kex** cuida das vendas (**Kernyx Store**, `MODULES=loja`).
- **Nyx** protege o servidor (**Kernyx Guard**, `MODULES=seguranca`).

Eles podem ser **dois bots separados** (recomendado: cada um com a própria foto, comandos e permissões) ou um bot só com os dois módulos. Veja [Dois bots: Kex e Nyx](#dois-bots-kex-e-nyx).

Bot de vendas para Discord: vitrine com busca, carrinho, cupons, pagamento por **PIX com QR code gerado pelo próprio bot**, entrega automática por mensagem privada (texto, link, chave ou arquivo), avaliações, tickets de suporte e painel de estatísticas, mais um **módulo de segurança** (verificação com captcha, bloqueio de contas novas e proteção contra ataques). Tudo no visual novo do Discord (cartões, imagens e botões).

Pode rodar para uma loja só ou para **vários clientes** no mesmo servidor (veja [Vender para vários clientes](#vender-para-vários-clientes)).

---

## Sumário

1. [O que o bot faz](#o-que-o-bot-faz)
2. [Instalação (passo a passo)](#instalação-passo-a-passo)
3. [Configuração no Discord](#configuração-no-discord)
4. [Uso no dia a dia](#uso-no-dia-a-dia)
5. [Comandos](#comandos)
6. [Colocando em produção](#colocando-em-produção)
7. [Backup, Git e atualização](#backup-git-e-atualização)
8. [Vender para vários clientes](#vender-para-vários-clientes)
9. [Testes e qualidade do código](#testes-e-qualidade-do-código)
10. [Solução de problemas](#solução-de-problemas)
11. [Estrutura do código](#estrutura-do-código)
12. [Segurança](#segurança)

---

## O que o bot faz

**Para o cliente**
- 📢 **Anúncios de produtos** em qualquer canal: todo mundo vê a foto e o preço e compra direto pela mensagem.
- 🛍️ Vitrine com categorias, fotos, estoque em tempo real, nota dos produtos e **busca**.
- 💠 **Comprar agora**: um clique coloca o produto no carrinho e abre a confirmação; mais um e o PIX aparece.
- 🛒 Carrinho com ➕/➖, quantidade, remoção e **cupom de desconto**.
- 🧾 **Canal de compra só seu** (opcional): ao clicar em comprar, o bot cria um canal privado (cliente + equipe) onde acontece a compra inteira. Ele some sozinho 1 hora depois da entrega.
- 💠 **PIX na hora**: QR code com o valor exato + "copia e cola", no Discord e também **por mensagem privada** (fica no celular).
- ✅ Botão **Já paguei** com envio do **comprovante** e do nome de quem pagou.
- 📦 Entrega automática por mensagem privada: texto, link, chave única por unidade ou **arquivo**.
- ⏰ Lembrete antes do pedido expirar.
- ⭐ Avaliação de 1 a 5 estrelas depois da entrega, publicada num canal de avaliações.
- 🎫 Tickets de suporte em canal privado, com o histórico enviado ao final.

**Para a equipe**
- 🔎 Aviso no canal de logs a cada pagamento informado (marcando o cargo de suporte), com comprovante e botões **Confirmar** / **Recusar**.
- ⏰ Lembrete se um pagamento ficar parado sem conferência, e encerramento automático depois do limite.
- ♻️ **Recuperar** pedido que expirou ou foi recusado quando o cliente prova que pagou.
- ↩️ **Reembolso** (com ou sem devolução ao estoque) e 📨 **reenvio da entrega**.
- 👤 **Ficha do cliente** (gastos, pedidos, tickets, avaliações) e **bloqueio de compras** para quem age de má-fé.
- 📦 Produtos gerenciados por **botões e formulários**: criar, editar, ativar, estoque, descrição, conteúdo e arquivo.
- 📊 `/painel`: resumo em imagem (faturamento, comparação com o período anterior e gráfico de barras por dia), ticket médio, conversão, mais vendidos, melhores clientes, estoque baixo e pendências.
- ⚠️ Aviso automático de **estoque baixo**.
- 🔒 Tickets parados são avisados e fechados sozinhos.
- 🧾 Com os canais de carrinho, cada venda fica num canal separado: a equipe acompanha cada cliente e o histórico vai para o `#logs-loja` quando o canal fecha.
- 🎨 Visual próprio: ícones da marca (enviados como emojis do bot, sem ocupar espaço do servidor; os emojis comuns conhecidos viram os ícones nos textos, botões e menus) e banner gerado com o nome e a cor da loja.
- 💾 **Backup diário** automático do banco.

**Segurança do servidor (módulo `seguranca`)**
- 🔐 **Verificação com captcha em imagem**: quem entra só vê os canais depois de digitar o código.
- ⛔ **Contas novas barradas** (ex.: criadas há menos de 7 dias), o golpe mais comum com contas falsas.
- 🚨 **Anti-ataque**: muitas verificações em 1 minuto trancam a verificação por 10 minutos e avisam a equipe.
- 📊 `/seguranca ver` mostra os números e confere a configuração (cargos, permissões e canais abertos).

### Como funciona o pagamento PIX

```
Cliente finaliza ─► QR code PIX (no Discord e por DM) ─► paga no banco ─► "Já paguei" (+ comprovante)
                                                                                │
               equipe recebe aviso no #logs com o comprovante e é marcada ◄─────┘
                          │
        ✅ Confirmar ──► estoque baixado + entrega por DM + pedido de avaliação
        ✖️ Recusar  ──► pedido falha, estoque volta, cliente avisado (dá para ♻️ recuperar depois)
```

- O QR code segue o padrão oficial do Banco Central (BR Code) e já vem com o valor e o código do pedido.
- O bot **não acessa a sua conta bancária**: quem confirma que o dinheiro entrou é a equipe, no app do banco.
- Pedidos não pagos no prazo expiram sozinhos e o estoque volta. Depois do "Já paguei" o pedido não expira, mas a equipe é lembrada e, depois do limite configurado, o pedido é encerrado (e pode ser recuperado se o cliente pagou).

---

## Instalação (passo a passo)

### 1. Requisitos

| Programa | Versão | Onde baixar |
|---|---|---|
| Node.js | 22 ou mais novo (testado com a 24) | https://nodejs.org |
| PostgreSQL | 16 ou mais novo | https://www.postgresql.org/download |
| Git (recomendado) | qualquer | https://git-scm.com |

### 2. Criar o banco de dados

Abra o **SQL Shell (psql)** (ou o pgAdmin) com o usuário `postgres` e rode:

```sql
CREATE USER lojabot WITH PASSWORD 'troque-esta-senha';
CREATE DATABASE lojabot OWNER lojabot;
```

### 3. Criar o bot no Discord

1. Acesse https://discord.com/developers/applications → **New Application**.
2. Aba **Bot** → **Reset Token** → copie o token (ele só aparece uma vez).
3. Ainda na aba **Bot**, em *Privileged Gateway Intents*, ative **Message Content Intent** (opcional: sem isso o histórico dos tickets sai sem o texto das mensagens).
4. Aba **General Information** → copie o **Application ID**.
5. Convide o bot (troque `SEU_APPLICATION_ID`):

   ```
   https://discord.com/oauth2/authorize?client_id=SEU_APPLICATION_ID&scope=bot+applications.commands&permissions=268692496
   ```

   Permissões incluídas: ver canais, enviar mensagens, gerenciar canais (tickets), gerenciar cargos (verificação), gerenciar mensagens, inserir links, anexar arquivos, ver histórico e mencionar cargos (para avisar o suporte).

6. No Discord, ative o **Modo desenvolvedor** (Configurações → Avançado) e copie o ID do servidor (botão direito no servidor → **Copiar ID do servidor**).

### 4. Instalar o projeto

```bash
npm install
```

Copie `.env.example` para `.env` e preencha:

| Variável | O que colocar |
|---|---|
| `DISCORD_TOKEN` | Token do bot (passo 3.2) |
| `DISCORD_CLIENT_ID` | Application ID (passo 3.4) |
| `DISCORD_GUILD_ID` | ID do servidor (passo 3.6) |
| `DATABASE_URL` | `postgresql://lojabot:SENHA@localhost:5432/lojabot` |
| `MODULES` | `loja,seguranca` (padrão, um bot só), `loja` (Kex) ou `seguranca` (Nyx) |
| `PIX_KEY` | Opcional: sua chave PIX (recomendado: chave aleatória). O dono da loja também pode configurar a chave no Discord, em `/config pagamentos` → **Configurar PIX** |
| `PIX_MERCHANT_NAME` | Nome de quem recebe (até 25 letras) |
| `PIX_MERCHANT_CITY` | Cidade de quem recebe (até 15 letras) |
| `BACKUP_ENABLED`, `BACKUP_DIR`, `BACKUP_KEEP` | Backup diário (opcional; já vem ligado) |
| `BACKUP_WEBHOOK_URL` | Opcional: webhook de um canal privado que recebe uma cópia criptografada de cada backup (precisa da `SECRET_KEY`). Veja [Backup do banco](#backup-do-banco) |

### 5. Criar as tabelas e ligar

```bash
npm run db:deploy
```

```bash
npm run dev
```

Você deve ver `🗄️ Banco de dados conectado.`, `✅ Bot online como ...` e `🏠 Conectado ao servidor "..."`. O bot registra os comandos sozinho ao ligar (só quando a lista muda) e ao entrar no servidor; quando entra, manda ao dono do servidor uma mensagem com os primeiros passos. Se os comandos não aparecerem, `npm run commands:deploy` registra na hora e mostra o erro.

---

## Configuração no Discord

Crie os canais e rode, nesta ordem:

| Passo | Comando |
|---|---|
| 1. Canal público da loja, canal **privado** de logs e canal público de avaliações | `/config canais loja:#loja logs:#logs-loja avaliacoes:#avaliacoes` |
| 2. Cargos da equipe (o suporte é marcado nos avisos) | `/config cargos admin:@Admin suporte:@Suporte` |
| 3. Categoria dos tickets e fechamento automático | `/config tickets categoria:Tickets inatividade_horas:48` |
| 3b. (Opcional) Um canal de compra por cliente | `/config carrinhos categoria:Carrinhos` |
| 4. Prazos: pagar, lembrete, alerta à equipe e limite da conferência | `/config pedidos expiracao:180 aviso:30 alerta_conferencia:30 limite_conferencia:48` |
| 5. Título, descrição, cor e banner da loja | `/config mensagens` |
| 6. Publicar o painel no canal da loja | `/config publicar-loja` |

`/config ver` mostra tudo e avisa sobre problemas (por exemplo, canal de logs visível para todos).

> 🔒 O canal de logs precisa ser **privado**: lá aparecem nomes de pagadores e comprovantes. O bot recusa um canal de logs que o @everyone consegue ver.

### Verificação de membros (módulo segurança)

1. Crie um cargo **Verificado** e um canal **#verificação**.
2. Deixe o **#verificação visível para todos** e os **outros canais visíveis só para o cargo Verificado** (tire o "Ver canal" do @everyone).
3. Em Configurações → Cargos, arraste o **cargo do bot para cima** do cargo Verificado.
4. Rode:

```
/seguranca configurar canal:#verificação cargo:@Verificado idade_minima_dias:7 limite_ataque:15
/seguranca publicar
/seguranca ver
```

O `/seguranca ver` aponta o que falta (permissão, posição do cargo, canais que ainda aparecem para quem não se verificou). Durante um ataque, `/seguranca trancar` pausa as verificações; `/seguranca destrancar` reabre.

### Anti-spam e moderação (Nyx)

Ligue com `/seguranca automod ligar:true`. A Nyx apaga e avisa no canal (o aviso some em 8 segundos):

| O quê | Padrão | Como mudar |
|---|---|---|
| Convites de outros servidores | apaga | `links:` bloquear só convites, bloquear qualquer link ou liberar |
| Golpes (sites falsos de Discord/Steam, "Nitro grátis") | apaga e dá castigo | `golpes:false` desliga |
| Flood (6 mensagens em 5 s ou a mesma 3 vezes) | apaga a rajada e dá castigo | `flood:false` desliga |
| Menções em massa | 5 ou mais: apaga e dá castigo | `mencoes:` (0 desliga) |
| Castigo | 10 minutos | `castigo_minutos:` (0 = só apaga) |

- **Parcerias:** `liberar_cargo:@Parceiro` deixa esse cargo mandar links e convites; `liberar_canal:#parcerias` libera no canal (e nos tópicos dele). `tirar_cargo:` e `tirar_canal:` desfazem.
- A equipe (admin, suporte e quem pode gerenciar mensagens) nunca é moderada.
- Precisa da **Message Content Intent** ligada no Developer Portal (aba Bot).

Comandos da equipe, `/moderar`: `avisar`, `castigo`, `tirar-castigo`, `expulsar`, `banir`, `desbanir`, `limpar` (até 100 mensagens, opcionalmente de um membro) e `historico`. Cada um exige a permissão do Discord correspondente. Com 3 avisos em 30 dias o membro fica 1 hora de castigo sozinho (`/seguranca automod avisos_para_castigo:`). Quem recebe a ação é avisado por mensagem privada, e tudo fica no canal da equipe.

### Registro do servidor e proteção contra "nuke" (Nyx)

- `/seguranca registro canal:#registro` (canal **privado**): mensagens apagadas e editadas, entradas e saídas (com aviso de conta nova), cargos e apelidos alterados, castigos e banimentos.
- `/seguranca antinuke ligar:true`: se alguém fizer 3 ações destrutivas (apagar canal ou cargo, banir, expulsar) em 1 minuto, a Nyx tira os cargos dele e dá 24h de castigo (se for um bot, expulsa), e avisa a equipe e o dono do servidor. O dono e os bots da Kernyx nunca são tratados como ataque. O cargo da Nyx precisa ficar no topo da lista de cargos.
- `/seguranca backup` guarda cargos, canais (com permissões) e quem tem cada cargo. A Nyx também faz uma cópia por dia e guarda as 7 últimas.
- `/seguranca backup restaurar:true` (ou o botão do alerta) mostra o que sumiu e recria **só o que falta**, devolvendo os cargos a quem tinha. As configurações dos bots passam a apontar para os canais recriados.

### Cargos por botão (Nyx)

`/seguranca cargos canal:#cargos` abre um formulário: escolha até 25 cargos, um título e um texto. A Nyx publica um painel com um botão por cargo; cada membro clica para pegar e clica de novo para tirar. Cargos com permissões de moderação não podem ser usados, e o cargo da Nyx precisa estar acima deles.

### Dois bots: Kex e Nyx

O mesmo código roda os dois. Cada um tem o próprio aplicativo no Developer Portal e o próprio arquivo de configuração, e os dois usam o mesmo banco.

| | Kex (loja) | Nyx (segurança) |
|---|---|---|
| Arquivo | `.env` com `MODULES=loja` | `.env.nyx` com `MODULES=seguranca` e `BACKUP_ENABLED=false` |
| Ligar (desenvolvimento) | `npm run dev` | `npm run dev:nyx` |
| Registrar comandos na hora (os bots já fazem sozinhos ao ligar) | `npm run commands:deploy` | `npm run commands:deploy:nyx` |
| Comandos | `/loja`, `/config`, `/admin`, `/painel`, `/suporte`, `/ajuda`... | `/seguranca`, `/moderar`, `/ajuda` |
| Permissões no convite | `268692496` | `1100317060246` (cargos, canais, mensagens, castigo, expulsar e banir) |

- O cargo da **Nyx** precisa ficar acima do cargo de verificado, e ela precisa ver o canal de logs.
- Em produção, o PM2 liga os dois sozinho (`nyx` aparece quando existe o `.env.nyx`).
- Para só você poder adicionar os bots: no Developer Portal, em **Bot**, desligue **Public Bot**; em **Installation**, deixe o **Install Link** como **None**. Além disso, cada bot sai sozinho de qualquer servidor que não seja o do `DISCORD_GUILD_ID`.
- As imagens dos personagens ficam em `docs/marca/`.

### Cadastrar produtos

```
/admin categoria criar nome:Planos emoji:💎
/admin produto listar
```

Na lista, clique em **➕ Novo produto**, preencha o formulário e use os botões do cartão do produto para terminar. A foto entra pelo botão **🖼️ Foto**: envie a imagem direto do celular ou do computador (ela fica guardada numa mensagem do `#logs-loja`, que não deve ser apagada) ou cole um link `https://`.

| Entrega | Botão para configurar | O cliente recebe |
|---|---|---|
| Texto | 📨 Conteúdo | O texto, por DM, ao confirmar o pagamento |
| Link | 📨 Conteúdo | O link, por DM |
| Chave/código | 📦 Adicionar chaves (estoque **Itens individuais**): cole uma por linha ou envie um arquivo `.txt` (até 5.000 por vez) | Uma chave diferente por unidade |
| Arquivo | 📎 Arquivo (até 8 MB) | O arquivo, por DM |
| Manual | — | A equipe entrega e clica em **Marcar como entregue** |
| Cargo | 👤 Cargo (escolha o cargo e os dias, ou deixe vazio para sempre) | O cargo no servidor, na hora |

Depois clique em **🟢 Ativar**. O painel da loja se atualiza sozinho em até 30 segundos.

**Cargo com prazo (ex.: VIP 30 dias):**
- Comprar de novo soma os dias ao que falta. Duas unidades de "30 dias" dão 60 dias.
- 3 dias antes de vencer, o cliente recebe um lembrete com o botão **Renovar agora**. No fim do prazo, o cargo sai sozinho e chega um aviso com **Renovar**.
- Reembolso tira os dias daquele pedido (cargo "para sempre" sai na hora).
- O cargo do bot precisa estar **acima** do cargo vendido. Cargos com permissões de moderação ou administração não podem ser vendidos.
- Se o bot não conseguir dar o cargo (ex.: falta permissão), a equipe é avisada e ele tenta de novo a cada 5 minutos.

### Promoção relâmpago e variações

- **Promoção:** `/admin produto promocao produto: preco:14,90 horas:6`. Os anúncios e a loja mostram o preço normal riscado, o desconto e a contagem regressiva; no fim, o preço volta sozinho. `encerrar:true` acaba antes.
- **Variações:** crie os produtos (ex.: "VIP 30 dias", "VIP 90 dias", "VIP 365 dias") na mesma categoria. No cartão do principal, clique em **Variações** e marque os outros. O anúncio e a tela do principal mostram um menu "Escolha a opção", e as variações somem soltas da vitrine.

### Clientes: cargo, ranking, reposição e carrinho esquecido

- `/config cargos cliente:@Cliente`: quem recebe a primeira entrega ganha o cargo.
- `/ranking`: quem mais comprou (30 dias ou desde sempre), por número de compras, sem mostrar valores.
- Produto esgotado ganha o botão **Me avisa quando voltar**. Quando você repõe o estoque, quem pediu recebe uma mensagem com **Comprar agora**.
- Quem deixa itens no carrinho e some recebe um lembrete depois de 2 horas (`/config pedidos lembrete_carrinho:`; 0 desliga).

### Sorteios

`/sorteio criar premio:"Plano VIP" duracao:2d canal:#sorteios ganhadores:1` publica o sorteio com o botão **Participar** (clicar de novo sai) e a contagem regressiva. No fim, o Kex sorteia sozinho e marca os ganhadores. Com `so_clientes:true`, só quem já comprou na loja participa. `/sorteio encerrar` acaba antes e `/sorteio sortear-de-novo` escolhe outro ganhador sem repetir quem já ganhou.

### Anunciar um produto num canal

Para o cliente comprar sem abrir o painel, publique o produto direto num canal (por exemplo, `#planos` ou `#novidades`):

- No cartão do produto, clique em **📢 Anunciar**, escolha o canal e se quer marcar `@here` ou `@everyone`; ou
- use `/admin produto anunciar produto:... canal:#canal`.

O anúncio mostra foto, descrição, preço, estoque e nota, com os botões **💠 Comprar agora**, **Adicionar ao carrinho**, **Quantidade** e **Meu carrinho**. As telas de compra que abrem depois aparecem só para quem clicou.

O anúncio **se atualiza sozinho** (em até 15 segundos) quando o preço, a foto, a descrição ou o estoque mudam. Se o produto esgotar ou for desativado, os botões ficam desligados. Para tirar o anúncio, é só apagar a mensagem. Dá para anunciar o mesmo produto em vários canais.

---

## Uso no dia a dia

### Conferir pagamentos

1. Quando o cliente clica em **Já paguei**, chega uma mensagem no `#logs-loja` marcando o suporte, com valor, nome do pagador e, logo abaixo, o comprovante.
2. Abra o app do banco e procure um PIX com esse valor. A mensagem do PIX é o código do pedido (ex.: `PED-7K3F9Q2M`). **Nunca confirme só pelo comprovante.**
3. **✅ Confirmar pagamento**: o cliente recebe a entrega na hora e, depois, o pedido de avaliação. Se o PIX não entrou, **✖️ Recusar**.
4. Itens com entrega manual: entregue ao cliente e clique em **📦 Marcar como entregue**.

Perdeu alguma mensagem? Use `/painel` → **Conferir pagamentos**, ou `/pedido codigo:PED-...`.

### Pós-venda (pelo pedido, em /pedido ou /painel)

| Situação | O que fazer |
|---|---|
| Cliente pagou depois de o pedido expirar ou ser recusado | **♻️ Recuperar (cliente pagou)**: reserva o estoque de novo e entrega |
| Precisa devolver o dinheiro | **↩️ Reembolsar**: escolha se as unidades voltam ao estoque. A devolução do PIX é feita por você no app do banco |
| Cliente apagou a mensagem da entrega | **📨 Reenviar entrega** |
| Cliente agindo de má-fé (ex.: "Já paguei" falso) | **👤 Ficha do cliente** → **🚫 Bloquear compras** (ele ainda vê a loja e abre tickets) |

A ficha também abre com `/admin cliente ver usuario:@fulano`.

### Cupons

```
/admin cupom criar codigo:BEMVINDO10 tipo:Porcentagem valor:10 validade_dias:30
/admin cupom criar codigo:5OFF tipo:Valor fixo valor:5,00 minimo:30,00 usos:100
/admin cupom listar
/admin cupom status cupom:BEMVINDO10 ativo:False
```

- Por padrão, cada cliente usa o cupom 1 vez (`por_cliente:0` = ilimitado).
- Se o pedido for cancelado, expirar ou for reembolsado, o uso do cupom é devolvido.
- O total nunca fica abaixo de R$ 0,01 (o PIX não aceita cobrança zerada).

### Avaliações

- Depois da entrega, o cliente recebe por DM um pedido de nota (1 a 5 ⭐) com comentário opcional.
- A avaliação é publicada no canal de avaliações e aparece no painel da loja e nos produtos.
- No `#logs-loja` chega uma cópia com o botão **🙈 Ocultar avaliação** (some do canal e das médias).

### Tickets

- O cliente abre pelo botão **🎫 Suporte**, por **Preciso de ajuda** dentro de um pedido ou com `/suporte`.
- O bot cria um canal privado (cliente + equipe), marca o suporte e mostra o pedido relacionado.
- **✋ Assumir** indica quem está atendendo. **🔒 Fechar** salva a conversa em `.txt`, envia ao `#logs-loja` e ao cliente, e apaga o canal.
- Ticket sem mensagens por muito tempo recebe um aviso e é fechado 12 horas depois se ninguém responder.

### Canais de carrinho (opcional)

Ligue com `/config carrinhos categoria:Carrinhos` (crie antes a categoria, escondida do @everyone). O bot precisa de **Gerenciar canais** nela.

- Quando alguém clica em **Comprar agora**, **Adicionar ao carrinho** ou **Carrinho** (com itens), o bot cria `#carrinho-nome`, visível só para a pessoa, o bot e os cargos de admin/suporte.
- A compra inteira acontece lá: carrinho, cupom, PIX, "Já paguei" e a entrega (que também vai por mensagem privada).
- Os botões de compra do canal só funcionam para o dono. A equipe pode conversar no canal e confere os pagamentos no `#logs-loja`, como sempre.
- O canal some sozinho **1 hora depois da entrega** (ou antes, pelo botão **Fechar agora**). Canal parado por 3 horas, sem pedido em andamento, também é apagado.
- Ao fechar, a conversa vai em `.txt` para o `#logs-loja`.
- Para voltar às compras em mensagens só para o cliente: `/config carrinhos desligar:true`.

### Painel

`/painel` mostra faturamento, pedidos pagos, ticket médio, conversão, cupons, nota média, gráfico de vendas, mais vendidos, melhores clientes, estoque baixo e as filas (pagamentos, entregas e tickets). Os botões trocam o período: Hoje, 7 dias, 30 dias ou Tudo.

---

## Comandos

**Todo mundo:** `/ajuda` (cada bot tem o seu: o cliente vê como comprar ou entrar no servidor; a equipe vê os primeiros passos, com o que já está pronto, e os comandos) e `/ping`.

**Clientes (Kex):** `/loja`, `/produtos`, `/comprar`, `/carrinho`, `/meus-pedidos`, `/pedido`, `/suporte`, `/ranking` (e o botão **Verificar-me** do painel de verificação, da Nyx)

**Equipe do Kex:**
- `/painel [periodo]`
- `/config ver | instalar | canais | tickets | carrinhos | cargos | pedidos | mensagens | pagamentos | publicar-loja | remover`
- Só na loja do Kernyx: `/config licencas | clientes`
- `/admin categoria criar | editar | listar | remover`
- `/admin produto criar | editar | status | descricao | conteudo | arquivo | anunciar | promocao | ver | listar | remover`
- `/admin estoque definir | chaves | ver`
- `/admin cupom criar | listar | status | remover`
- `/admin cliente ver`
- `/sorteio criar | encerrar | sortear-de-novo`

**Equipe da Nyx:**
- `/seguranca ver | instalar | configurar | publicar | boasvindas | automod | registro | antinuke | backup | cargos | trancar | destrancar`
- `/moderar avisar | castigo | tirar-castigo | expulsar | banir | desbanir | limpar | historico`

### Comandos do terminal (npm)

| Comando | O que faz |
|---|---|
| `npm install` | Instala as dependências |
| `npm run db:deploy` | Cria/atualiza as tabelas do banco (use também em produção) |
| `npm run db:migrate -- --name NOME` | Cria uma nova migration (só para quem altera o código) |
| `npm run db:backup` | Faz um backup do banco agora (e manda a cópia criptografada, se configurado). No Discord: `/config backup` |
| `npm run cliente -- backup --id loja-do-joao` | Backup na hora do banco de um cliente (`--todos` para todos os ativos) |
| `npm run db:backup -- --abrir ARQUIVO.kbak` | Abre uma cópia baixada do canal de backups (precisa da mesma `SECRET_KEY`) |
| `npm run cliente -- <ação>` | Gerencia clientes no modo vários clientes (veja abaixo) |
| `npm run commands:deploy` | Registra os comandos de barra na hora (o bot já faz isso sozinho ao ligar) |
| `npm run commands:deploy:nyx` | O mesmo, para a Nyx |
| `npm run dev` | Liga o bot em modo desenvolvimento (reinicia ao salvar arquivos) |
| `npm run dev:nyx` | Liga a Nyx em modo desenvolvimento |
| `npm run build` e `npm start` | Compila e liga o bot (produção) |
| `npm run web` | Liga o site do Kernyx (conexão do Mercado Pago e avisos) em modo desenvolvimento |
| `npm run chave` | Gera a `SECRET_KEY` (guarde uma cópia fora do servidor) |
| `npm run check` | Confere tipos, estilo do código e roda todos os testes |
| `npm run ui:check` | Confere todas as telas na API real do Discord (envia e apaga no #logs) |
| `npm run como-funciona` | Atualiza a mensagem do `#como-funciona` do servidor do Kernyx (tudo o que o Kex e a Nyx fazem, planos e como começar) |
| `npm run manual` | Gera o Manual oficial em PDF (`docs/manual/Kernyx-Manual.pdf`) a partir dos capítulos e do código |
| `npm run db:studio` | Abre uma tela no navegador para ver os dados do banco |

---

## Colocando em produção

Em produção o bot precisa ficar ligado 24 horas. As opções mais comuns são uma VPS Linux (Hostinger, Contabo, Oracle Cloud grátis, DigitalOcean...) ou um computador que fica sempre ligado. **Não use `npm run dev` em produção.**

### 1. Preparar

No `.env` do servidor:

```
NODE_ENV=production
```

Em produção os logs saem em JSON (uma linha por evento), o que é melhor para guardar e pesquisar.

```bash
npm ci
```

```bash
npm run db:deploy
```

```bash
npm run build
```

### 2. Manter ligado com PM2 (Linux ou Windows)

```bash
npm install -g pm2
```

```bash
pm2 start ecosystem.config.cjs
```

```bash
pm2 save
```

O PM2 reinicia o bot se ele cair. Comandos úteis: `pm2 logs loja-bot`, `pm2 restart loja-bot` e `pm2 status`.

Para voltar sozinho depois de reiniciar o servidor:
- **Linux:** rode `pm2 startup` e execute o comando que ele mostrar.
- **Windows:** `npm install -g pm2-windows-startup` e depois `pm2-startup install`.

### 3. Alternativa no Linux: systemd

Crie `/etc/systemd/system/loja-bot.service`:

```ini
[Unit]
Description=loja-bot
After=network.target postgresql.service

[Service]
WorkingDirectory=/opt/loja-bot
ExecStart=/usr/bin/node dist/index.js
Restart=always
RestartSec=5
User=lojabot
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl enable --now loja-bot
```

---

## Backup, Git e atualização

### Backup do banco

- **Automático:** com o bot ligado, um backup por dia em `storage/backups` (guarda os 14 mais recentes). Configure com `BACKUP_ENABLED`, `BACKUP_DIR` e `BACKUP_KEEP` no `.env`.
- **Na hora:** `npm run db:backup`.
- O bot acha o `pg_dump` sozinho (inclusive em `C:\Program Files\PostgreSQL\<versão>\bin` no Windows). Se não achar, informe o caminho em `PG_DUMP_PATH`.
- **Cópia fora do computador:** backup no mesmo disco não protege contra defeito no disco. Crie um canal **privado** (ex.: `#backups`), em **Editar canal → Integrações → Webhooks** crie um webhook, copie o link e coloque em `BACKUP_WEBHOOK_URL` no `.env`. A cada backup, uma cópia **criptografada com a `SECRET_KEY`** vai para esse canal (até 10 MB; acima disso o canal recebe um aviso). Se a cópia não chegar (webhook apagado, Discord fora do ar), a central avisa uma vez no canal de logs e tenta de novo a cada hora. No modo vários clientes, `npm run cliente -- atualizar` passa o webhook para todos.
- **Guarde a `SECRET_KEY` fora do servidor** (gerenciador de senhas ou papel): sem ela, as cópias do canal não abrem.

Para restaurar (num banco vazio). Se o backup veio do canal, abra antes:

```bash
npm run db:backup -- --abrir kernyx-loja-AAAA-MM-DD_HH-MM.dump.kbak
```

```bash
pg_restore -U lojabot -d lojabot storage/backups/loja-AAAA-MM-DD_HH-MM.dump
```

### Git e GitHub

O projeto já é um repositório Git. Para guardar uma cópia privada no GitHub:

1. Crie um repositório **privado** em https://github.com/new (sem README).
2. Rode, trocando o endereço:

```bash
git remote add origin https://github.com/SEU-USUARIO/loja-bot.git
```

```bash
git push -u origin main
```

O `.env` (token, senha do banco) **nunca** vai para o Git. No GitHub, a verificação automática (`.github/workflows/ci.yml`) roda os testes a cada envio.

### Atualizar o bot

1. Faça um backup (`npm run db:backup`) e pare o bot.
2. Atualize os arquivos (`git pull`, se usar GitHub), sem apagar o `.env`.
3. Rode `npm ci`, `npm run db:deploy` e `npm run build` (os comandos novos são registrados sozinhos quando o bot liga).
4. Ligue de novo (`pm2 restart loja-bot`).

---

## Vender para vários clientes

Guia para mandar ao cliente: [docs/guia-do-lojista.md](guia-do-lojista.md) (também no site, em `site/guia.html`).

O mesmo código atende vários clientes no mesmo servidor: cada um tem **o próprio bot** (nome e foto da loja dele), **a própria chave PIX** (o dinheiro das vendas cai direto na conta do cliente) e **os próprios dados** (um schema separado no mesmo PostgreSQL), com backups separados.

**Antes:** você cria o aplicativo do bot do cliente no **seu** Developer Portal (passo 3 da instalação), com o nome e a foto da loja dele. O ID do servidor o cliente informa sozinho, pelo botão **Informar meu servidor**, e aparece na tela da ativação.

```bash
npm run cliente -- novo --id loja-do-joao --app APPLICATION_ID --modulos loja --servidor ID_DO_SERVIDOR --nome "Loja do João" --contato "@joao" --mensalidade 29,90 --vencimento 10
```

O comando pede o token na hora, sem mostrar na tela (assim ele não fica no histórico do terminal).

```bash
pm2 reload ecosystem.config.cjs
```

O comando confere o token, cria as tabelas do cliente e guarda a configuração em `clients/loja-do-joao/` (fora do Git, porque tem o token). A chave PIX o próprio cliente configura em `/config pagamentos`. Quando o bot entra no servidor dele, os comandos aparecem sozinhos e o dono recebe os primeiros passos no privado. O plano define os módulos: `--modulos loja` (Kex), `--modulos seguranca` (Nyx) ou, no Kex + Nyx, `--nyx-app APPLICATION_ID_DA_NYX` (dois bots). Sem nenhum dos dois, um bot só faz a loja e a segurança.

Cliente com **loja e segurança em dois bots** (Kex e Nyx): crie os dois aplicativos e acrescente `--nyx-app APPLICATION_ID_DA_NYX` (o token da Nyx também é pedido na hora). O PM2 liga `loja-<id>` e `nyx-<id>`, os dois no mesmo banco do cliente.

| Ação | Comando |
|---|---|
| Ver clientes, vencimentos e receita mensal | `npm run cliente -- lista` |
| Trocar o token de um bot (depois do Reset Token) | `npm run cliente -- token --id loja-do-joao` (`--nyx` para a Nyx; `--principal` para os bots do próprio Kernyx) e `pm2 restart` do bot |
| Depois de atualizar o código | `npm run cliente -- atualizar`, `npm run build` e `pm2 reload ecosystem.config.cjs` |
| Cliente não pagou | `npm run cliente -- pausar --id loja-do-joao` e `pm2 delete loja-loja-do-joao` (e `nyx-loja-do-joao`, se tiver) |
| Voltou a pagar | `npm run cliente -- retomar --id loja-do-joao` e `pm2 reload ecosystem.config.cjs` |
| Encerrar | `npm run cliente -- remover --id loja-do-joao` (os dados ficam guardados até você apagar) |
| Loja vendendo coisa proibida ou aplicando golpe | `/config clientes` → ficha da loja → **Suspender vendas** (não use o `pausar`: ele desliga o bot e quem já pagou perde o acesso ao pedido) |

Cada bot usa por volta de 100 a 150 MB de memória: uma VPS com 2 GB atende uns 10 clientes com folga. Combine com cada cliente o que pode ser vendido na loja dele: lojas que vendem coisas proibidas pelo Discord (contas, Nitro revendido, cheats) podem fazer o Discord banir o bot.

### Vender os planos do Kernyx com o próprio Kex

No servidor do Kernyx, o Kex vende os planos e cuida das licenças dos clientes sozinho:

1. Os cargos **Cliente Kex**, **Cliente Nyx** e **Cliente Kex + Nyx** e os produtos da categoria **Planos** (entrega **Cargo**, 30 dias) já estão criados.
2. Diga ao Kex quais cargos valem como licença (uma vez só): `/config licencas kex:@Cliente Kex nyx:@Cliente Nyx ambos:@Cliente Kex + Nyx`.
3. Ao criar o cliente, informe quem comprou e, se quiser, os dias de teste grátis: `npm run cliente -- novo ... --dono ID_DO_DISCORD --teste 7`.
4. Pronto: quem paga o plano ganha o cargo por 30 dias, recebe o lembrete com **Renovar agora** 3 dias antes e, se não renovar, o cargo sai sozinho. O bot do cliente acompanha (veja "Licenças dos clientes").

Veja todos os clientes e o plano de cada um com `/config clientes`.

### Denúncias e uso indevido das lojas dos clientes

- **Denúncia:** nos bots dos clientes, o comprador vê um link discreto **Denuncie ao Kernyx** (no `/ajuda`, no pedido quando o problema persiste ("Já paguei" ou pago sem entrega há mais de 24 horas, ou pagamento recusado) e nas mensagens de pagamento recusado). No servidor do Kernyx, o ticket tem o assunto **🚨 Denunciar uma loja**, que pede as provas e orienta o comprador a pedir a devolução pelo banco (o PIX foi direto para o vendedor).
- **Ficha da loja:** `/config clientes` → **Abrir a ficha de uma loja**: vendas, pagos sem entrega, "Já paguei" não confirmados, reembolsos, trocas da chave PIX, notas baixas e produtos à venda (os suspeitos marcados). Só lê o banco da loja.
- **Sinais automáticos:** a cada hora a central confere as lojas e avisa no `#logs-loja` (**⚠️ Sinais numa loja de cliente**). Só avisa; nunca suspende.
- **Suspensão:** na ficha, **Suspender vendas** (com motivo). Em até um minuto a loja para de aceitar pedidos novos; os já feitos continuam e quem já pagou recebe; a Nyx mantém só a verificação; o dono recebe o motivo. **Reativar a loja** desfaz. Tudo fica no registro.

As regras de uso aceitável ficam nos termos do site (`site/termos.html`).

### Ativação dos planos: prazo de até 72 horas

Na loja oficial do Kernyx, um plano pago é **ativado pela equipe** (criar o bot do cliente e colocar no servidor dele) em até **72 horas corridas**, contadas da confirmação do pagamento. O sistema acompanha isso sozinho, só na central (`TENANT_ID=kernyx`) e só para produtos cujo cargo é um cargo de licença (`/config licencas`):

- **Antes da compra:** o produto, o anúncio, a confirmação do carrinho, o pedido e a DM do PIX mostram o aviso do prazo.
- **Na confirmação do pagamento:** a ativação nasce com o prazo final (início + 72 h). O cliente recebe o prazo e o próximo passo; o `#logs-loja` recebe **📦 Nova ativação de plano**.
- **Acompanhamento:** `/painel` → **Ativações de planos** mostra as ativações em aberto, o tempo restante e as atrasadas. Na tela da ativação, a equipe muda a etapa (**Em processamento** → **Pronto para entrega** → **Ativado**), anota observações e vê os tickets do cliente e o histórico. O cliente acompanha em **Meus pedidos** e recebe uma mensagem a cada etapa.
- **Alertas:** com 24 h, 12 h e 3 h restantes e logo que o prazo passa (uma vez cada, marcando o suporte). Nada é marcado como ativado nem cancelado sozinho.
- **Reembolso** antes de ativar deixa a ativação como **Cancelada**. O pedido de avaliação de um plano só sai quando ele é ativado.

As regras completas estão nos termos do site (`site/termos.html`).

## Licenças dos clientes

Cada bot de cliente sabe se o plano dele está em dia. A licença vem **só de compras confirmadas** na loja do Kernyx (o cargo do plano) ou do teste grátis marcado por você; nada que o cliente digite muda isso.

| Situação | Kex (loja) | Nyx (segurança) |
|---|---|---|
| Em dia | tudo funciona | tudo funciona |
| Venceu há até 3 dias (tolerância) | tudo funciona, a equipe do cliente é avisada | tudo funciona, a equipe do cliente é avisada |
| Vencido | não aceita **pedidos novos**; pedidos já feitos continuam (pagar, entregar, suporte) | só a **verificação** continua (para não trancar o servidor); anti-spam, boas-vindas, registro e anti-nuke param |

- A central (o Kex do Kernyx) confere a cada 5 minutos e grava a licença no banco de cada cliente. O bot do cliente só lê.
- `npm run cliente -- licenca --id loja-do-joao --dono ID` troca o dono; `--teste 7` dá 7 dias grátis a partir de hoje (`--teste 0` tira).
- Clientes antigos: rode `npm run cliente -- atualizar` para os bots deles ganharem o controle de licença.
- Limite: a licença é por dono. Se a mesma pessoa tiver dois servidores com o mesmo bot, um plano vale para os dois.

## Pagamentos automáticos com o Mercado Pago

Cada loja escolhe em `/config pagamentos` como recebe (a chave do PIX manual também é configurada ali, com um QR de teste para conferir o nome no app do banco; cada pedido guarda o PIX do momento da compra, então trocar a chave não muda pedidos já feitos):

| | PIX manual (padrão) | Mercado Pago (automático) |
|---|---|---|
| Para onde vai o dinheiro | chave PIX da loja | conta do Mercado Pago **da loja** |
| Quem confirma | a equipe, no app do banco | o Kex, direto na API do Mercado Pago |
| Entrega | quando a equipe confirma | segundos depois do PIX cair |
| Taxa | nenhuma | a do Mercado Pago (o Kernyx não cobra nada por venda) |

### Como o dono da loja conecta (sem token nenhum no Discord)

1. `/config pagamentos` → **Conectar Mercado Pago**. O botão abre o site do Kernyx com um link que vale 15 minutos e só serve para aquela loja e aquela pessoa.
2. O site leva ao Mercado Pago, onde ele entra na própria conta e autoriza o Kernyx (OAuth). A senha nunca passa pelo Kernyx.
3. De volta ao Discord: **Testar conexão** (gera um PIX de R$ 1,00 e cancela na hora, sem cobrar) e **Usar Mercado Pago**.

A equipe da loja é avisada no canal de logs sempre que uma conta é conectada. **Desconectar** volta ao PIX manual; pedidos que já esperavam PIX continuam sendo conferidos com a conta antiga até terminarem.

### O que você (Kernyx) precisa fazer uma vez

1. **Hospedagem com domínio e HTTPS.** O Mercado Pago só devolve a autorização e os avisos para um endereço público com HTTPS. Na VPS, um jeito simples é o [Caddy](https://caddyserver.com) (HTTPS automático), com este arquivo `Caddyfile`:
   ```
   kernyx.com.br {
     reverse_proxy 127.0.0.1:8080
   }
   ```
2. **Aplicativo do Kernyx no Mercado Pago**, no [painel de desenvolvedores](https://www.mercadopago.com.br/developers/panel/app) (com a conta do Kernyx):
   - crie uma aplicação de pagamentos online (Checkout Transparente / API Orders);
   - em **URLs de redirecionamento**, coloque `https://SEU_DOMINIO/mp/retorno` e ative o **PKCE**;
   - em **Webhooks** (modo produtivo), coloque `https://SEU_DOMINIO/mp/webhook`, marque os eventos de **Order** e de **Vinculação de aplicações** e copie a **assinatura secreta**;
   - copie o **Client ID** e o **Client Secret** das credenciais de produção.
3. **No `.env` da raiz:** `SECRET_KEY` (gere com `npm run chave` e guarde uma cópia fora da VPS: sem ela os acessos guardados não podem ser lidos), `PUBLIC_URL`, `MP_CLIENT_ID`, `MP_CLIENT_SECRET` e `MP_WEBHOOK_SECRET`. Depois `npm run cliente -- atualizar` copia o necessário para os clientes.
4. `npm run build` e `pm2 reload ecosystem.config.cjs`: com `PUBLIC_URL` preenchido, o PM2 liga também o **kernyx-web**. Confira em `https://SEU_DOMINIO/saude`.

### Como funciona por dentro

- Cada pedido gera uma **cobrança PIX própria** na conta da loja (API Orders), com o número do pedido como referência e uma chave de idempotência: repetir a requisição nunca cobra duas vezes. O QR code e o copia e cola são os dessa cobrança.
- O pedido só vira **pago** quando o Kex consulta a cobrança na API **com o acesso da própria loja** e confere: é desta conta, é deste pedido, o valor é o mesmo e é em reais. Comprovante, clique ou aviso sozinhos nunca confirmam nada.
- Os avisos (webhooks) chegam no site, que confere a assinatura, grava o aviso (repetidos são ignorados) e avisa os bots. Mesmo sem aviso, o Kex confere os pedidos esperando PIX a cada 30 segundos.
- Na hora de vencer, ele confere uma última vez; se não foi pago, cancela a cobrança no Mercado Pago e devolve o estoque. Se o PIX cair depois de expirar, o pedido é recuperado sozinho (ou a equipe é avisada, se o estoque acabou).
- O reembolso devolve o dinheiro pela API antes de marcar o pedido; se o Mercado Pago recusar (ex.: sem saldo), nada muda.
- Cada pedido guarda a conta que gerou a cobrança: trocar de conta não mexe em pedidos antigos.

### Limitações reais

- A conta do lojista precisa ter **chave PIX cadastrada no Mercado Pago**; o Mercado Pago cobra a tarifa dele em cada PIX (confira na conta).
- A API exige um e-mail do pagador; como o comprador do Discord não informa, o Kex usa um endereço do domínio do Kernyx (`pedido-...@SEU_DOMINIO`).
- A autorização vale 180 dias e o Kex renova sozinho. Se o lojista tirar a autorização no Mercado Pago, a loja avisa a equipe e **pausa as compras** no modo Mercado Pago (não cai escondida no PIX manual).
- Reembolso de PIX precisa de saldo na conta e pode ficar "em processamento" por um tempo.
- Os testes automáticos usam um Mercado Pago **simulado**. Antes de vender, faça um teste de ponta a ponta com as **contas de teste** do Mercado Pago (painel de desenvolvedores → Contas de teste).

## Testes e qualidade do código

```bash
npm run check
```

- **Testes rápidos** (`tests/*.test.ts`): PIX, dinheiro, cupons, datas, formulários e **todas as telas** montadas com o máximo de dados (limites do Discord: 40 componentes e 4000 caracteres por mensagem, sem botões repetidos).
- **Testes com banco** (`tests/integration`): compras simultâneas sem vender além do estoque, cupons com limite, pagamento, recuperação, reembolso, arquivos, avaliações, lembretes e prazos. Rodam num schema separado (`loja_test`) e **nunca tocam nos dados da loja**.
- **Todas as funções de ponta a ponta** (`tests/integration/all-features.test.ts`): o bot de verdade num **Discord simulado** (`tests/fixtures/fake-discord.ts`). Um robô (`tests/fixtures/crawler.ts`) usa cada comando com cada escolha e clica em cada botão, menu e formulário que aparece, como dono e como cliente, em 3 rodadas (servidor novo, loja com movimento e Mercado Pago, do zero de novo), com dados certos e errados. Passa também pelas rotinas automáticas com uma "máquina do tempo" (pedidos que expiram, lembretes, cargos que vencem, sorteios), por um ataque ao servidor com restauração e por um pagamento parado. Falha se algo der erro inesperado, ficar sem resposta, mostrar um botão sem função ou um botão que não funciona no privado. Para investigar: `KX_DEBUG=cart: npx vitest run tests/integration/all-features.test.ts` mostra o que cada clique respondeu.
- **Bot no servidor de um cliente** (`tests/integration/client-store.test.ts`): o bot entra no servidor (comandos e primeiros passos ao dono), o dono configura e vende, e a licença em dia, suspensa, vencida e renovada muda o que funciona.
- **Estilo do código:** Biome (`npm run lint`), que também detecta promessas sem tratamento de erro.
- **Telas na API real:** `npm run ui:check` envia cada tela para o `#logs-loja` sem notificar ninguém e apaga em seguida.
- **Mercado Pago simulado** (`tests/fixtures/fake-mercadopago.ts`): cobrança, pagamento aprovado e expirado, aviso duplicado e falso, Mercado Pago fora do ar, valor diferente, cobrança de outra conta, troca de conta, reembolso, licenças e o site (link vencido ou adulterado, state de uso único). Nenhum teste fala com o Mercado Pago de verdade.

---

## Solução de problemas

| Problema | Solução |
|---|---|
| `Configuração inválida no arquivo .env` | O terminal mostra qual variável está faltando ou errada. Compare com o `.env.example`. |
| `Não foi possível conectar ao banco de dados` | Confira se o PostgreSQL está ligado e se usuário, senha e nome do banco no `DATABASE_URL` estão corretos. |
| `Não foi possível entrar no Discord` | Token errado ou trocado. Gere outro em Developer Portal → Bot → Reset Token. |
| Os comandos não aparecem | O bot registra sozinho ao ligar. Se não aparecerem, rode `npm run commands:deploy` (mostra o erro) e confira `DISCORD_GUILD_ID`. Reabra o Discord (Ctrl+R). |
| A foto de um produto sumiu | Alguém apagou a mensagem da foto no `#logs-loja`. Envie de novo pelo botão **🖼️ Foto**. |
| "Este bot só funciona no servidor da loja" | O comando foi usado em outro servidor. Na DM só funcionam os botões das mensagens do próprio bot. |
| Painel antigo continua com o visual velho | Rode `/config publicar-loja`. |
| "Este botão não está mais disponível" | A mensagem é de uma versão antiga do bot. Abra a loja de novo com `/loja`. |
| O ticket não abre | Use `/config tickets` e dê ao bot a permissão **Gerenciar canais** na categoria. |
| O canal de carrinho não é criado | Dê ao bot **Gerenciar canais** na categoria dos carrinhos. Enquanto isso, a compra segue em mensagens só para o cliente e o `#logs-loja` recebe um aviso. |
| Os ícones aparecem como emojis comuns | O bot envia os ícones quando liga. Confira o terminal: se aparecer erro ao enviar os ícones, reinicie o bot. |
| O histórico do ticket vem sem texto | Ative **Message Content Intent** no Developer Portal (aba Bot). |
| O cliente não recebe a DM | Ele fechou as mensagens diretas. Tudo continua em **Meus pedidos → Ver entrega**, e a equipe pode **Reenviar entrega**. |
| O cargo de suporte não é notificado | Dê ao bot a permissão **Mencionar @everyone, @here e todos os cargos**, ou deixe o cargo "mencionável". |
| O backup falha com "pg_dump não encontrado" | Instale as ferramentas do PostgreSQL ou informe `PG_DUMP_PATH` no `.env`. |
| Emojis aparecem estranhos no terminal do Windows | É só a exibição. Rode `chcp 65001` antes de `npm run dev`. |
| O QR code não é aceito pelo banco | Confira `PIX_KEY` (a chave precisa estar cadastrada na sua conta) e use nome/cidade sem caracteres especiais. |

---

## Estrutura do código

```
prisma/schema.prisma      → estrutura do banco de dados
prisma/migrations/        → histórico de mudanças do banco
src/index.ts              → liga o bot
src/config/               → leitura do .env e limites do sistema
src/database/             → conexão com o banco
src/lib/                  → logs, erros, backup e proteção de dados sensíveis
src/utils/                → dinheiro, datas, códigos e textos
src/modules/              → regras de negócio (uma pasta por assunto)
  settings/ users/ customers/ audit/ categories/ products/ stock/ cart/
  orders/      → pedidos, pagamento, entrega, recuperação, reembolso e prazos
  payments/    → gerador do PIX copia e cola (BR Code)
  coupons/     → cupons de desconto
  reviews/     → avaliações
  tickets/     → tickets de suporte
  stats/       → estatísticas do /painel e destaques da loja
  security/    → captcha em imagem e regras da verificação
src/discord/
  commands/               → comandos de barra
  interactions/           → botões, menus e formulários
  screens/                → telas (buscam dados e montam a interface)
  ui/                     → visual: cartões, botões e formulários (v2.ts tem os blocos)
  events/                 → eventos do Discord
  jobs/                   → tarefas automáticas (pedidos, tickets parados, backup)
  tickets.ts              → canais de ticket e histórico
  notify.ts               → DMs e avisos para a equipe
  store-panel.ts          → painel da loja (atualiza sozinho)
  product-posts.ts        → anúncios de produtos nos canais (atualizam sozinhos)
  security.ts             → verificação de membros (captcha, cargo, anti-ataque)
src/scripts/              → registrar comandos, backup manual e gerenciador de clientes
clients/                  → configuração de cada cliente (fora do Git: tem tokens)
tests/                    → testes automáticos (fixtures, integration, live)
```

---

## Segurança

- Segredos ficam apenas no `.env`, que nunca vai para o Git. Se o token vazar, gere outro na hora.
- Preços, estoque, cupons e permissões são sempre conferidos no servidor; o Discord só mostra e coleta.
- Valores em dinheiro são inteiros em centavos.
- Reservas de estoque e usos de cupom usam transações e travas: dois clientes nunca levam a mesma unidade e um cupom nunca passa do limite.
- Conteúdos de entrega (chaves, links, textos, arquivos) só aparecem para o dono do pedido, em DM ou em mensagem que só ele vê. Uma cópia é guardada no pedido: mudar o produto não altera o que quem já comprou recebeu.
- O canal de logs precisa ser privado (o bot confere). Comprovantes e nomes de pagadores são dados pessoais.
- Na DM, só funcionam as ações de cliente; nada da equipe.
- Logs ocultam automaticamente tokens, senhas e conteúdos de entrega.
- A equipe confirma pagamentos com base no extrato do banco. **Nunca confirme só pelo comprovante**, porque comprovantes podem ser falsificados.
- Se o `npm` sugerir `npm audit fix --force`, **não execute**: o `package.json` já corrige os alertas conhecidos de forma segura.
