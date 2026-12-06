# Segurança do Kernyx

Auditoria de 13–14/10/2026 (agente independente, só leitura) + correções desta rodada. Cada correção tem teste de regressão (ver [TESTES.md](TESTES.md)).

## 1. Resumo

- **Nenhuma vulnerabilidade crítica ou alta** confirmada no código.
- `npm audit`: **0 vulnerabilidades** (368 dependências). Histórico do Git (60+ commits): **sem segredos**.
- 4 achados médios — **todos corrigidos** (SEC-01, 02, 03) ou mitigados (SEC-04).
- Revisão independente do código das correções (14/10): nenhum problema crítico; os 2 importantes (sinal de vida com o bot desconectado; cargo VIP tirado pela equipe voltando) foram corrigidos com teste.

## 2. Achados e situação

| ID | Sev. | Achado | Situação | Teste |
|---|---|---|---|---|
| SEC-01 | Média | DM de entrega falhando levava chaves/links/arquivos vendidos e tokens de URL para o log | ✅ serializer de erro sem `requestBody` e com tokens ocultos | `tests/logger-redaction.test.ts` |
| SEC-02 | Média | Atendente decidia o próprio pedido (recebia sem pagar); reembolso do Mercado Pago sem admin | ✅ ninguém decide pedido próprio (exceto admin); dinheiro real só com admin | `tests/integration/staff-own-order.test.ts` |
| SEC-03 | Média | Sem `TENANT_ID` o bot virava a central (via e suspendia todas as lojas); sem `LICENSE_ENFORCED` não cobrava licença | ✅ falha fechada: central só com `TENANT_ID=kernyx` explícito; bot de cliente cobra licença por padrão | `tests/env-tenant.test.ts` |
| SEC-04 | Média | Mesmo usuário de banco para todos os clientes; `SECRET_KEY` e `MP_CLIENT_SECRET` em cada `.env`; arquivos legíveis por todos | 🟡 `.env` dos clientes e backups agora 0600 (também os que já existiam, ao serem regravados; pasta de backups 0700); **pendente:** usuário de banco por cliente e segredos só na central | — |
| SEC-05 | Baixa/Média | Várias contas podem prender estoque limitado | 📋 pendente (limite por produto/conta, exigir verificação para comprar) | — |
| SEC-06 | Baixa | Link "Conectar Mercado Pago" reutilizável por 15 min | 📋 pendente (Mercado Pago não está em produção) | — |
| SEC-07 | Baixa | Webhook sem janela de tempo; aviso não assinado podia marcar conta como revogada | ✅ `ts` com no máximo 15 min; revogação só depois de conferir na API | `tests/mercadopago.test.ts`, `automatic-payments.test.ts` |
| SEC-08 | Baixa | Limite do site contornável atrás de proxy que acrescenta `X-Forwarded-For` | 📋 usar Caddy (sobrescreve o cabeçalho) — IMPLANTACAO.md | — |
| SEC-09 | Baixa | Cargos da equipe/verificado vendáveis ou em painel de cargos | ✅ reservados; mais permissões de moderação bloqueadas | `tests/integration/sensitive-roles.test.ts` |
| SEC-10 | Baixa | Quem saiu/foi banido comprava por botões antigos na DM | ✅ pedido novo exige estar no servidor | `tests/integration/dm-checkout.test.ts` |
| SEC-11 | Baixa | Cupons revelavam o que existe; tentativas ilimitadas | ✅ mesma resposta; 5 erros em 10 min | `tests/integration/coupon-guard.test.ts` |
| SEC-12 | Baixa | Abuso de tickets e canais de carrinho | 🟡 ticket: 3 min entre fechar e abrir outro (`7ad0c47`); carrinho: um canal por pessoa (já existia); **pendente:** limite de 50 canais por categoria | `tests/integration/ticket-spam.test.ts` |
| SEC-13 | Baixa | Backup local sem criptografia; central incluía todos os clientes | 🟡 central sem clientes e testes, arquivos 0600; **use disco criptografado** | `tests/backup-args.test.ts` |
| SEC-14 | Baixa | Erros técnicos crus para admins (`pg_dump`, Prisma) | ✅ mensagem simples com o código `ERR-...`; o detalhe vai só para o log (`5c19d0e`) | `tests/error-messages.test.ts` |
| SEC-15 | Info | IDs/IPs em logs; sem prazo de retenção | 🟡 `pm2-logrotate` (14 dias) documentado | — |
| SEC-17 | Info | Ações do CI sem SHA fixo; `pngjs`/`qrcode` antigos | 📋 pendente | — |
| LIVE-02 | Alta | Discord instável apagava registros (canais abandonados de verdade; VIP vencido sem tirar) | ✅ | `tests/integration/discord-outages.test.ts` |

## 3. Controles que já existiam (confirmados)

