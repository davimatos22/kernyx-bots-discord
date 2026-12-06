# 10. Segurança e administração

<div class="summary-box"><p>As proteções que existem no sistema, como elas funcionam e o que a equipe precisa fazer para manter tudo seguro: permissões, credenciais, pagamentos, registro de eventos, abusos, validação, falhas, backups e recuperação.</p></div>

## 10.1 Permissões administrativas

- **Três níveis no Kex:** administrador da loja (permissão Administrador ou cargo de admin), equipe (+ cargo de suporte) e cliente. Cada ação é conferida **no servidor**, a cada uso, mesmo que o comando esteja escondido.
- **Moderação (Nyx):** cada ação exige a permissão nativa do Discord (Castigar, Expulsar, Banir, Gerenciar mensagens). Ninguém pune a si mesmo, o dono, a Nyx ou alguém com cargo igual ou acima do seu.
- **Hierarquia de cargos:** o bot só dá cargos abaixo do dele, e cargos com permissões de moderação ou administração **não podem ser vendidos** nem usados como cargo de cliente.
- **Menções:** nenhuma mensagem dos bots consegue marcar @everyone, cargos ou pessoas por acidente; só os avisos que precisam marcar alguém (como o cargo de suporte, os ganhadores de um sorteio ou o anúncio com `marcar:`) liberam aquela menção.
- **Servidor autorizado:** cada bot só trabalha no servidor do `DISCORD_GUILD_ID` e sai de qualquer outro.

## 10.2 Proteção de credenciais

| Credencial | Proteção |
|---|---|
| Tokens dos bots | Só no `.env` (fora do Git). O comando de clientes pede o token sem mostrar na tela, para ele não ficar no histórico do terminal. `npm run cliente -- token` troca um token vazado |
| `SECRET_KEY` | Só no `.env`; cópia fora da hospedagem. Deriva chaves diferentes para criptografar, assinar e proteger backups |
| Acessos do Mercado Pago | Criptografados (AES-256-GCM); qualquer alteração é detectada; nunca aparecem no Discord |
| Link do webhook de backups | Só no `.env`; nunca impresso pelos scripts |
| Logs | Campos como token, senha, segredo, autorização e conteúdo de entrega aparecem como `[OCULTO]` |

> ⚠️ **Atenção:** a equipe do Kernyx **nunca** pede senha, código de login ou token pelo chat. Os tokens dos bots dos clientes são criados pela própria equipe, no Developer Portal do Kernyx.

## 10.3 Segurança de pagamentos

- **Preço calculado no servidor**, na hora do pedido (o carrinho guarda só produto e quantidade).
- **Cupom validado de novo** dentro da transação que cria o pedido.
- **Mudanças de situação condicionais:** confirmar, recusar, recuperar, reembolsar e expirar só mudam o pedido se ele estiver na situação esperada. Dois cliques simultâneos não pagam nem entregam duas vezes.
- **PIX manual:** só a equipe confirma, conferindo no banco. Comprovante é só um apoio.
- **Mercado Pago:** só a API, consultada com a conta da loja, confirma (conta, pedido, valor e moeda). Avisos com assinatura inválida são ignorados; criação de cobrança com chave de idempotência; avisos repetidos descartados.
- **Abuso:** no máximo 2 pedidos aguardando pagamento por cliente; espera de 5 segundos entre finalizações; bloqueio de compras para quem age de má-fé.

## 10.4 Registro de eventos (auditoria)

Todo evento importante é gravado na tabela `audit_logs` (quem fez, sobre o quê, quando e um resumo), aparece no log do servidor e, para os tipos relevantes, numa mensagem no canal de logs da equipe. Segredos nunca entram no registro. Os eventos existentes:

{{gerado auditoria}}

Erros inesperados também entram, com o **código** mostrado ao usuário, o lugar (comando ou botão) e um resumo do erro.

## 10.5 Proteção contra abusos

| Proteção | Onde |
|---|---|
| Cliques repetidos (0,6 s) e finalização repetida (5 s) | Todas as interações / checkout |
| "Verificar pagamento" no máximo a cada 5 segundos | Pedidos do Mercado Pago |
| Limites do carrinho (10 produtos, 10 unidades) e de pedidos em aberto (2) | Loja |
| Um ticket aberto por pessoa | Suporte |
| Bloqueio de compras | Ficha do cliente |
| Captcha, idade mínima da conta e trava contra invasão | Nyx |
| Anti-spam (links, golpes, flood, menções) e castigo automático por avisos | Nyx |
| Proteção contra nuke | Nyx |
| Limite de frequência e de tamanho no site | Site do Kernyx |
| Uma cópia de cada bot (trava no banco) | Todos os bots |
| Denúncia, ficha, sinais e suspensão das lojas dos clientes | Central do Kernyx (seção 10.12) |

