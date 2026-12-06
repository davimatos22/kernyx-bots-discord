# 9. Instalação e configuração

<div class="summary-box"><p>Passo a passo para quem nunca programou: preparar o computador (ou a hospedagem), criar os bots no Discord, configurar, ligar, colocar em produção e atender clientes novos. Cada comando de terminal aparece num bloco próprio: copie e cole um de cada vez.</p></div>

## 9.1 O que você precisa

| Programa | Versão | Onde baixar |
|---|---|---|
| Node.js | 22 ou mais (recomendado: 24) | https://nodejs.org |
| PostgreSQL | 16 ou mais | https://www.postgresql.org/download |
| Git | qualquer | https://git-scm.com |
| Microsoft Edge ou Google Chrome | atual | Só para gerar este manual em PDF |

## 9.2 Criar o banco de dados

Abra o **SQL Shell (psql)** (ou o pgAdmin) com o usuário `postgres` e rode (troque a senha):

```sql
CREATE USER lojabot WITH PASSWORD 'troque-esta-senha';
CREATE DATABASE lojabot OWNER lojabot;
```

O endereço do banco, que vai no `.env`, fica assim:

```
postgresql://lojabot:troque-esta-senha@localhost:5432/lojabot
```

## 9.3 Criar os bots no Discord

Faça uma vez para o **Kex** e outra para a **Nyx**, em https://discord.com/developers/applications:

1. **New Application**, com o nome do bot. Em **General Information**, copie o **Application ID** (não é segredo).
2. Aba **Bot**: **Reset Token** e copie o token (aparece uma vez; é segredo: nunca mande no chat).
3. Ainda em **Bot**: desligue **Public Bot** (só você adiciona o bot).
4. **Privileged Gateway Intents:**
   - Kex: ligue **Message Content Intent** (opcional: sem ela, o histórico dos tickets sai sem o texto das mensagens).
   - Nyx: ligue **Server Members Intent** (boas-vindas, entradas e saídas) e **Message Content Intent** (anti-spam e mensagens apagadas).
5. Aba **Installation**: deixe o **Install Link** como **None**.
6. Convide cada bot com o link abaixo (troque `APP_ID`; a lista das permissões está no Apêndice A):

```
https://discord.com/oauth2/authorize?client_id=APP_ID&scope=bot+applications.commands&permissions=268692496
```

```
https://discord.com/oauth2/authorize?client_id=APP_ID_DA_NYX&scope=bot+applications.commands&permissions=1100317060246
```

7. No Discord, ligue o **Modo desenvolvedor** (Configurações → Avançado) e copie o ID do servidor (botão direito no servidor → **Copiar ID do servidor**).

## 9.4 Instalar o projeto

Na pasta do projeto:

```bash
npm install
```

Copie `.env.example` para `.env` e preencha. O `.env` é o arquivo do Kex; para a Nyx, crie também um `.env.nyx` (seção 9.7).

### Variáveis de ambiente

{{gerado variaveis}}

Variáveis que não estão no exemplo, porque o próprio sistema preenche:

| Variável | Quem preenche | Para quê |
|---|---|---|
| `TENANT_ID` | `npm run cliente -- novo` | Identifica a loja (`kernyx` = a central) |
| `LICENSE_ENFORCED` | `npm run cliente -- novo` | `true` nos bots de clientes (controle de licença) |
| `PG_DUMP_PATH` | Você, se precisar | Caminho do `pg_dump`, se o bot não achar sozinho |
| `ENV_FILE` | PM2 / scripts | Qual arquivo `.env` usar (ex.: `.env.nyx`) |

### Gerar a SECRET_KEY

A `SECRET_KEY` protege os acessos do Mercado Pago e as cópias dos backups. Gere com:

```bash
npm run chave
```

Cole a linha no `.env` e **guarde uma cópia fora do computador** (gerenciador de senhas ou papel). Sem ela, os acessos guardados e as cópias criptografadas dos backups não podem ser lidos.

## 9.5 Criar as tabelas e ligar

```bash
npm run db:deploy
```

```bash
npm run dev
```

O terminal mostra `🗄️ Banco de dados conectado.`, `✅ Bot online como ...` e `🏠 Conectado ao servidor "..."`. Os comandos se registram sozinhos. Se não aparecerem no Discord: `npm run commands:deploy` (mostra o erro) e reabra o Discord com Ctrl+R.