- **Pagamentos:** preço, cupom e total recalculados no servidor dentro da transação; transições atômicas; Mercado Pago só confirmado pela API com a conta da loja (pedido, valor, moeda); idempotência na cobrança; chaves com `FOR UPDATE SKIP LOCKED`.
- **Site:** escuta só em 127.0.0.1; corpo ≤ 64 KB; CSP `default-src 'none'`; `escapeHtml`; sem redirecionamento aberto; OAuth com PKCE e `state` de uso único (guardado como hash, 15 min); assinatura HMAC em tempo constante; deduplicação por `x-request-id`.
- **Permissões:** toda ação da equipe confere `requireStaff`/`requireAdmin` no servidor; dono do pedido/ticket/ativação conferido também na DM; `/pedido` responde igual para código inexistente e pedido de outra pessoa.
- **Isolamento:** `findTenant` só aceita IDs válidos; nome de schema validado; sem SQL cru com interpolação (só `Prisma.sql`/template parametrizado).
- **Menções:** `allowedMentions: { parse: [] }` por padrão. **Planilha:** proteção contra fórmulas. **Downloads:** só anexos do próprio Discord, com tipo e tamanho conferidos.
- **Captcha:** `crypto.randomInt`, uma tentativa por código, bloqueio após 3 erros.
- **Criptografia:** AES-256-GCM com chaves derivadas por HKDF para tokens do Mercado Pago e backups fora do servidor.

## 4. Plano de resposta a incidentes

| Situação | O que fazer (em ordem) |
|---|---|
| **Token de bot vazou** | Reset Token no Developer Portal → `npm run cliente -- token` → `pm2 restart` → conferir o registro de auditoria do servidor |
| **`SECRET_KEY` vazou** | gerar outra (`npm run chave`), reconectar o Mercado Pago das lojas, trocar a chave em todos os `.env`, refazer backups (os antigos só abrem com a chave antiga) |
| **Vazamento de dados** (banco, backup, log) | 1) conter (trocar credenciais, tirar o acesso); 2) avaliar risco (dados financeiros, de autenticação, de adolescentes = risco relevante); 3) avisar **lojas afetadas** (meta: 48 h), **Mercado Pago** em até **24 h** se envolver dados da integração (formulário + dpo@mercadolivre.com), **Discord** se envolver dados da API, e **ANPD e titulares** em até 3 dias úteis (6 para pequeno porte — Res. CD/ANPD 15/2024); 4) registrar no livro de incidentes (guardar 5 anos) |
| **Conteúdo de abuso sexual infantil numa loja** | remover/suspender na hora, preservar evidências e comunicar às autoridades (Lei 15.211/2025, art. 27) |
| **Pagamento suspeito** | não confirmar; conferir no app do banco; registrar no pedido; ficha do cliente → bloquear se for golpe |
| **Ataque ao servidor** | a Nyx contém e avisa; `/seguranca backup restaurar:true` mostra o que sumiu e restaura |
| **Bot fora do ar** | `pm2 status`, `pm2 logs NOME`; o monitor da central e o `/saude` avisam |

**Livro de incidentes:** planilha com data, o que aconteceu, dados afetados, quem foi avisado e quando, e o que foi feito. Guardar por 5 anos (Res. CD/ANPD 15/2024, art. 10).

## 5. Painel web (controles)

| Risco | Controle | Teste |
|---|---|---|
| Sessão roubada / CSRF | cookie `HttpOnly`, `SameSite=Lax`, `Secure` com HTTPS; no banco só o sha256; token CSRF (HMAC da sessão) em todo formulário + conferência do `Origin`; "sair de todos os aparelhos" | `painel-base.test.ts` |
| Login forjado | OAuth2 com PKCE S256, `state` de uso único (hash) com 10 min; `returnTo` só caminhos internos | `painel-base.test.ts` |
| Ver outra loja (IDOR) | cada rota carrega a loja pelo id da URL **depois** de conferir o acesso no Discord; ids internos buscados no banco daquela loja (id de outra loja = 404) | `painel-access`, `painel-leitura`, `painel-acoes`, `painel-edicao` |
| Equipe fazendo ação de admin | nível conferido no painel e de novo no bot (com o membro no servidor na hora) | `dashboard-commands`, `dashboard-edit` |
| Decidir o próprio pedido / dinheiro do Mercado Pago | as mesmas regras do Discord, no painel e no bot | `dashboard-commands`, `painel-acoes` |
| Clique duplo / F5 repetindo ação | chave única por formulário (`requestKey`) + transições condicionais | `painel-acoes`, `dashboard-commands` |
| Loja vencida ou suspensa | painel só leitura (POST recusado com 403, botões somem) | `painel-base.test.ts` |
| Conteúdo de entrega e segredos na tela | nunca mostrados (tokens, `SECRET_KEY`, webhooks, conteúdo de entrega); chaves do estoque mascaradas, "mostrar" só admin e registrado; chave PIX mascarada | `painel-leitura`, `painel-edicao` |
| Conteúdo sensível parado na fila | conteúdo de entrega, chaves, foto, arquivo e chave PIX trocados por `{removido: true}` assim que o bot termina ou o comando vence | `dashboard-edit.test.ts` |
| Central do operador | só `PAINEL_OPERADORES`, só no painel da central (os outros recebem 404); o bot da central confere admin/equipe de novo | `painel-central`, `dashboard-central` |
| Abuso | limites por IP (300/min), login (10/min), ações (30/min por sessão); corpo ≤ 64 KB (12 MB só no envio de arquivos) | `painel-base.test.ts` |
| Página embutida / scripts de fora | CSP sem nada externo além das imagens do Discord, `frame-ancestors 'none'`, `nosniff`, `no-store`, `Referrer-Policy: same-origin` | `painel-base.test.ts` |

**Riscos que ficam:** o painel lê o token do bot de cada cliente (só no servidor, para perguntar ao Discord
quem é da equipe) — por isso roda na mesma máquina dos bots e escuta só em `127.0.0.1`; o mesmo usuário de
banco para todas as lojas (SEC-04) continua valendo também para o painel.
