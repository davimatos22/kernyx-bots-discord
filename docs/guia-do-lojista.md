# Guia do lojista: Kex e Nyx no seu servidor

Bem-vindo ao Kernyx! Este guia mostra o que fazer no primeiro dia. Tudo é feito pelo próprio Discord, com comandos que só os administradores do seu servidor veem.

## 1. Depois da compra

1. Logo depois do pagamento, o Kex te manda no privado o botão **🏠 Informar meu servidor**. Clique e cole o **ID do servidor** onde o bot vai ficar (também dá pelo pedido, em **Meus pedidos**).
   - **Como copiar o ID:** no Discord, ligue o **Modo desenvolvedor** (Configurações → Avançado). Depois clique com o botão direito no ícone do seu servidor (no celular, segure o dedo) → **Copiar ID do servidor**.
   - Na renovação, o servidor da última vez já vem preenchido. Errou? É só clicar em **Trocar servidor**.
2. A gente cria o seu bot (com o nome e a foto da sua loja) e manda, pelo ticket, os links para adicionar o **Kex** (loja) e, se você contratou, a **Nyx** (segurança). Você não precisa mexer em token nenhum.
   - **Prazo:** até **72 horas corridas** depois da confirmação do pagamento (quase sempre bem antes). Você acompanha cada etapa em **Meus pedidos** e recebe uma mensagem a cada mudança. Passou do prazo? Você pode esperar ou cancelar com todo o dinheiro de volta.
3. Ao adicionar, deixe as permissões que o link pede. No servidor, em **Configurações → Cargos**, arraste o cargo do bot para **perto do topo** (acima dos cargos que ele vai dar, como VIP e Verificado).
4. Assim que o bot entra, você (dono do servidor) recebe no privado uma mensagem com os primeiros passos. Perdeu? Use **`/ajuda`** no servidor: ele mostra de novo e marca com ✅ o que já está pronto.
5. Pronto: o seu plano já está ativo. Ele vale 30 dias, e 3 dias antes de vencer você recebe um lembrete com o botão **Renovar agora**.

## 2. Montar a loja (Kex)

| O que fazer | Comando |
|---|---|
| Criar os canais da loja, de logs, de tickets e de carrinhos de uma vez | `/config instalar` |
| Dar o cargo de suporte para quem atende | `/config cargos suporte:@Suporte` |
| Nome, descrição e cor da loja | `/config mensagens` |
| Cadastrar produtos (preço, estoque, o que o cliente recebe) | `/admin produto listar` → **Novo produto** |
| Colocar a foto do produto (do celular ou do computador) | botão **🖼️ Foto** na tela do produto |
| Adicionar muitas chaves de uma vez | botão **📦 Adicionar chaves** → envie um arquivo `.txt` com uma chave por linha |
| Anunciar um produto num canal | botão **Anunciar** na tela do produto |
| Ver vendas e pendências | `/painel` |
| Ver o que falta configurar e todos os comandos | `/ajuda` |

A foto enviada fica guardada numa mensagem do canal de logs. **Não apague essa mensagem**, senão a foto some dos anúncios (é só enviar de novo).

## 3. Como você recebe o dinheiro

Abra **`/config pagamentos`**. Você escolhe entre:

- **PIX manual** (já vem ligado): o cliente paga na sua chave PIX. Você confere no app do banco e clica em **Confirmar pagamento** no canal de logs. Sem taxa.
- **Mercado Pago (automático)**: cada pedido ganha um PIX próprio e o Kex confirma e entrega sozinho, em segundos, de dia e de noite. O Mercado Pago cobra a tarifa dele por venda; o Kernyx não cobra nada por venda.

### Configurar a sua chave PIX (faça isso primeiro)

1. Em `/config pagamentos`, clique em **Configurar PIX**.
2. Escolha o tipo da chave (CPF, CNPJ, e-mail, celular ou chave aleatória), digite a chave, o seu nome e a sua cidade, do jeito que estão no banco.
3. O bot confere a chave e mostra um **QR code de teste de R$ 1,00**: escaneie no app do seu banco e veja se aparece o seu nome. Não precisa pagar.

Pode trocar quando quiser. Os pedidos que já foram feitos continuam com a chave antiga (o cliente paga o PIX que recebeu), e a sua equipe é avisada no canal de logs sempre que a chave muda.

### Ligar o Mercado Pago

1. Tenha uma conta no Mercado Pago com uma **chave PIX cadastrada** no app.
2. Em `/config pagamentos`, clique em **Conectar Mercado Pago**. Abre uma página do Kernyx que leva ao site do Mercado Pago.
3. Entre na **sua** conta do Mercado Pago e autorize. Nós nunca vemos a sua senha, e você não precisa copiar nenhum código.
4. Volte ao Discord e clique em **Testar conexão**. Ele gera um PIX de R$ 1,00 e cancela na hora: ninguém é cobrado.
5. Clique em **Usar Mercado Pago**. Pronto!

O dinheiro de cada venda cai **direto na sua conta** do Mercado Pago. Se quiser voltar ao PIX manual, é só clicar em **Voltar ao PIX manual**. Para trocar de conta, clique em **Conectar outra conta**: os pedidos antigos continuam com a conta antiga.

**Importante:** só conecte a conta pelo botão do `/config pagamentos`. A equipe é avisada no canal de logs sempre que uma conta é conectada. Se aparecer um aviso que ninguém da equipe fez, clique em **Desconectar** e fale com a gente.

## 4. Segurança (Nyx)

| O que fazer | Comando |
|---|---|
| Criar a verificação e esconder o servidor de quem não se verificou | `/seguranca instalar esconder_canais:true` |
| Boas-vindas com imagem | `/seguranca boasvindas canal:#boas-vindas geral:#geral` |
| Anti-spam, anti-golpe e links | `/seguranca automod ligar:true` |
| Registro do servidor (mensagens apagadas, entradas) | `/seguranca registro canal:#registro` |
| Proteção contra ataques | `/seguranca antinuke ligar:true` |
| Ver o que falta ajustar | `/seguranca ver` |

## 5. Se o plano vencer

Você tem **3 dias de tolerância** com tudo funcionando. Depois disso:

- o Kex **não aceita pedidos novos** (os pedidos já feitos continuam: o cliente pode pagar e receber);
- a Nyx mantém só a **verificação**, para ninguém ficar trancado fora do servidor.

É só renovar na loja do Kernyx que tudo volta sozinho em poucos minutos.

## 6. Precisa de ajuda?

Abra um ticket no [servidor do Kernyx](https://discord.gg/qVUznn8JqM). Nunca passe sua senha ou o código de login do Discord ou do Mercado Pago para ninguém, nem para a nossa equipe.
