# Implantação, monitoramento e volta de versão

Este é o procedimento para colocar o Kernyx em produção numa VPS. **Ainda não foi executado** (hoje os bots rodam no PC do dono) — as etapas foram montadas a partir do que o código e o `ecosystem.config.cjs` fazem, e cada uma diz como conferir.

## 1. Pré-requisitos

| Item | Recomendação |
|---|---|
| Servidor | VPS Linux (Ubuntu 24.04 LTS) com **4 GB de RAM** (central + ~8–10 clientes completos; medir depois) e disco **criptografado** (o banco tem dados de compradores; o Developer Terms do Discord pede criptografia em repouso) |
| Node.js | 24 (o `.nvmrc` diz `24`) |
| PostgreSQL | 16+ com `pg_dump` **da mesma versão do banco ou mais novo** (um `pg_dump` mais antigo recusa o banco: "server version mismatch"; se precisar, aponte `PG_DUMP_PATH` para o certo, ex.: `/usr/lib/postgresql/17/bin/pg_dump`); `max_connections = 200` (cada bot usa até 5 conexões + 2 fixas) |
| PM2 | `npm i -g pm2` + `pm2 install pm2-logrotate` (os logs não crescem sem fim; guardar ~14 dias) |
| Relógio | NTP ligado (prazos e assinatura dos avisos dependem da hora certa) |
| Proxy HTTPS | **Caddy** na frente de `127.0.0.1:WEB_PORT` (site, só com Mercado Pago) e de `127.0.0.1:8090` (painel web, seção 10). O Caddy sobrescreve o `X-Forwarded-For`, o que os limites de requisições precisam |
| Monitor externo | UptimeRobot (grátis) no endereço `https://<seu-site>/saude` a cada 5 min (responde 503 se algum bot da central parar) |

## 2. Primeira instalação

```bash
git clone https://github.com/davimatos22/kernyx-bots-discord.git kernyx && cd kernyx
```

```bash
npm ci
```

Crie `.env` e `.env.nyx` a partir do `.env.example` (nunca pelo Git). A central **precisa** de `TENANT_ID=kernyx` nos dois. Guarde a `SECRET_KEY` também fora da VPS (sem ela, os backups e os acessos do Mercado Pago não abrem).

```bash
chmod 600 .env .env.nyx
```

```bash
npm run db:deploy
```

```bash
npm run build
```

```bash
pm2 start ecosystem.config.cjs && pm2 save && pm2 startup
```

**Conferir:** `pm2 status` (todos `online`), `pm2 logs loja-bot --lines 20` ("Bot online"), e o sinal de vida: `/saude` responde `{"ok":true,...}`.

## 3. Cliente novo

1. No Developer Portal, crie o app do cliente (nome e foto da loja). Na aba **Bot**: ligue **Server Members Intent** e **Message Content Intent** (sem a segunda, o histórico dos tickets sai sem texto). Em **General Information**, preencha a URL dos termos/privacidade (`https://kernyxbot.com.br/termos`) e, na descrição, "Operado pelo Kernyx".
2. `npm run cliente -- novo --id loja-do-joao --app <APP_ID> --servidor <ID_DO_SERVIDOR> --dono <DISCORD_ID> [--nyx-app <APP_ID_NYX>]` (o token é pedido sem aparecer na tela). Cria o schema, as tabelas e o `.env` com permissão 0600.
3. `pm2 reload ecosystem.config.cjs`
4. Mande os convites; ao entrar, o bot registra os comandos e manda os primeiros passos ao dono.

**Conferir:** `npm run cliente -- lista` e, na central, `/config clientes` mostra a loja com o bot "ligado".

## 4. Atualização (deploy)

```bash
git tag pre-$(date +%Y%m%d-%H%M)
```

```bash
npm run db:backup && npm run cliente -- backup --todos
```

```bash
git pull && npm ci
```

```bash
npm run db:deploy && npm run cliente -- atualizar
```

```bash
npm run build && pm2 reload ecosystem.config.cjs
```

- O `build` não gera `dist/` se houver erro de tipo (`noEmitOnError`): se ele falhar, **não** recarregue o PM2.
- O `atualizar` segue nos outros clientes se um falhar e lista quem ficou de fora.
- O PM2 espera até 10 s para cada bot terminar o que estava fazendo (entregas em andamento).

**Conferir:** `pm2 status`, `/saude`, e um `/ping` no servidor do Kernyx.

## 5. Volta de versão (rollback)

As migrações são só aditivas: o código antigo funciona no banco novo.

```bash
git checkout pre-AAAAMMDD-HHMM
```

```bash
npm ci && npm run build && pm2 reload ecosystem.config.cjs
```

Para voltar **dados**, use o backup (seção 6). Depois de resolver, volte para `main` com `git checkout main`.

## 6. Backups e restauração

- **Automático:** cada Kex faz um `pg_dump` por dia do próprio schema (`storage/backups[/<cliente>]`, guarda 14, arquivos 0600) e manda uma cópia **cifrada** para o canal privado `#backups`. A central não inclui os schemas de teste nem os dos clientes. Acima de ~9,5 MB a cópia não cabe no Discord: o bot avisa e ela fica só no servidor — antes disso, configure uma cópia externa (por exemplo, `rclone` para um armazenamento barato).
- **Na hora:** `/config backup` no Discord, `npm run db:backup` (central) ou `npm run cliente -- backup --id X` / `--todos`.
- **Abrir uma cópia baixada do Discord:** `npm run db:backup -- --abrir ARQUIVO.kbak` (precisa da mesma `SECRET_KEY`).

