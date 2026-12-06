# Funcionalidades do Kernyx

Catálogo de tudo o que os bots fazem, conferido no código em 14/10/2026. **Quem:** D = dono/admin da loja · E = equipe/suporte · C = comprador · O = operador do Kernyx. **Status:** ✅ completo · ⚠️ incompleto/ressalva · ☠️ obsoleto. **Teste:** onde a função é exercitada automaticamente (o robô de `tests/integration/all-features.test.ts` usa **todos** os comandos e os 122 botões/menus/formulários).

## 1. Loja (Kex)

### 1.1 Comandos

| Comando (opções) | O que faz | Quem | Status |
|---|---|---|---|
| `/ping` | mostra se o bot responde | todos | ✅ |
| `/ajuda` | comandos e checklist com ✅; a equipe vê os passos, o comprador vê como comprar | todos | ✅ |
| `/loja` | abre o painel da loja | C | ✅ |
| `/produtos` | lista as categorias | C | ✅ |
| `/comprar produto:` (autocompletar) | abre a página do produto | C | ✅ |
| `/carrinho` | abre o carrinho (no canal de carrinho, se ligado) | C | ✅ |
| `/meus-pedidos` | últimos 10 pedidos | C | ✅ |
| `/pedido codigo:` | consulta um pedido (o comprador só vê os dele; mesma resposta para código inexistente) | C | ✅ |
| `/suporte` | formulário de ticket (assunto + descrição) | C | ✅ |
| `/fechar` | fecha o canal de carrinho, de pedido ou de ticket onde a pessoa está (o cliente do canal ou a equipe; o ticket pergunta antes; canal de carrinho sem registro também fecha) | C/E | ✅ (19/10) |
| `/ranking periodo:(mes\|sempre)` | quem mais comprou, sem mostrar valores | C | ✅ |
| `/config ver` | configuração atual e avisos | D | ✅ |
| `/config instalar` | cria cargo Suporte, #loja, #avaliacoes, #logs-loja, categorias Tickets e Carrinhos e publica o painel | D | ✅ |
| `/config canais loja/logs/avaliacoes` | define os canais (recusa canal de logs público) | D | ✅ |
| `/config tickets categoria/inatividade_horas` | categoria e fechamento automático | D | ✅ |
| `/config carrinhos categoria/pedidos/desligar` | canal privado por comprador; `pedidos:` = categoria dos canais de pedido | D | ✅ |
| `/config cargos admin/suporte/cliente` | cargos da equipe e cargo dado na 1ª compra | D | ✅ |
| `/config pedidos expiracao/aviso/alerta_conferencia/limite_conferencia/lembrete_carrinho` | prazos | D | ✅ |
| `/config mensagens` | título, descrição, rodapé, cor e imagem da loja | D | ✅ |
| `/config pagamentos` | PIX manual ou Mercado Pago | D | ⚠️ Mercado Pago só testado em simulação |
| `/config publicar-loja` | publica ou atualiza o painel | D | ✅ |
| `/config backup` | backup do banco na hora e lista dos últimos | D | ✅ |
| `/config remover item:` | apaga a configuração de um canal ou cargo | D | ✅ |
| `/admin categoria criar/editar/listar/remover` | categorias | D | ✅ |
| `/admin produto criar/editar/status/descricao/conteudo/arquivo/anunciar/promocao/ver/listar/remover` | produtos (nasce inativo) | D | ✅ |
| `/admin estoque definir/chaves/ver` | estoque por quantidade, lista de chaves (texto ou .txt) e resumo | D | ✅ |
| `/admin cupom criar/listar/status/remover` | cupons (percentual ou fixo, mínimo, usos, por cliente, validade) | D | ✅ |
| `/admin cliente ver usuario:` | ficha do cliente, pedidos, bloquear/desbloquear | D | ✅ |
| `/painel periodo:` | vendas em imagem, pendências, filas e planilha (CSV) | D | ✅ |
| `/sorteio criar/encerrar/sortear-de-novo` | sorteios com botão de participar | D/E | ✅ |

### 1.2 Botões, menus e formulários