## 9.6 Configurar no Discord

**Kex:**

1. `/config instalar` (cria canais, categorias e cargos e publica o painel).
2. Dê o cargo **Suporte** a quem atende.
3. `/config pagamentos` → **Configurar PIX** (e confira o nome com o QR de teste).
4. `/admin categoria criar nome:Planos` e `/admin produto listar` → **Novo produto**; foto, conteúdo, estoque; **Ativar**; **Anunciar**.
5. `/ajuda` mostra o que falta.

**Nyx:**

1. `/seguranca instalar esconder_canais:true`.
2. Deixe o cargo da Nyx **acima** do cargo Verificado (e no topo, se for usar a proteção contra nuke).
3. `/seguranca boasvindas canal:#boas-vindas geral:#geral`, `/seguranca automod ligar:true`, `/seguranca registro canal:#registro`, `/seguranca antinuke ligar:true`.
4. `/seguranca ver` aponta o que falta.

## 9.7 Dois bots: Kex e Nyx

| | Kex (loja) | Nyx (segurança) |
|---|---|---|
| Arquivo | `.env` com `MODULES=loja` | `.env.nyx` com `MODULES=seguranca` e `BACKUP_ENABLED=false` |
| Ligar (desenvolvimento) | `npm run dev` | `npm run dev:nyx` |
| Registrar comandos na hora | `npm run commands:deploy` | `npm run commands:deploy:nyx` |

Os dois usam o mesmo `DATABASE_URL`. O backup do banco fica só com o Kex.

## 9.8 Colocar em produção (VPS Linux)

Em produção o bot precisa ficar ligado 24 horas. Uma VPS Linux (Ubuntu) com 4 GB de memória atende a central e cerca de 10 clientes completos.

1. **Instale** Node.js 24, PostgreSQL e Git (com o gerenciador de pacotes da VPS) e crie o banco (seção 9.2).
2. **Copie o projeto** (`git clone` do repositório privado) e crie o `.env` e o `.env.nyx` na VPS. Use `NODE_ENV=production`.
3. **Relógio e fuso:** confira que o relógio está sincronizado (`timedatectl` deve mostrar "System clock synchronized: yes"); os prazos dependem disso.
4. **Prepare e compile:**

```bash
npm ci
```

```bash
npm run db:deploy
```

```bash
npm run build
```

5. **PM2** (mantém os bots ligados e reinicia se caírem):

```bash
npm install -g pm2
```

```bash
pm2 start ecosystem.config.cjs
```

```bash
pm2 save
```

```bash
pm2 startup
```

Rode o comando que o `pm2 startup` mostrar (para ligar sozinho quando a VPS reiniciar). Recomendado:

```bash
pm2 install pm2-logrotate
```

6. **Backup fora da VPS:** crie um canal privado (ex.: `#backups`), um webhook nele (Editar canal → Integrações → Webhooks) e coloque o link em `BACKUP_WEBHOOK_URL`. Todo dia uma cópia criptografada vai para lá.
7. **Monitor externo (quando o site estiver no ar):** cadastre `https://SEU_DOMINIO/saude` num serviço como o UptimeRobot.

Comandos úteis: `pm2 status`, `pm2 logs loja-bot`, `pm2 restart loja-bot`, `pm2 reload ecosystem.config.cjs`.

## 9.9 Atender um cliente novo (equipe do Kernyx)

1. O cliente compra o plano e informa o ID do servidor pelo botão **Informar meu servidor** (a ativação abre sozinha: capítulo 7).
2. Crie os aplicativos no **seu** Developer Portal (seção 9.3), com o nome e a foto da loja dele.
3. Na VPS:

```bash
npm run cliente -- novo --id loja-do-joao --app APP_ID_DO_KEX --modulos loja --servidor ID_DO_SERVIDOR --nome "Loja do João" --dono ID_DO_DONO --mensalidade 29,90 --vencimento 10
```

O comando pede o token sem mostrar na tela. **O plano define os módulos:** Kex → `--modulos loja`; Nyx → `--modulos seguranca`; Kex + Nyx → dois bots, com `--nyx-app APP_ID_DA_NYX` no lugar do `--modulos`. Sem nenhum dos dois, um bot só faz a loja e a segurança, e a parte que o cliente não pagou fica como vencida. Para teste grátis, `--teste 7`. O passo a passo completo, com um montador do comando, está em `docs/guia-de-ativacao/index.html`.

