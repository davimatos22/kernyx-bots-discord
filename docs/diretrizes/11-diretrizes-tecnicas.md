# 11 · Diretrizes técnicas e de manutenção

**Versão 1.0 · 9 de outubro de 2026** · Para quem mexe no código: pessoas e agentes de IA.

O projeto não tinha instruções escritas para desenvolvedores ou agentes de IA (não há `CLAUDE.md`, `AGENTS.md` nem equivalente). Este documento é a referência.

## 1. Princípios

1. **Não invente.** Comandos, recursos, testes e resultados documentados precisam existir no código e ter sido executados.
2. **Preserve o que funciona.** Mudanças pequenas, sobre a estrutura existente. Nada de reescrever módulos sem motivo.
3. **Dinheiro e estoque são sagrados.** Sempre em centavos (inteiros), sempre com transação e atualização condicional (`updateMany` com o status de origem no `where`), para nunca pagar ou entregar duas vezes.
4. **Segredos nunca no Git, no chat ou nos logs.** `.env`, `.env.nyx` e `clients/` ficam fora do Git. Tokens são pedidos sem aparecer na tela (`npm run cliente -- token`).
5. **Português simples** em tudo que o cliente vê. Sem jargão técnico nas mensagens do bot nem no site.

## 2. Tecnologias (não trocar sem decisão)

Node.js 22+ (testado na 24), TypeScript, discord.js 14 com Components V2, Prisma 7 + PostgreSQL 16+, pino (logs), zod (validação), vitest (testes), Biome (estilo), PM2 (produção).

## 3. Organização do código

| Pasta | O que fica |
|---|---|
| `src/modules/` | Regras de negócio, sem Discord (pedidos, pagamentos, estoque, licenças, ativações...) |
| `src/discord/` | Comandos, botões, telas (`ui/`), telas que consultam o banco (`screens/`), eventos e tarefas |
| `src/web/` | Site do Kernyx (conexão do Mercado Pago e avisos) |
| `src/scripts/` | Comandos de terminal (clientes, backup, registro de comandos) |
| `prisma/` | Esquema e migrações do banco |
| `tests/` | Testes rápidos; `tests/integration/` usa o banco no schema `loja_test`; `tests/live/` confere as telas na API real |

Regras: telas (`ui/`) são funções puras que recebem dados e devolvem a tela; consultas ao banco ficam nos módulos ou em `screens/`; toda ação de equipe confere a permissão com `requireAdmin` ou `requireStaff`.

## 4. Antes de entregar qualquer mudança

```bash
npm run check
```

```bash
npm run ui:check
```

```bash
npm run build
```

- `check`: tipos, estilo e todos os testes.
- `ui:check`: envia cada tela ao canal de logs pela API real do Discord e apaga em seguida. Toda tela nova precisa estar em `tests/fixtures/ui-samples.ts`, com textos no tamanho máximo.
- Mudou um formulário (modal)? Coloque em `tests/modals.test.ts`.

## 5. Banco de dados

- Migrações **só aditivas** em produção (criar tabela ou coluna nova). Remover ou renomear exige plano de migração e aprovação.
- Criar a migração em `prisma/migrations/<data>_<nome>/migration.sql`, rodar `npx prisma generate` e conferir com `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script` (deve sair vazio depois de aplicar).
- Tabela nova: incluir em `TABLES` de `tests/integration/helpers.ts` (limpeza entre testes).
- Clientes: `npm run cliente -- atualizar` aplica as migrações em todos.

## 6. Horários e prazos

Guarde datas em UTC (`Date` do JavaScript, coluna `TIMESTAMP` do Prisma) e mostre com o relógio do Discord (`<t:...:f>` e `<t:...:R>`, função `discordTime`), que aparece no fuso de quem vê. Prazos são somados em milissegundos. O servidor de produção precisa do relógio sincronizado (NTP).

## 7. Discord

- Respeite os limites: 40 componentes e 4.000 caracteres por mensagem, 5 campos por formulário, 25 opções por menu, 100 caracteres em descrições de campos. O teste `ui-limits` confere.
- Botões novos: `customId` em `src/discord/custom-ids.ts` (formato `area:acao:args`) e rota em `src/discord/interactions/router.ts`. Ações da equipe nunca funcionam na DM.
- Permissões novas no convite precisam de motivo documentado.

## 8. Produção e operação

- PM2 com `ecosystem.config.cjs` (um processo por bot de cliente, ~150 MB cada).
- Backup diário do banco com cópia criptografada no canal privado `#backups` (`BACKUP_WEBHOOK_URL`). A `SECRET_KEY` precisa de uma cópia fora do servidor.
- Monitor: a central avisa no `#logs-loja` quando um bot de cliente para de dar sinal por 5 minutos.
- Atualizar: backup, `git pull`, `npm ci`, `npm run db:deploy`, `npm run build`, `npm run cliente -- atualizar`, `pm2 reload ecosystem.config.cjs`.

## 9. Incidentes

1. Token vazou: Reset Token no Developer Portal e `npm run cliente -- token` (ou `--principal`).
2. Pagamento suspeito: não confirmar; conferir no banco; registrar no pedido.
3. Bot fora do ar: `pm2 status` e `pm2 logs NOME`.
4. Dados perdidos: restaurar o backup mais recente (README, "Backup do banco").

## 10. Para agentes de IA

- Leia o código antes de afirmar algo; não declare testado o que não foi executado.
- Não mexa no servidor do Discord (canais, cargos, mensagens) nem em credenciais sem aprovação explícita do dono.
- Nunca imprima tokens, `SECRET_KEY` ou links de webhook.
- Não use pagamento real em testes: use o Mercado Pago simulado (`tests/fixtures/fake-mercadopago.ts`) e o schema `loja_test`.
- Não faça commit ou push sem pedido do dono.
