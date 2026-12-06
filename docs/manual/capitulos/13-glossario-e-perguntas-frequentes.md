# 13. Glossário e perguntas frequentes

## 13.1 Glossário

| Termo | Significado |
|---|---|
| **Ativação** | Preparar e ligar os bots de um cliente depois que ele paga um plano na loja oficial (prazo de até 72 horas) |
| **Anúncio** | Mensagem com um produto publicada num canal, com botões de compra |
| **Backup** | Cópia de segurança do banco (Kex) ou dos cargos e canais (Nyx) |
| **BR Code** | O texto padrão do PIX ("copia e cola"); o mesmo texto vira o QR code |
| **Cargo** | Função no Discord (ex.: VIP, Suporte, Verificado) que libera canais e permissões |
| **Canal de compra** | Canal privado criado para um comprador, onde a compra acontece |
| **Canal de logs** | Canal privado da equipe com avisos de pagamentos, eventos e históricos |
| **Captcha** | Imagem com um código que a pessoa digita para provar que não é robô |
| **Central** | A instalação do próprio Kernyx (`TENANT_ID=kernyx`), com a loja oficial e o controle de licenças |
| **Cliente do Kernyx** | Quem contrata um plano (dono de loja ou de servidor) |
| **Comando de barra** | Comando digitado com `/` no Discord (ex.: `/loja`) |
| **Comprador** | Quem compra numa loja |
| **Components V2** | O visual novo de mensagens do Discord (cartões, imagens e botões) que os bots usam |
| **CRC16** | Conta de conferência no fim do PIX copia e cola |
| **Developer Portal** | Site do Discord onde os aplicativos (bots) são criados |
| **Entrega automática** | Envio do produto pelo bot assim que o pagamento é confirmado |
| **Equipe** | Administradores da loja e o cargo de suporte |
| **Etapa** | Situação da ativação: Aguardando preparação, Em processamento, Pronto para entrega, Ativado |
| **Idempotência** | Repetir a mesma operação sem efeito duplicado (ex.: criar a mesma cobrança duas vezes devolve a mesma) |
| **Intent** | Permissão especial do aplicativo no Developer Portal (ex.: Message Content Intent) |
| **Licença** | Direito de usar os bots, vindo do cargo do plano ou do teste grátis |
| **Loja oficial** | A loja do servidor do Kernyx, onde os planos são vendidos |
| **Migração** | Alteração na estrutura do banco, guardada em `prisma/migrations` |
| **Modal** | Formulário que abre por cima do Discord |
| **Nuke** | Ataque em que alguém apaga canais e cargos ou bane em massa |
| **OAuth / PKCE** | Padrão seguro para autorizar o Kernyx a usar a conta do Mercado Pago sem ver a senha |
| **PM2** | Programa que mantém os bots ligados na hospedagem |
| **Prazo final** | Confirmação do pagamento + 72 horas, na ativação de um plano |
| **Reserva de estoque** | Unidades separadas para um pedido que ainda não foi pago |
| **Schema** | "Pasta" dentro do banco: cada loja tem a sua |
| **SECRET_KEY** | Chave que criptografa os acessos do Mercado Pago e as cópias dos backups |
| **Sinal de vida** | Registro que cada bot grava a cada minuto; a central avisa quando para |
| **Ticket** | Atendimento em canal privado |
| **Token** | Senha do bot no Discord. Nunca compartilhe |
| **Tolerância** | 3 dias depois do vencimento da licença com tudo funcionando |
| **UTC** | Horário universal, usado para guardar as datas |
| **VPS** | Servidor alugado na internet, ligado 24 horas |
| **Webhook** | Endereço que recebe avisos automáticos (do Mercado Pago, ou do bot para o canal de backups) |

## 13.2 Perguntas de clientes (compradores)

**Paguei e o pedido diz que expirou. Perdi o dinheiro?**
Não. Clique em **Preciso de ajuda** no pedido e mande o comprovante. A equipe confere e usa **Recuperar**, que entrega o produto.

**Cliquei em Já paguei e nada aconteceu.**
No PIX manual, a equipe confere o PIX no banco antes de confirmar. Você recebe uma mensagem assim que for confirmado.

**Apaguei a mensagem com a minha chave.**
Abra **Meus pedidos**, escolha o pedido e clique em **Ver entrega**.

