# Arquitetura do Kernyx

Situação em 14/10/2026 (commit desta documentação). Para as regras de quem mexe no código, ver
[`docs/diretrizes/11-diretrizes-tecnicas.md`](../diretrizes/11-diretrizes-tecnicas.md).

## 1. Visão geral

Um único código gera vários processos. Cada processo é **um bot** (ou o site), com o próprio arquivo de configuração:

```mermaid
flowchart LR
  subgraph VPS["Servidor (PM2)"]
    K["loja-bot<br/>Kex da central<br/>.env · TENANT_ID=kernyx"]
    N["nyx<br/>Nyx da central<br/>.env.nyx"]
    W["kernyx-web<br/>site (127.0.0.1)"]
    P["kernyx-painel<br/>painel web (127.0.0.1:8090)"]
    C1["loja-&lt;cliente&gt; / nyx-&lt;cliente&gt;<br/>clients/&lt;id&gt;/.env"]
  end
  DB[("PostgreSQL<br/>schema da central + cliente_&lt;id&gt; por cliente")]
  D["Discord (gateway + REST)"]
  MP["Mercado Pago (opcional)"]
  CF["Cloudflare Pages<br/>kernyxbot.com.br (site estático)"]
  K & N & C1 <--> D
  K & N & C1 & W --> DB
  W <-- "webhook + OAuth" --> MP
  K -. "licenças, monitor, ficha das lojas (tenantDb)" .-> DB
  P -- "lê as lojas; grava só na fila (dashboard_commands)" --> DB
  P -- "quem é da equipe (REST, token do bot da loja)" --> D
```

| Processo | Configuração | O que faz |
|---|---|---|
| `loja-bot` | `.env` (`MODULES=loja`, `TENANT_ID=kernyx`) | Kex da **central**: vende os planos, ativações, licenças dos clientes, monitor dos bots, ficha/suspensão das lojas |
| `nyx` | `.env.nyx` (`MODULES=seguranca`) | Nyx do servidor do Kernyx |
| `kernyx-web` | `.env` (só com `PUBLIC_URL`) | site: `/saude`, conexão do Mercado Pago (OAuth) e avisos (webhook) |
| `kernyx-painel` | `.env` (só com `PAINEL_URL` e `DISCORD_CLIENT_SECRET`) | painel web dos lojistas e do operador (seção 8) |
| `loja-<id>` / `nyx-<id>` | `clients/<id>/.env` e `.env.nyx` | bots de cada cliente (um app do Discord por cliente, com nome e foto da loja) |

## 2. Camadas do código

| Pasta | Papel |
|---|---|
| `src/config` | lê e valida a configuração (zod); nunca imprime valores; `TENANT_ID=kernyx` precisa ser explícito para ser central |
| `src/database` | Prisma 7 com `@prisma/adapter-pg`; `?schema=` escolhe o schema (search_path); pool de até 5 conexões por processo, `statement_timeout` de 60 s |
| `src/modules/*` | regras de negócio, sem Discord: pedidos, pagamentos, estoque, cupons, cargos com prazo, licenças, ativações, clientes (tenants), backups |
| `src/discord/*` | eventos, rotas dos botões (`interactions/router.ts`), telas puras (`ui/`), telas que consultam o banco (`screens/`), rotinas (`jobs/`) |
| `src/web/*` | site HTTP (Node `http`), atrás de proxy com HTTPS |
| `src/scripts/*` | ferramentas de terminal: `cliente` (clientes), `backup`, `commands:deploy`, `como-funciona`, `manual` |
| `tests/` | testes rápidos; `tests/integration` com banco em schema de teste; Discord simulado em `tests/fixtures/fake-discord.ts` |

## 3. Dados

- **Um PostgreSQL**. A central usa o schema padrão; cada cliente tem `cliente_<id>`. O Kex e a Nyx do mesmo cliente dividem o schema. Testes usam `loja_test*` (nunca entram no backup).
- **Configurações** na tabela `settings` (cache de 15 s por processo). Valores sensíveis (tokens do Mercado Pago) cifrados com AES-256-GCM a partir da `SECRET_KEY`.
- **Migrações** só aditivas (`prisma/migrations`): o código antigo roda no banco novo, o que permite voltar versão sem desfazer migração.

## 4. Fluxos principais

1. **Compra (PIX manual, padrão):** botão → `checkoutCart` cria o pedido numa transação e reserva o estoque → QR/copia-e-cola estático na chave do lojista → comprador clica "Já paguei" → a equipe confere no banco e confirma (ninguém decide o próprio pedido) → entrega por DM e no canal de carrinho → pedido de avaliação.
2. **Mercado Pago (opcional, só testado em simulação):** cobrança própria por pedido (chave de idempotência) → aviso chega ao site, que confere a assinatura (`x-signature` + horário recente), grava em `webhook_events` e avisa os bots por `pg_notify` → o bot confere **na API** com a conta da própria loja (pedido, valor, moeda) → entrega. Uma conferência a cada 30 s cobre avisos perdidos.
3. **Central:** a cada 5 min lê `clients/*`, calcula a licença de cada cliente a partir dos cargos de plano comprados na loja oficial e grava na loja do cliente (`tenantDb`); lê o sinal de vida de cada bot e avisa quem parou; a cada hora calcula sinais de risco das lojas. Os bots dos clientes nunca leem a central.
4. **Backup:** cada Kex faz `pg_dump` diário do próprio schema (a central exclui testes e clientes), guarda 14, e manda uma cópia cifrada para o canal privado `#backups` (limite de 10 MB do Discord).

