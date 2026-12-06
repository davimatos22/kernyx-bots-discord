<p align="center">
  <img src="docs/marca/banner-kex.png" alt="Kernyx: Kex, a loja do seu servidor" width="820">
</p>

<h1 align="center">Kernyx: bots de loja e segurança para Discord</h1>

<p align="center">
  <img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white">
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-estrito-3178C6?logo=typescript&logoColor=white">
  <img alt="discord.js 14" src="https://img.shields.io/badge/discord.js-14-5865F2?logo=discord&logoColor=white">
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL-Prisma%207-4169E1?logo=postgresql&logoColor=white">
  <img alt="Testes" src="https://img.shields.io/badge/testes-vitest-6E9F18?logo=vitest&logoColor=white">
  <img alt="Licença MIT" src="https://img.shields.io/badge/licen%C3%A7a-MIT-22D3EE">
</p>

O **Kernyx** é um sistema completo de bots para Discord, feito para ser **alugado por assinatura** a donos de servidores. Do mesmo código saem dois bots, cada um com seu personagem:

- **Kex** — a loja do servidor: vitrine, carrinho, cupons, pagamento por **PIX** (QR code gerado pelo próprio bot) ou **Mercado Pago**, entrega automática, cargos VIP com prazo, tickets, avaliações e painel de vendas.
- **Nyx** — a segurança do servidor: verificação com captcha, anti-spam e anti-golpe, proteção contra ataques (*anti-nuke*), cópia e restauração do servidor, moderação, registro de eventos e cargos por botão.

Além dos bots, o projeto tem um **painel web** para os lojistas, uma **central** que vende os planos e gerencia as licenças dos clientes, e um **site** de vendas.

> Projeto real, construído do zero e preparado para produção: multi-cliente, com auditoria de segurança, testes de ponta a ponta e manual de 124 páginas.

---

## Telas

<table>
  <tr>
    <td width="50%"><img src="site/img/prints/compra-confirmada.png" alt="Pagamento confirmado e entrega automática no Discord"></td>
    <td width="50%"><img src="site/img/prints/boas-vindas.png" alt="Boas-vindas com imagem gerada pela Nyx"><br><br><img src="site/img/prints/anuncio-plano.png" alt="Anúncio de produto na vitrine"></td>
  </tr>
  <tr>
    <td align="center"><sub>Compra confirmada: entrega automática e cargo com prazo</sub></td>
    <td align="center"><sub>Boas-vindas gerada em imagem e anúncio de produto</sub></td>
  </tr>
</table>

**Painel web dos lojistas** (dados de demonstração):

<img src="docs/dashboard/prints/depois/admin-visao-geral-1366.jpg" alt="Painel web: visão geral da loja com faturamento, pendências e pedidos">

<details>
<summary>Mais telas do painel</summary>

| | |
|---|---|
| ![Pedidos](docs/dashboard/prints/depois/admin-pedidos-1366.jpg) | ![Pedido para conferir](docs/dashboard/prints/depois/admin-pedido-conferir-pagamento-1366.jpg) |
| ![Produtos](docs/dashboard/prints/depois/admin-produtos-1366.jpg) | ![Segurança](docs/dashboard/prints/depois/admin-seguranca-1366.jpg) |
| ![Central: lojas dos clientes](docs/dashboard/prints/depois/operador-central-lojas-1366.jpg) | ![Painel no celular](docs/dashboard/prints/depois/admin-visao-geral-390.jpg) |

</details>

---

## O que tem dentro

### 🛒 Kex — loja

- Vitrine com categorias, busca, variações, promoção relâmpago e fotos dos produtos.
- Carrinho num canal próprio e um **canal por pedido** criado no "Confirmar e pagar".
- **PIX copia e cola + QR code** gerados pelo bot na chave do lojista (padrão EMV/BR Code), com confirmação pela equipe.
- **Mercado Pago automático** (opcional): conexão OAuth com PKCE, webhook assinado e pagamento sempre conferido na API — nunca pelo corpo do aviso.
- Entrega automática por mensagem privada: texto, link, arquivo, **lista de chaves** (uma por venda, sem repetir) ou **cargo com prazo** (VIP que vence sozinho).
- Cupons, avaliações, ranking de clientes, aviso de reposição, carrinho esquecido, sorteios e tickets com histórico.
- `/painel` com resumo de vendas em imagem (gráfico de faturamento gerado no servidor).

### 🛡️ Nyx — segurança

- Verificação de novos membros com captcha em imagem e bloqueio de contas recém-criadas.
- Anti-spam, anti-golpe (links suspeitos, menções em massa) e moderação (avisar, silenciar, expulsar e banir).
- **Anti-nuke**: detecta quem apaga canais/cargos ou bane em massa, tira as permissões e avisa a equipe.
- Cópia do servidor (canais, cargos e permissões) e restauração.
- Registro do servidor, boas-vindas com imagem gerada e cargos por botão.

### 🌐 Painel web, central e site

- **Painel** (`src/painel/`): login com o Discord (OAuth2), papéis de administrador, equipe e operador. Lê o banco das lojas, mas **toda gravação vira um comando numa fila** (`dashboard_commands` + `pg_notify`) que o bot executa com as mesmas funções dos botões — uma regra de negócio só, sem atalhos.
- **Central do Kernyx**: vende os planos com o próprio Kex, emite e renova licenças, acompanha a ativação (prazo de 72 h com alertas), monitora se os bots dos clientes estão no ar e pode suspender lojas por uso indevido.
- **Multi-cliente**: cada cliente tem os próprios bots e um *schema* próprio no PostgreSQL, gerenciados por um CLI (`npm run cliente`).
- **Site** de vendas estático em `site/`.

