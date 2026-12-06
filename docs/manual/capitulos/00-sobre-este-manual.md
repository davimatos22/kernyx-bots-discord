# Sobre este manual

Este é o manual oficial do **Kernyx**, o conjunto de bots para Discord formado pelo **Kex** (loja) e pela **Nyx** (segurança). Ele foi escrito para que alguém que nunca viu o Kernyx consiga entender, usar, operar e manter a plataforma inteira consultando só este livro.

## Para quem é cada parte

| Você é... | Comece por |
|---|---|
| Dono de uma loja que usa os bots | Capítulos 1, 2, 3 (comandos), 4 (vendas) e 6 (suporte) |
| Equipe de atendimento de uma loja | Capítulos 3, 4 e 6 |
| Equipe do Kernyx (vende e ativa os planos) | Capítulos 7, 11 e o Guia do Kernyx do capítulo 9 |
| Quem instala e mantém o sistema | Capítulos 8, 9 e 10 e os apêndices |
| Quem decide os rumos do produto | Capítulos 1, 11 e 12 |

## Como este manual foi feito

- Tudo aqui descreve o que **existe no código**. Quando algo ainda não funciona de verdade (por exemplo, o Mercado Pago, que nunca foi testado com a API real), o texto diz isso claramente.
- As tabelas de parâmetros dos comandos, das tabelas do banco, dos botões, das tarefas automáticas, das variáveis de ambiente e das mensagens de erro são **geradas a partir do próprio código** a cada nova versão deste livro. O gerador se recusa a montar o livro se algum comando ficar sem explicação.
- Nenhum token, senha, chave ou link secreto aparece neste livro.

## Convenções

- `/comando subcomando opção:valor` é como se digita um comando de barra no Discord. Exemplo: `/admin produto criar nome:VIP preco:19,90`.
- Um nome entre colchetes de destaque, como **Já paguei**, é um botão.
- Valores em dinheiro aparecem em reais (R$ 19,90); dentro do sistema são guardados em centavos (1990).
- Horários: o sistema guarda tudo no horário universal (UTC) e o Discord mostra no fuso de quem está vendo.

Os quadros coloridos marcam:

> 💡 **Dica:** um jeito mais fácil de fazer algo.

> ⚠️ **Atenção:** algo que pode dar errado ou ter consequência.

> 💼 **Decisão comercial:** algo que depende de uma escolha do dono do Kernyx.

> ⚖️ **Revisão jurídica:** um ponto que um advogado deve confirmar.

## Como gerar uma nova versão

O texto fica em `docs/manual/capitulos/` (um arquivo Markdown por capítulo) e os diagramas em `docs/manual/diagramas/`. Depois de editar, rode:

```bash
npm run manual
```

O PDF sai em `docs/manual/Kernyx-Manual.pdf`. É preciso ter o Microsoft Edge ou o Google Chrome instalado.