## 5. Garantias de execução

- **Uma cópia por bot:** trava no banco (advisory lock); a segunda cópia sai.
- **Pedidos e estoque:** transições com `updateMany` condicionado ao status de origem; chaves com `FOR UPDATE SKIP LOCKED`; nada é entregue ou reembolsado duas vezes.
- **Discord instável:** só vale como "apagado" quando o Discord diz que não existe (`src/discord/discord-errors.ts`); falha passageira tenta de novo na próxima rodada.
- **Rotinas:** `setInterval` sem sobreposição; rodada travada avisa no log; estado no banco (prazos, sorteios, cargos, canais), então tudo é retomado depois de uma queda.
- **Desligamento:** para as rotinas, espera os cliques em andamento (até 8 s), fecha Discord, conexões dos clientes, trava e banco. PM2 dá 10 s.
- **Saúde:** sinal de vida a cada minuto só com todas as conexões (shards) com o Discord prontas — o `client.isReady()` do discord.js não volta a falso quando a conexão cai, então não basta; token trocado ou intent desligada aparecem como "parado". `/saude` do site responde 503 quando o sinal mais recente de algum bot da central tem mais de 5 min (para monitor externo); registro de um aplicativo antigo não conta.

## 6. Pontos únicos de falha (conhecidos)

- **A central:** licenças e monitor. Se parar, os clientes continuam com a última licença gravada (renovações não chegam).
- **O PostgreSQL:** um só para tudo (backups diários; restauração documentada em IMPLANTACAO.md).
- **A máquina:** hoje é o PC do dono (os bots caem quando o app fecha). Em produção: VPS com PM2.
- **O IP:** todos os bots saem do mesmo IP; um bloqueio do Discord por requisições inválidas derruba todos.

## 7. Capacidade (estimativa, não medida)

Cada bot usa ~150 MB. Central (Kex + Nyx + site) ≈ 0,5 GB. Cada cliente com os dois bots ≈ 0,3 GB. Uma VPS de **4 GB** atende a central e ~8–10 clientes completos com folga para o PostgreSQL; medir com `pm2 monit` e ajustar. Conexões (pior caso, contado em 24/10 na revisão do painel):

| Quem | Conexões |
|---|---|
| Kex de cada loja | até 5 do pool + 1 da trava + 1 da escuta de pagamentos + 1 da escuta da fila do painel = 8 |
| Nyx de cada loja | até 5 + 1 da trava + 1 da fila = 7 |
| Site (`kernyx-web`) | até 5 |
| Central lendo os clientes (monitor dos bots, sinais, licença; e o site no webhook) | até 2 por cliente em cada processo, fechadas depois de 60 s paradas (as rotinas passam por uma loja de cada vez) |
| Painel (`kernyx-painel`) | até 5 da central + 2 por loja aberta, fechadas depois de 10 min sem uso |

Com a central e 10 clientes completos: 150 (clientes) + 15 (central) + 5 (site) + até 40 (central e site lendo os clientes) + até 25 (painel) ≈ **235** no pior caso, que quase nunca acontece de uma vez. Configurar `max_connections` em **250**.

## 8. Painel web (`kernyx-painel`)

Processo separado (`src/painel/`), `node:http` sem dependência nova, HTML montado no servidor (escape
automático) e um JS pequeno. Plano e decisões: `docs/dashboard/PLANO.md`.

- **Login:** OAuth2 do Discord com o app do Kex da central (`identify`, PKCE, `state` de uso único guardado
  como hash). Sessão em `dashboard_sessions` (só o sha256 do cookie), 7 dias.
- **Quem vê cada loja:** o painel pergunta ao Discord, com o token do bot daquela loja, se a pessoa está no
  servidor e é admin ou equipe (mesma regra do bot, `computeStaffAccess`); cache de 5 min, conferência na
  hora para as ações. Operador = IDs em `PAINEL_OPERADORES`, só no painel da central.
- **Leitura:** direto do banco de cada loja (funções dos módulos com o parâmetro `db`), pool próprio de 2
  conexões por loja.
- **Escrita:** nunca direto. O painel grava um comando em `dashboard_commands` (no banco da loja) e avisa por
  `pg_notify('kernyx_dashboard')`; o bot da loja (Kex ou Nyx, conforme o comando) reserva, confere de novo a
  permissão com o membro no servidor, executa as mesmas funções dos botões do Discord e grava o resultado.
  Comando vale 15 min; travado no meio vira "confira antes de tentar de novo" (nunca repete sozinho). A cada
  15 s o bot confere a fila (aviso perdido).
- **Conversas dos tickets:** guardadas ao fechar (`ticket_transcripts`) por 90 dias, apagadas por uma tarefa
  do bot.