---

## Destaques técnicos

| Tema | Como foi resolvido |
|---|---|
| **Dinheiro** | Valores sempre em centavos inteiros. Preço, cupom e total recalculados no servidor dentro da transação. |
| **Concorrência** | Transições de pedido com atualização condicional (`updateMany` com o status de origem no `where`); chaves de estoque com `FOR UPDATE SKIP LOCKED`. Dois compradores nunca levam a mesma unidade. |
| **Permissões** | Toda ação da equipe é conferida no servidor; ninguém decide o próprio pedido; reembolso só com administrador. |
| **Discord instável** | Um erro 500 não é tratado como "apagado": só respostas `Unknown ...` contam como recurso sumido, para nunca apagar registros por engano. |
| **Segredos** | Tokens só no `.env`; acessos do Mercado Pago criptografados com AES-256-GCM; logs com serializador que oculta tokens e conteúdo vendido. |
| **Uma cópia de cada bot** | *Advisory lock* no PostgreSQL + sinal de vida no banco, para duas cópias nunca disputarem o mesmo bot. |
| **Backup** | Backup diário com `pg_dump`, cópia criptografada fora da máquina e um ensaio de restauração automatizado (`npm run backup:ensaio`). |
| **Interface** | Components V2 do Discord (cartões, imagens, botões); um teste garante os limites de 40 componentes e 4.000 caracteres em todas as telas. |

### Testes

- **~400 testes** com Vitest, unitários e de integração contra um PostgreSQL de verdade (schema isolado `loja_test`).
- **Teste de ponta a ponta com Discord simulado** (`tests/fixtures/fake-discord.ts`): um robô (`tests/fixtures/crawler.ts`) usa todos os comandos e clica em **todos os botões, menus e formulários** do bot, em várias rodadas, com "máquina do tempo" para as rotinas, ataque simulado e Mercado Pago simulado — cerca de 5.000 ações por execução.
- Teste que clica em tudo no painel web e CI no GitHub Actions rodando a suíte inteira a cada envio.

### Stack

Node.js 24 · TypeScript estrito (ESM) · discord.js 14 · Prisma 7 + PostgreSQL · zod · pino · Vitest · Biome · resvg (imagens geradas a partir de SVG) · PM2 + Caddy em produção

---

## Como rodar

**Requisitos:** Node.js 22+ (testado com a 24) e PostgreSQL 16+.

```bash
git clone https://github.com/davimatos22/kernyx-bots-discord.git
cd kernyx-bots-discord
npm install
cp .env.example .env      # preencha DISCORD_TOKEN, DISCORD_CLIENT_ID, DISCORD_GUILD_ID e DATABASE_URL
npm run db:deploy         # cria as tabelas
npm run dev               # liga o Kex (MODULES=loja) ou os dois módulos num bot só
```

O passo a passo completo — criar o bot no Discord, permissões, configuração, produção com PM2, backup e modo multi-cliente — está em **[docs/INSTALACAO.md](docs/INSTALACAO.md)**.

| Comando | O que faz |
|---|---|
| `npm run dev` / `npm run dev:nyx` | Liga o Kex / a Nyx em modo de desenvolvimento |
| `npm run painel` | Painel web em `http://localhost:8090` |
| `npm run check` | Tipos + lint + todos os testes (precisa do PostgreSQL local) |
| `npm run build` | Compila para `dist/` |
| `npm run cliente -- ajuda` | Gerenciador de clientes (novo, licença, token, backup, pausar) |
| `npm run manual` | Gera o manual em PDF a partir dos capítulos e do código |

---

## Organização do código

```
src/
├── modules/        regras de negócio, sem Discord (pedidos, estoque, cupons, licenças, segurança…)
├── discord/
│   ├── ui/          telas puras (dados → tela)
│   ├── screens/     telas que consultam o banco
│   ├── interactions/ botões, menus e formulários (+ roteador)
│   ├── actions/     ações compartilhadas entre botões e painel
│   └── jobs/        rotinas agendadas (vencimentos, lembretes, backup…)
├── painel/         painel web (servidor HTTP, rotas, páginas)
├── web/            site de retorno do OAuth e webhooks do Mercado Pago
└── scripts/        CLI de clientes, backup, manual, deploy de comandos
prisma/             schema e migrações (só aditivas)
tests/              unitários, integração e o Discord simulado
docs/               manual, arquitetura, segurança, testes e implantação
```

## Documentação

- 📘 [Manual completo em PDF](docs/manual/Kernyx-Manual.pdf) (124 páginas: comandos, vendas, pagamentos, arquitetura, instalação e segurança)
- 🧱 [Arquitetura](docs/producao/ARQUITETURA.md) · 🔒 [Segurança](docs/producao/SEGURANCA.md) · 🧪 [Testes](docs/producao/TESTES.md) · 🚀 [Implantação](docs/producao/IMPLANTACAO.md)
- 🧭 [Diretrizes técnicas](docs/diretrizes/11-diretrizes-tecnicas.md) · 🧾 [Funcionalidades](docs/producao/FUNCIONALIDADES.md) · 🛍️ [Guia do lojista](docs/guia-do-lojista.md)

---

## Autor

Idealizado e dirigido por **Davi Boscato de Matos**: a ideia, a marca e os personagens Kex e Nyx, cada função e tela, as regras de pagamento e segurança e os testes nos servidores do Discord. O código foi escrito com o **[Claude Code](https://claude.com/claude-code)** (assistente de programação com IA), sob a direção e a revisão dele, passo a passo.

## Licença

Código sob a licença [MIT](LICENSE). As fontes em `assets/fonts/` seguem as próprias licenças (SIL Open Font License).