**Restaurar a central** (banco vazio):

```bash
pg_restore --clean --if-exists -d "postgresql://USUARIO:SENHA@localhost:5432/BANCO" storage/backups/loja-AAAA-MM-DD_HH-MM.dump
```

**Restaurar um cliente** (só o schema dele; pare os bots dele antes com `pm2 stop loja-<id> nyx-<id>`):

```bash
psql "postgresql://USUARIO:SENHA@localhost:5432/BANCO" -c "DROP SCHEMA cliente_<id> CASCADE"
```

```bash
pg_restore -d "postgresql://USUARIO:SENHA@localhost:5432/BANCO" -n cliente_<id> storage/backups/<id>/loja-AAAA-MM-DD_HH-MM.dump
```

**Ensaio de restauração:** `npm run backup:ensaio` faz um backup com os mesmos argumentos do bot,
restaura num banco descartável novo (`kernyx_ensaio_restauracao`) com o `pg_restore` acima, compara a
quantidade de linhas de cada tabela e apaga o banco e o arquivo do ensaio. Não mexe no banco de verdade.
Loja de um cliente: `ENV_FILE=clients/<id>/.env npm run backup:ensaio`. Rode uma vez por mês e depois de
cada mudança no banco.

✅ **Ensaiado em 14/10/2026** (PC do dono, central): 31 tabelas e 202 linhas iguais no original e no
restaurado, duas vezes. Ainda falta ensaiar na VPS e com a loja de um cliente (não havia nenhuma no banco).

## 7. Monitoramento e alertas

| O quê | Como |
|---|---|
| Bots da central caíram | UptimeRobot em `/saude` (503 quando um bot parou de dar sinal por 5 min) |
| Bot de cliente caiu | a central avisa no `#logs-loja` |
| Rotina travada | log de erro "A rotina X está travada" (`pm2 logs`) |
| Backup/cópia falhou | aviso no canal de logs da loja |
| Erro inesperado num clique | código `ERR-XXXX` para o cliente; detalhe no log e no registro de auditoria |
| Logs | `pm2 logs NOME`; com `pm2-logrotate`. O conteúdo enviado ao Discord (chaves, arquivos) e tokens de URL **não** vão para o log |

## 8. Segurança da operação

- Segredos só em `.env`, `.env.nyx`, `clients/<id>/.env` (0600, fora do Git). Token vazou: Reset Token no Developer Portal e `npm run cliente -- token --id X` (ou `--principal [--nyx]`).
- Ative a verificação em 2 etapas no Discord, no GitHub, no Cloudflare, no Mercado Pago e no provedor da VPS.
- Acesso SSH só por chave; firewall liberando só 22 (SSH), 80 (o Caddy usa para o certificado) e 443 (site e painel). As portas 8090 (painel) e `WEB_PORT` ficam só na máquina (`127.0.0.1`).
- No servidor do Kernyx, os bots hoje têm **Administrador**; o recomendado é trocar pelas permissões dos convites dos clientes (decisão do dono).

## 9. Site (Cloudflare Pages)

No painel do Cloudflare Pages, projeto **kernyx** → **Criar nova implantação** → enviar a pasta `site/`. Domínio: `kernyxbot.com.br` (falta ligar o `www`).

## 10. Painel web (`painel.kernyxbot.com.br`)

O painel é um processo à parte (`kernyx-painel`), que roda com o `.env` da central e escuta só em
`127.0.0.1:8090`. Ele lê o banco das lojas e manda as ações para o bot de cada loja pela fila
(`dashboard_commands`); por isso o bot da loja precisa estar ligado para as ações acontecerem.

1. **Developer Portal** (app do Kex da central) → **OAuth2**: copie o **Client Secret** (Reset Secret, se
   precisar) e adicione o Redirect `https://painel.kernyxbot.com.br/entrar/retorno`.
2. No `.env` da central (nunca pelo Git):

   ```
   DISCORD_CLIENT_SECRET=<o Client Secret>
   PAINEL_URL=https://painel.kernyxbot.com.br
   PAINEL_OPERADORES=<seu ID do Discord>
   ```

3. Tabelas do painel (`dashboard_sessions`, `dashboard_login_states`, `dashboard_commands`,
   `ticket_transcripts`): na central `npm run db:deploy`; nos clientes `npm run cliente -- atualizar`.
4. DNS: registro `A` de `painel` para o IP da VPS. No `/etc/caddy/Caddyfile`:

   ```
   painel.kernyxbot.com.br {
       encode gzip
       reverse_proxy 127.0.0.1:8090
   }
   ```

   e `sudo systemctl reload caddy` (o Caddy pega o certificado HTTPS sozinho).
5. `npm run build && pm2 reload ecosystem.config.cjs && pm2 save` (o `kernyx-painel` aparece quando o
   `.env` tem `PAINEL_URL` e `DISCORD_CLIENT_SECRET`).

**Conferir:** `pm2 logs kernyx-painel --lines 20` ("Painel do Kernyx em ..."), `https://painel.kernyxbot.com.br/saude`
responde `{"ok":true,"banco":true}`, entrar com o Discord mostra as suas lojas e, para quem está em
`PAINEL_OPERADORES`, o botão "Abrir a central do Kernyx". Monitor externo: o mesmo `/saude`.

**No PC (antes da VPS):** `PAINEL_URL=http://localhost:8090`, Redirect `http://localhost:8090/entrar/retorno`
e `npm run painel`; o painel abre em `http://localhost:8090`.