| Fluxo | O que faz | Quem | Status |
|---|---|---|---|
| Painel da loja: Ver produtos, Carrinho, Meus pedidos, Suporte | entrada da loja | C | ✅ |
| Vitrine: categorias, páginas, busca, início; produtos em cartões e menu | navegação | C | ✅ |
| Página do produto: Comprar agora, Adicionar, Quantidade, variações, Me avisa quando voltar | compra e aviso de reposição | C | ✅ |
| Anúncio público do produto (com @here/@everyone opcional) | vende no canal e se atualiza sozinho | C (D publica) | ✅ |
| Carrinho: ➖ ➕, quantidade, remover, cupom, finalizar, esvaziar | carrinho | C | ✅ |
| Confirmar e pagar com PIX → QR + copia e cola (também por DM) | checkout | C | ✅ |
| Pedido: Já paguei (nome + comprovante), copia e cola, cancelar, ver entrega, ajuda, verificar pagamento (Mercado Pago) | pós-compra | C | ✅ |
| Canal de carrinho com "Fechar agora" e fechamento automático | montar o carrinho em canal privado | C/E | ✅ |
| Canal do pedido (categoria "💳 Pedidos") com PIX, "Já paguei", entrega, "Fechar agora" e fechamento automático | pagamento separado do carrinho | C/E | ✅ (19/10) |
| Avaliação: DM com 1–5 estrelas e comentário | avaliação | C | ✅ |
| Ticket: formulário, fechar (com confirmação), transcrição por DM, assumir atendimento | suporte | C/E | ✅ |
| DMs: Renovar (cargo), Comprar agora (reposição), Finalizar compra (carrinho esquecido) | reengajamento | C | ✅ |
| Canal de logs: Confirmar pagamento, Recusar, Ficha do cliente | conferência do PIX | E | ✅ |
| Pós-venda: Marcar como entregue, Reenviar, Reembolsar (com devolução ao estoque), Recuperar, Abrir pedido, Conferir no Mercado Pago | equipe | E | ✅ |
| Cartão do produto: Editar, Ativar, Estoque/Chaves, Descrição, Foto (do aparelho), Anunciar, Conteúdo/Arquivo/Cargo, Variações, Remover | gestão sem comandos | D | ✅ |
| `/config pagamentos`: Configurar PIX (QR de teste de R$ 1), Conectar, Testar, Usar Mercado Pago, Voltar ao PIX manual, Desconectar | recebimento | D | ⚠️ |

### 1.3 Rotinas automáticas

| Rotina | Frequência | O que faz |
|---|---|---|
| Pedidos | 1 min | lembra o cliente, expira e devolve estoque, alerta a equipe sobre "Já paguei" parado, encerra depois do limite |
| Pagamentos automáticos | 30 s | confere os PIX do Mercado Pago (⚠️ simulação) |
| Contas do Mercado Pago | 1 h | renova autorizações (⚠️) |
| Canais de carrinho | 5 min | fecha parados ou entregues |
| Canais de pedido | 5 min | marca o fechamento dos pedidos que acabaram e fecha os que passaram da hora |
| Cargos com prazo | 5 min | dá de novo se falhou, lembra 3 dias antes, tira quando vence |
| Carrinhos esquecidos | 15 min | DM ao comprador |
| Promoções | 1 min | encerra as vencidas |
| Sorteios | 30 s | encerra e anuncia |
| Tickets parados | 15 min | avisa e fecha |
| Canais de tickets fechados | 5 min | apaga |
| Backup do banco | 1 h | um por dia, com cópia criptografada |
| Aviso de licença | 1 h | no máximo 1 por dia |
| Sinal de vida | 1 min | heartbeat (só com todas as shards conectadas ao Discord) |

### 1.4 Eventos

Ao entrar no servidor: registra os comandos e manda os primeiros passos ao dono; sai de servidores não autorizados. Ao ligar: status, ícones e banners, atualiza mensagens fixas. Canal apagado: encerra o ticket ou carrinho. Registro no canal de logs. Painel e anúncios se atualizam sozinhos. Depois da venda: aviso de reposição, cargo de cliente, pedido de avaliação, estoque baixo. Avisos à equipe: troca da chave PIX e conta do Mercado Pago conectada.

## 2. Segurança (Nyx)

