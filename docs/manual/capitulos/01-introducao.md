# 1. Introdução ao Kernyx

<div class="summary-box"><p><strong>Em uma frase:</strong> o Kernyx coloca uma loja completa e uma segurança de verdade dentro do servidor do Discord de quem vende, com dois bots que trabalham sozinhos, cobrados por mensalidade fixa e sem taxa por venda.</p></div>

## 1.1 O que é o Kernyx

O Kernyx é um **ecossistema comercial de bots para Discord**. Ele tem dois produtos, cada um com um personagem:

- **Kex**, a loja: um garoto de cabelo azul que atende o cliente, cobra no PIX e entrega o produto na hora.
- **Nyx**, a segurança: um espírito de luz ciano que não fala, mas não deixa ninguém entrar no servidor sem passar por ela.

O mesmo código roda como os dois bots. Cada cliente do Kernyx recebe **os próprios bots**, com o nome e a foto da loja dele, ligados e mantidos pelo Kernyx.

## 1.2 Qual problema o Kernyx resolve

Muita gente vende produtos digitais (cargos VIP, acesso a conteúdos, chaves, arquivos) em servidores do Discord. Sem ferramenta, o dia a dia é assim:

- o cliente pergunta o preço no chat, alguém da equipe responde horas depois;
- o pagamento é combinado na conversa, com risco de comprovante falso;
- a entrega é manual e esquecida no fim de semana;
- não há histórico de quem comprou o quê, nem números de venda;
- o servidor fica exposto a contas falsas, spam, golpes e ataques que apagam canais.

O Kernyx automatiza essa rotina: vitrine, carrinho, cobrança por PIX com QR code, conferência organizada, entrega automática, avaliações, suporte por ticket e painel de vendas (Kex), além de verificação de membros, anti-spam, moderação, registro e proteção contra ataques (Nyx).

## 1.3 Objetivo comercial

Vender **assinaturas mensais** dos bots para donos de servidores e lojas no Discord:

| Plano | Preço atual |
|---|---|
| Kex (a loja) | R$ 29,90 por mês |
| Nyx (a segurança) | R$ 19,90 por mês |
| Kex + Nyx | R$ 39,90 por mês |

O dinheiro das vendas das lojas **não passa pelo Kernyx**: vai direto para a chave PIX (ou para a conta do Mercado Pago) de cada loja. O Kernyx ganha só a mensalidade. Há **7 dias grátis** em qualquer plano e não há fidelidade.

## 1.4 Como o ecossistema funciona

{{diagrama ecossistema | O Kernyx por dentro: a central (com a loja oficial), os bots de cada cliente, o banco de dados e os serviços externos.}}

- A **central** é a instalação do próprio Kernyx. Ela roda o Kex e a Nyx do servidor do Kernyx. O Kex da central também é a **loja oficial**, onde os planos são vendidos, e controla as **licenças** dos clientes.
- Cada **cliente** tem os próprios bots (um Kex e, se contratou, uma Nyx), cada um num processo separado, e os próprios dados (um *schema* separado no mesmo banco PostgreSQL).
- O **site do Kernyx** é um processo opcional que só serve para conectar contas do Mercado Pago e receber os avisos de pagamento dele.
- Tudo roda numa hospedagem, mantido ligado pelo PM2.

## 1.5 Os produtos

### Kex, a loja

Vitrine com categorias e busca, anúncios de produtos em qualquer canal, carrinho, cupons, pagamento por PIX (QR code gerado pelo próprio bot, ou cobrança automática pelo Mercado Pago), entrega automática por mensagem privada (texto, link, chave única, arquivo ou cargo com prazo), avaliações, tickets de suporte, canais de compra privados, painel de vendas, ficha do cliente, promoções relâmpago, variações de produto, sorteios e ranking.

### Nyx, a segurança

Verificação com código em imagem (captcha), barreira para contas novas, trava automática contra invasões, boas-vindas com imagem, anti-spam e anti-golpe, moderação com histórico e castigo automático por avisos, registro do servidor (mensagens apagadas, entradas, saídas, cargos), proteção contra "nuke" (alguém apagando o servidor) com cópia de segurança para restaurar, e painéis de cargos por botão.

## 1.6 Como os dois bots se relacionam

São dois bots separados no Discord (cada um com a sua foto, os seus comandos e as suas permissões), mas da mesma loja eles **compartilham o banco de dados**. Por isso:

- a configuração feita num aparece para o outro (por exemplo, o cargo de suporte);
- tarefas que só precisam rodar uma vez ficam com o Kex (tickets, backups do banco);
- a Nyx reconhece o Kex como bot do Kernyx e não o trata como ataque quando ele apaga um canal de compra.

Uma loja também pode usar um bot só com os dois módulos, mas o recomendado são dois bots.

## 1.7 Públicos

| Público | O que faz com o Kernyx |
|---|---|
| **Cliente do Kernyx** (dono de loja ou de servidor) | Contrata o plano, configura e usa os bots |
| **Equipe da loja** | Confere pagamentos, entrega produtos manuais, atende tickets, modera |
| **Comprador** | Compra na loja, paga o PIX, recebe a entrega, abre ticket |
| **Membro do servidor** | Passa pela verificação da Nyx e segue as regras do servidor |
| **Equipe do Kernyx** | Vende e ativa os planos, dá suporte, mantém os bots no ar |

## 1.8 Como um cliente usa o Kernyx, do começo ao fim

1. Entra no servidor do Kernyx e compra um plano na loja oficial (ou pede o teste grátis por ticket).
2. Paga o PIX; a equipe confere e confirma. O cliente recebe o cargo do plano e o prazo de ativação (até 72 horas).
3. Informa o ID do servidor dele pelo botão **Informar meu servidor**. A equipe cria os bots com o nome e a foto da loja e manda os convites.
4. Adiciona os bots. Os comandos aparecem sozinhos e ele recebe no privado os primeiros passos.
5. Monta a loja (`/config instalar`, chave PIX, produtos) e a segurança (`/seguranca instalar`).
6. Vende. A cada mês renova o plano pela loja oficial (é lembrado 3 dias antes).
