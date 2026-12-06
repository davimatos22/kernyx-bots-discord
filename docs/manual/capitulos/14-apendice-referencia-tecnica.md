# Apêndice A. Referência técnica gerada do código

<div class="summary-box"><p>Tudo neste apêndice é gerado automaticamente a partir do código, a cada nova versão do manual: as permissões dos convites, as tabelas do banco, os botões e formulários, as tarefas automáticas e as mensagens de erro. Se algo mudar no código, basta rodar <code>npm run manual</code>.</p></div>

## A.1 Permissões pedidas nos convites

{{gerado permissoes}}

## A.2 Tabelas do banco de dados

Uma por modelo do `prisma/schema.prisma`, com as colunas e as observações do próprio esquema. Relações entre tabelas aparecem no diagrama do capítulo 8.

{{gerado tabelas}}

## A.3 Botões, menus e formulários

Cada identificador é o começo do `customId` (formato `area:acao:argumentos`) e a função que o atende. "Funciona na DM" indica os que também respondem em mensagens privadas.

{{gerado rotas}}

## A.4 Tarefas automáticas

{{gerado tarefas}}

## A.5 Mensagens de erro

Todas as mensagens de erro que o usuário pode ver, agrupadas pela parte do código onde aparecem. "…" marca um trecho que muda (nome do produto, valor etc.).

{{gerado erros}}