## 10.6 Validação de entradas

- **Configuração:** todas as variáveis de ambiente são conferidas ao ligar (zod); um erro diz qual variável e por quê. Cada configuração salva no banco é validada campo a campo (um valor corrompido volta ao padrão sem derrubar o resto).
- **Formulários e comandos:** limites de tamanho e de valores em cada campo (o Discord e o bot conferem): preços, quantidades, prazos, códigos de cupom, chaves, chaves PIX (com dígitos verificadores), links `https://`, IDs do Discord.
- **Arquivos:** tamanho máximo (8 MB para entrega, comprovante e foto; 1 MB para o `.txt` de chaves) e tipo (foto: PNG, JPG, GIF ou WEBP).
- **Planilha:** células que começam com `=`, `+`, `-` ou `@` são protegidas contra fórmulas maliciosas.
- **Pedidos de outras pessoas:** "não encontrado" é a mesma mensagem para pedido inexistente e pedido alheio.

## 10.7 Tratamento de falhas

- Tarefas automáticas tentam de novo no próximo ciclo (nunca rodam duas vezes ao mesmo tempo).
- Cargo que não pôde ser dado: a equipe é avisada e o bot tenta de novo a cada 5 minutos.
- Mensagem privada fechada: a entrega continua disponível no pedido.
- Canal de ticket ou de compra que sobrou depois de uma reinicialização: apagado pela tarefa de limpeza.
- Mercado Pago fora do ar: tentativas automáticas; pedidos não ficam presos (seção 5.3).
- Erro inesperado: mensagem com código, log e registro de eventos.

## 10.8 Rotinas de backup

| Backup | Quando | Onde | Quantos |
|---|---|---|---|
| Banco de dados (`pg_dump`, formato compactado) | 1 por dia, com o Kex ligado; ou na hora, com `/config backup` (Discord), `npm run db:backup` (a loja do terminal) ou `npm run cliente -- backup --id ...` / `--todos` (clientes) | `storage/backups` (cada cliente na sua pasta) | 14 mais recentes |
| Cópia criptografada do banco | Junto com cada backup, se `BACKUP_WEBHOOK_URL` estiver configurado | Canal privado de backups no Discord | 14 mais recentes (as antigas são apagadas pelo próprio webhook) |
| Cargos e canais do servidor (Nyx) | 1 por dia, e `/seguranca backup` | Banco de dados | 7 mais recentes |

A cópia criptografada usa uma chave derivada da `SECRET_KEY` (AES-256-GCM). Se o backup passar de 10 MB, ele não cabe no Discord: o canal recebe um aviso para copiar à mão.

**Se a cópia não chegar** (por exemplo, o webhook do canal foi apagado), o backup continua salvo na hospedagem e a central avisa **uma vez** no canal de logs: **☁️ Cópia do backup não guardada**, com o motivo e o que fazer (criar outro webhook e trocar o `BACKUP_WEBHOOK_URL`). O bot tenta mandar a mesma cópia de novo a cada hora e, quando der certo, avisa **☁️ Cópia do backup voltou**. O link do webhook nunca aparece nos avisos. Os bots dos clientes usam o mesmo canal de backups, mas não avisam no canal de logs da loja deles (fica só no log da hospedagem): como o webhook é o mesmo, a falha aparece também no backup da central.

## 10.9 Recuperação de dados

**Banco de dados:**

1. Se o backup veio do canal, baixe o arquivo `.kbak` e abra (precisa da mesma `SECRET_KEY`):

```bash
npm run db:backup -- --abrir kernyx-loja-AAAA-MM-DD_HH-MM.dump.kbak
```

2. Restaure num banco vazio:

```bash
pg_restore -U lojabot -d lojabot loja-AAAA-MM-DD_HH-MM.dump
```

**Servidor do Discord (Nyx):** `/seguranca backup restaurar:true` (ou o botão do alerta de nuke) mostra o que sumiu e recria **só o que falta**, devolvendo os cargos a quem tinha. As configurações dos bots passam a apontar para os canais recriados.