**Posso cancelar?**
Enquanto o pedido aguarda pagamento, sim (**Cancelar pedido**). Depois do "Já paguei", fale com a equipe.

**Por que não consigo comprar?**
Pode ser: produto esgotado ou fora da loja, 2 pedidos já aguardando pagamento, cupom inválido, conta bloqueada pela loja ou loja suspensa pelo Kernyx. A mensagem diz o motivo.

**Paguei, a loja não entregou e não responde. E agora?**
Use o link **Denuncie ao Kernyx** (no `/ajuda` ou no pedido) e abra um ticket com o assunto **Denunciar uma loja**. Como o PIX foi direto para o vendedor, peça também a devolução pelo app do seu banco o quanto antes (MED do PIX) e registre um boletim de ocorrência.

## 13.3 Perguntas de lojistas

**O dinheiro passa pelo Kernyx?**
Não. Vai direto para a sua chave PIX (ou para a sua conta do Mercado Pago). O Kernyx cobra só a mensalidade.

**Como sei se o cliente pagou?**
No PIX manual, confira no app do banco e clique em **Confirmar pagamento**. Com o Mercado Pago (quando liberado), a confirmação é automática.

**Posso vender cargo VIP por mês?**
Sim: entrega **Cargo** com o número de dias. O cliente é lembrado 3 dias antes e o cargo sai sozinho no fim.

**Como coloco a foto do produto?**
No cartão do produto, **🖼️ Foto**, e envie a imagem do celular ou do computador.

**O que acontece se o meu plano vencer?**
Você tem 3 dias de tolerância. Depois, o Kex não aceita pedidos novos (os já feitos continuam) e a Nyx mantém só a verificação. Renovou, volta em minutos.

**Quanto tempo leva para o meu bot ficar pronto?**
Até 72 horas corridas depois da confirmação do pagamento, quase sempre menos. Acompanhe em **Meus pedidos** no servidor do Kernyx.

**Os comandos não aparecem.**
O bot registra sozinho ao entrar e ao ligar. Reabra o Discord (Ctrl+R). Se continuar, abra um ticket no Kernyx.

## 13.4 Perguntas de administradores do Kernyx

**Onde vejo as ativações atrasadas?**
`/painel` → **Ativações de planos** (as atrasadas aparecem primeiro, com ⏰).

**Marquei "Ativado" por engano.**
Abra a ativação e clique em **Reabrir (ativado por engano)**. Fica no histórico.

**O cliente pediu reembolso do plano.**
Devolva o PIX no banco e use **Reembolsar** no pedido: o cargo sai e a ativação não concluída fica Cancelada.

**Um bot de cliente parou.**
O `#logs-loja` avisa "Bot fora do ar". Na VPS: `pm2 status` e `pm2 logs NOME`.

**Como restauro um backup?**
Capítulo 10, seção 10.9.

**Chegou uma denúncia de golpe numa loja de cliente.**
`/config clientes` → **Abrir a ficha de uma loja**. Confira os sinais e os pedidos, ouça o dono e, se for o caso, **Suspender vendas** com o motivo. Quem já pagou continua recebendo. Passo a passo no capítulo 10, seção 10.12.

## 13.5 Perguntas de desenvolvedores

**Onde fica a regra X?**
Regras de negócio em `src/modules/<assunto>`; telas em `src/discord/ui`; botões em `src/discord/interactions` (roteados em `router.ts`).

**Como adiciono um comando?**
Crie em `src/discord/commands`, inclua em `commands/index.ts`, documente no capítulo 3 deste manual (o gerador exige) e rode `npm run check`. O bot registra sozinho ao ligar.

**Como mudo o banco?**
Edite `prisma/schema.prisma`, crie a migração em `prisma/migrations/<data>_<nome>/migration.sql` (só aditiva em produção), rode `npx prisma generate` e confira com `prisma migrate diff`. Inclua a tabela nova na limpeza dos testes.

**Como testo sem gastar dinheiro?**
Testes com banco no *schema* `loja_test`, Mercado Pago simulado (`tests/fixtures/fake-mercadopago.ts`) e `npm run ui:check` para as telas.

**Como gero este manual?**
`npm run manual` (precisa do Edge ou do Chrome).
