# 12. Problemas conhecidos e evolução

<div class="summary-box"><p>O que ainda não está bom, o que é limitação de propósito ou do Discord, e o que vem pela frente. A lista completa de melhorias, com problema, solução, benefício, complexidade, arquivos e riscos de cada uma, está em <code>docs/auditoria/plano-de-melhorias.md</code>.</p></div>

## 12.1 Bugs conhecidos

Na data desta versão, **não há bug conhecido em aberto no código**. Os 410 testes automáticos passam e as 200 telas de exemplo são aceitas pela API real do Discord. Os problemas encontrados na auditoria são **operacionais** ou **decisões pendentes** (seções a seguir).

> ⚠️ **Atenção:** "nenhum bug conhecido" não significa "testado de ponta a ponta por pessoas". Vários recursos nunca foram usados clicando no Discord (seção 12.3).

## 12.2 Riscos operacionais (resolver antes de vender)

| Risco | Situação | O que fazer |
|---|---|---|
| Tokens do Kex e da Nyx passaram pelo chat | Não trocados | Reset Token e `npm run cliente -- token --principal` |
| `SECRET_KEY` só no computador do dono | Sem cópia | Guardar num gerenciador de senhas |
| Bots no computador pessoal | Sem hospedagem | VPS + PM2 (capítulo 9) |
| Dois pedidos de teste "Pago" na loja oficial | Abertos | Marcar como entregue ou reembolsar |
| Site promete "Ligado 24 horas" | Sem hospedagem | Publicar só depois da hospedagem |

## 12.3 Funcionalidades incompletas

| Funcionalidade | O que falta |
|---|---|
| Mercado Pago | Site no ar com HTTPS, aplicativo no Mercado Pago e testes com contas de teste. Nunca testado com a API real |
| Teste de uso real | Roteiro em `docs/roteiro-de-teste.md` (parte A no servidor do Kernyx, parte B num servidor de teste) |
| Anonimização de comprador (LGPD) | Não existe ferramenta; atendimento manual |
| Retenção de dados | Algumas tabelas crescem sem limite |

## 12.4 Limitações atuais

| Limitação | Por quê | Como contornar |
|---|---|---|
| A licença é por dono, não por servidor | Desenho atual da central | A equipe só cria um segundo cliente para o mesmo dono com um plano para cada servidor |
| Os dias do plano contam desde o pagamento | O cargo é entregue na hora | 💼 Decidir a compensação (item 6 do plano de melhorias) |
| O prazo de 72 horas não pausa | Regra simples de propósito | Registrar a espera na observação da ativação |
| PIX manual depende de alguém conferir | O bot não acessa a conta bancária | Mercado Pago (quando liberado) |
| Cópia do backup até 10 MB | Limite de arquivo do webhook do Discord | Aviso no canal; copiar à mão |
| Histórico dos tickets sem texto | Sem a Message Content Intent no aplicativo do Kex | Ligar a intent no Developer Portal |
| Mensagens com mais de 14 dias não somem com `/moderar limpar` | Regra do Discord | Apagar à mão |
| Planilha com até 5.000 pedidos por vez | Tamanho do arquivo | Escolher um período menor |
| Um ticket aberto por pessoa | Organização do atendimento | Fechar o anterior |
| Foto do produto depende de uma mensagem no canal de logs | É onde o Discord guarda a imagem | Não apagar a mensagem; reenviar a foto se sumir |
| Limite de aplicativos por conta no Developer Portal | Regra do Discord (número não confirmado) | Usar um Team no Developer Portal |
| Cada cliente usa 1 ou 2 processos (~150 MB cada) | Um bot por cliente | Dimensionar a VPS (4 GB ≈ 10 clientes completos) |

## 12.5 Melhorias recomendadas e prioridades

| Prioridade | O que | Grupo |
|---|---|---|
| **P0** | Trocar tokens; guardar a `SECRET_KEY`; hospedagem 24 horas | Correções necessárias |
| **P1** | Pedidos de teste; roteiro de teste e ensaio de cliente; dias do plano na ativação; ajustar o site; Mercado Pago com testes reais | Correções / baixo risco |
| **P2** | Ligar a criação do cliente à ativação; testes de ponta a ponta; monitor externo | Baixo risco |
| **Feito (P2)** | Coletar o ID do servidor pelo bot; motivo de ticket de ativação; alerta de backup; `/config remover` do cargo de cliente | Ver 12.7 |
| **P2 (aprovação)** | Retenção de dados; anonimização; licença por servidor | Expansões |
| **P3** | Pausar o prazo; renovação automática; relatório mensal; modelos de loja; indicação; painel web | Expansões |

## 12.6 Expansões possíveis

- **Renovação automática** do plano (cobrança recorrente).
- **Relatório mensal** por mensagem privada para o dono da loja.
- **Modelos de loja** prontos na instalação.
- **Programa de indicação** com dias grátis.
- **Painel web** com login pelo Discord.
- **Ativação mais automática:** a criação do cliente no terminal avança a etapa sozinha (o servidor o cliente já informa pelo próprio bot).

Cada expansão precisa de aprovação do dono do Kernyx antes de começar.

## 12.7 O que foi feito nesta versão

| Entrega | Onde |
|---|---|
| Prazo de até 72 horas para os planos da loja oficial (etapas, fila, alertas, histórico, aviso antes da compra, acompanhamento pelo cliente) | Código, capítulo 7 |
| Aviso de clientes removidos há mais de 90 dias | `npm run cliente -- lista` |
| Diretrizes oficiais revisadas (11 documentos) | `docs/diretrizes/`, capítulo 11 |
| Relatório de auditoria, plano de execução e plano de melhorias | `docs/auditoria/` |
| Este manual, gerado do código | `docs/manual/`, `npm run manual` |
| Site com o prazo de 72 horas, arrependimento e reembolso por atraso | `site/` |
| Botão **Informar meu servidor** na ativação (validação, aviso à equipe, troca registrada, servidor anterior na renovação) | Código, capítulo 7 |
| Assunto de ticket **🚀 Ativação do plano** na loja oficial, ligado ao plano em ativação | Código, capítulo 6 |
| Aviso no canal de logs quando a cópia do backup não chega ao canal de backups (com nova tentativa a cada hora) | Código, capítulo 10 |
| `/config remover item:cargo de cliente` | Código, capítulo 3 |
| Proteção contra uso indevido das lojas dos clientes: denúncia (link nas lojas e assunto de ticket), ficha da loja, sinais automáticos a cada hora e suspensão que preserva quem já pagou | Código, capítulo 10 (10.12), diretriz de uso aceitável |