```bash
npm run build
```

```bash
pm2 reload ecosystem.config.cjs
```

4. Mande os convites no ticket. Quando o bot entrar, os comandos aparecem sozinhos e o dono recebe os primeiros passos.

| Quero... | Comando |
|---|---|
| Ver os clientes | `npm run cliente -- lista` (ou `/config clientes`) |
| Dar dias de teste | `npm run cliente -- licenca --id ... --teste 7` |
| Trocar o dono da licença | `npm run cliente -- licenca --id ... --dono NOVO_ID` |
| Trocar o token de um bot | `npm run cliente -- token --id ...` (`--nyx`; `--principal` para os bots do Kernyx) e `pm2 restart` |
| Atualizar todos depois de mudar o código | `npm run cliente -- atualizar`, `npm run build`, `pm2 reload ecosystem.config.cjs` |
| Pausar / retomar | `npm run cliente -- pausar --id ...` / `retomar --id ...` |
| Encerrar | `npm run cliente -- remover --id ...` (os dados ficam; a lista avisa depois de 90 dias) |

## 9.10 Integrações: quando for ligar o Mercado Pago

1. **Domínio e HTTPS:** um domínio apontando para a VPS e o Caddy (HTTPS automático) repassando para `127.0.0.1:8080` (`WEB_PORT`).
2. **Aplicativo do Kernyx** no painel de desenvolvedores do Mercado Pago: endereço de retorno `https://SEU_DOMINIO/mp/retorno` com PKCE; webhook `https://SEU_DOMINIO/mp/webhook` com os eventos de **Order** e de **Vinculação de aplicações**; copie o Client ID, o Client Secret e a assinatura secreta.
3. **No `.env` da central:** `SECRET_KEY`, `PUBLIC_URL`, `MP_CLIENT_ID`, `MP_CLIENT_SECRET`, `MP_WEBHOOK_SECRET`. Depois `npm run cliente -- atualizar` copia o necessário para os clientes.
4. **Teste com contas de teste do Mercado Pago** antes de liberar para as lojas. Não use dinheiro real em testes.

## 9.11 Problemas comuns

| Problema | Solução |
|---|---|
| `Configuração inválida no arquivo .env` | O terminal diz qual variável falta ou está errada. Compare com o `.env.example` |
| `Não foi possível conectar ao banco de dados` | Confira se o PostgreSQL está ligado e o `DATABASE_URL` |
| `Não foi possível entrar no Discord` | Token errado ou trocado: gere outro (Reset Token) |
| Os comandos não aparecem | O bot registra ao ligar; se não aparecerem, `npm run commands:deploy` e Ctrl+R no Discord |
| "Este bot só funciona no servidor da loja" | O comando foi usado em outro servidor |
| O ticket não abre | `/config tickets` e permissão **Gerenciar canais** na categoria |
| O canal de compra não é criado | **Gerenciar canais** na categoria dos carrinhos (enquanto isso, a compra segue em mensagens só do cliente) |
| O cliente não recebe a mensagem privada | Ele fechou as DMs: a entrega fica em **Meus pedidos → Ver entrega** e a equipe pode **Reenviar** |
| O cargo vendido não é dado | O cargo do bot precisa estar acima do cargo vendido (o bot tenta de novo a cada 5 minutos) |
| O suporte não é marcado | Permissão **Mencionar @everyone, @here e todos os cargos** para o bot, ou cargo mencionável |
| A foto de um produto sumiu | Alguém apagou a mensagem da foto no canal de logs: envie de novo pelo botão 🖼️ Foto |
| O backup falha com "pg_dump não encontrado" | Instale as ferramentas do PostgreSQL ou informe `PG_DUMP_PATH` |
| O QR code não é aceito pelo banco | Confira a chave em `/config pagamentos` (e use o QR de teste) |
| Clique responde "já respondido" com frequência | O mesmo bot está ligado duas vezes (terminal e PM2): desligue um |
| Emojis estranhos no terminal do Windows | Só a exibição: rode `chcp 65001` antes |