| Comando / função | O que faz | Quem | Status |
|---|---|---|---|
| `/seguranca ver` | configuração, números e checklist | D | ✅ |
| `/seguranca instalar esconder_canais:` | cargo Verificado, categoria Entrada (#verificacao, #boas-vindas), logs e painel | D | ✅ |
| `/seguranca configurar canal/cargo/logs/idade_minima_dias/limite_ataque` | regras da verificação | D | ✅ |
| `/seguranca boasvindas canal/geral/mensagem/saida/testar/desligar` | boas-vindas com imagem, saída e "chegou" | D | ✅ |
| `/seguranca automod ...` | anti-spam, anti-golpe, links, convites, flood, menções, castigo | D | ✅ |
| `/seguranca registro canal/desligar` | mensagens apagadas/editadas, entradas, cargos (desligado por padrão) | D | ✅ |
| `/seguranca antinuke ligar/limite` | contém quem apaga canais/cargos em massa e avisa | D | ✅ |
| `/seguranca backup restaurar:` | cópia de cargos e canais, prévia e restauração | D | ✅ |
| `/seguranca cargos canal:` | painel de cargos por botão | D (membros usam) | ✅ |
| `/seguranca publicar`, `trancar minutos:`, `destrancar` | painel e trava da verificação | D | ✅ |
| `/moderar avisar/castigo/tirar-castigo/expulsar/banir/desbanir/limpar/historico` | moderação com DM e histórico | E | ✅ |
| Botões | Verificar-me → captcha (Digitar código, Outra imagem); cargos por botão; "Ver o que sumiu" → "Restaurar agora" | membros/D | ✅ |
| Rotinas | reabrir a verificação trancada (1 min); cópia diária do servidor (1 h) | — | ✅ |

## 3. Central do Kernyx (vários clientes)

| Função | O que faz | Quem | Status |
|---|---|---|---|
| `/config licencas kex/nyx/ambos` | cargos dos planos que valem como licença | O | ✅ |
| `/config clientes` → ficha da loja (Suspender vendas, Reativar, Atualizar) | clientes, sinais automáticos e suspensão | O | ✅ |
| Ativação em até 72 h | aviso antes da compra, DM "Informar meu servidor", etapas, observações, fila no `/painel`, alertas 24/12/3 h | C/O | ✅ |
| Tickets "Ativação do plano" e "Denunciar uma loja"; link "Denuncie ao Kernyx" nos bots dos clientes | suporte e denúncia | C/O | ✅ |
| Rotinas | licenças (5 min), bots dos clientes fora do ar (5 min), sinais nas lojas (1 h) | O | ✅ |
| Licença no bot do cliente | em dia, tolerância de 3 dias, vencida, suspensa (suspensa vale mais e preserva quem já pagou) | D | ✅ |
| `npm run cliente` | novo, lista, licenca, token, atualizar, backup, pausar, retomar, remover | O | ✅ (testado com Discord simulado; ensaio real pendente) |
| `npm run como-funciona` | atualiza a mensagem do #como-funciona | O | ✅ |
| Site: `/saude`, `/mp/conectar`, `/mp/retorno`, `/mp/webhook` | conexão e avisos do Mercado Pago | D/O | ⚠️ nunca testado com a API real |

## 4. Site

`site/index.html` (vendas, preços, dúvidas), `guia.html` (guia do lojista), `termos.html`; publicação no Cloudflare Pages; domínio kernyxbot.com.br. ⚠️ O site promete "Ligado 24 horas", que depende da hospedagem.

## 5. Painel web (`npm run painel`, `kernyx-painel`)

Entrar com o Discord; cada pessoa vê as lojas em que é admin ou equipe (conferido no Discord). Toda ação
vira um comando na fila, executado pelo bot da loja com as mesmas regras do Discord (por isso precisa do
bot ligado). Loja vencida ou suspensa: só leitura.

| Área | O que tem | Quem | Status |
|---|---|---|---|
| Visão geral | vendas, filas, gráfico de 14 dias, mais vendidos, melhores clientes, estoque baixo, licença e bots | E | ✅ |
| Pedidos | filtros, CSV (admin), detalhe com linha do tempo; confirmar/recusar pagamento, marcar entregue, reenviar, recuperar, conferir no Mercado Pago, reembolsar (admin) | E/A | ✅ (ações testadas com Discord simulado) |
| Produtos | criar, editar, ativar, descrição, conteúdo, arquivo, cargo com prazo, foto, promoção, variações, anunciar, remover | A | ✅ |
| Estoque | resumo, chaves mascaradas ("mostrar" registrado), histórico, quantidade, adicionar chaves (texto ou .txt) | A | ✅ |
| Categorias e cupons | criar, editar, ligar/desligar, apagar | A | ✅ |
| Clientes, avaliações, tickets | ficha, bloquear/desbloquear, ocultar avaliação, assumir e fechar ticket, conversa do ticket fechado (90 dias) | E | ✅ |
| Configurações | canais, cargos, tickets, canais de compra, prazos, mensagens, publicar o painel, chave PIX (mascarada), modo de pagamento, link para conectar o Mercado Pago | A | ✅ (Mercado Pago ⚠️ nunca testado com a API real) |
| Segurança (Nyx) | moderação recente, números da verificação, verificação, boas-vindas, registro, proteção contra nuke, moderação automática | A | ✅ |
| Registro, sorteios e cópias | histórico de eventos, sorteios, cópias do servidor | A | ✅ |
| Central (operador) | lojas (licenças, bots, pagamento, sinais), ficha, suspender/reativar, ativações (etapa e observação), saúde (bots, avisos do Mercado Pago, backups) | O | ✅ |

## 6. Itens obsoletos

- ☠️ `shop:catsel` e `paycfg:soon`: rotas mantidas só para mensagens antigas (testadas por clique simulado).
- ☠️ `CID.cartItem` sem uso.