**Pedido:** um pedido encerrado de quem pagou é recuperado com **♻️ Recuperar** (capítulo 4).

## 10.10 Controle de acesso aos canais

| Canal | Quem vê |
|---|---|
| Logs da loja, registro, logs de segurança, backups | Só a equipe (o bot recusa um canal de logs ou de registro que todo mundo vê) |
| Tickets e canais de compra | O cliente, a equipe e o bot |
| Loja e avaliações | Todos (só leitura na loja) |
| Verificação | Quem ainda não se verificou (com `esconder_canais:true`, o resto some para essas pessoas) |

## 10.11 Checklist do administrador

1. Trocar os tokens que já passaram por chat.
2. Guardar a `SECRET_KEY` fora da hospedagem.
3. Ligar a verificação em duas etapas da conta do Discord de toda a equipe.
4. Manter os canais de logs, registro e backups privados.
5. Conferir `/config ver` e `/seguranca ver` depois de mexer em cargos ou canais.
6. Confirmar pagamentos só depois de ver o dinheiro no banco.
7. Conferir de vez em quando se os backups estão chegando no canal.

## 10.12 Uso indevido das lojas dos clientes

Uma loja de cliente pode tentar usar o Kex para golpes ou para vender itens proibidos (contas, Nitro revendido, trapaças, dados pessoais). Como o PIX das vendas vai direto para o vendedor, o Kernyx não segura nem devolve o dinheiro: o que ele pode fazer é **receber a denúncia, conferir e parar as vendas novas** da loja.

| Peça | O que faz |
|---|---|
| **Denúncia** | Nas lojas dos clientes, o comprador vê o link **Denuncie ao Kernyx**. No servidor do Kernyx, o ticket com o assunto **🚨 Denunciar uma loja** pede as provas e orienta o comprador (devolução pelo banco, boletim de ocorrência). |
| **Ficha da loja** | `/config clientes` → **Abrir a ficha de uma loja**. Lê o banco da loja (sem alterar nada): vendas, pagos sem entrega, "Já paguei" não confirmados, reembolsos, trocas da chave PIX, notas baixas, tickets e produtos à venda. |
| **Sinais automáticos** | A cada hora a central confere as lojas e avisa no canal de logs (**⚠️ Sinais numa loja de cliente**, com o botão **Abrir a ficha**). Não repete o mesmo alerta: volta se o número dobrar, se aparecer um produto suspeito novo ou depois de 7 dias. |
| **Suspensão** | Na ficha, **Suspender vendas** (com motivo, só administradores do Kernyx). A loja para de aceitar pedidos novos em até um minuto; os pedidos já feitos continuam; a Nyx mantém só a verificação; o dono recebe o motivo no privado. **Reativar a loja** desfaz. |

### Os sinais

| Sinal | A partir de |
|---|---|
| Produto à venda com palavras de itens proibidos (nitro, contas, cheat, hack, aimbot, CPF, consulta, cartões, gift card...) | 1 produto |
| "Já paguei" que a loja não confirmou (recusados ou vencidos) | 3 em 7 dias |
| Pedidos pagos há mais de 48 horas sem entrega | 3 |
| Reembolsos | 3 em 7 dias |
| Trocas da chave PIX | 3 em 7 dias |
| Avaliações com nota 1 ou 2 (contando as ocultadas pela loja) | 3 em 30 dias |

O "Já paguei" não confirmado é o sinal mais típico de golpe neste sistema: o comprador paga, a loja nunca confirma e o pedido cai sozinho depois do prazo de conferência.

### Regras

- **Nada é suspenso sozinho.** Os sinais só avisam; quem suspende é uma pessoa, com motivo escrito.
- **Quem já pagou não perde nada** com a suspensão: o pedido e a entrega continuam. Por isso, para uso indevido, use a suspensão e não o `npm run cliente -- pausar` (que desliga o bot inteiro).
- O motivo é visto pelo dono e pela equipe da loja: escreva sem dados pessoais de compradores.
- Suspensão e reativação ficam no registro de eventos da central (quem, quando e por quê).
- A escala (o que é leve ou grave) e a devolução da mensalidade em caso de encerramento estão nas diretrizes (capítulo 11), com pontos para decisão comercial e revisão jurídica.
