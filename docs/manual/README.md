# Manual oficial do Kernyx: como editar e gerar

O PDF pronto é o arquivo [Kernyx-Manual.pdf](Kernyx-Manual.pdf). Esta pasta tem tudo para atualizar o livro.

## Arquivos

| Caminho | O que é |
|---|---|
| `capitulos/*.md` | O texto, um arquivo Markdown por capítulo, na ordem do nome |
| `diagramas/*.svg` | Os diagramas (desenhados à mão em SVG) |
| `estilo.css` | O visual: A4, capa, sumário, cabeçalho, rodapé, tabelas e quadros |
| `ferramentas/ver-paginas.ps1` | Converte páginas do PDF em imagens, para conferir o visual sem abrir o PDF (Windows) |
| `Kernyx-Manual.pdf` | O livro gerado |
| `Kernyx-Manual.html` | A versão HTML gerada junto (fora do Git) |

O gerador fica em `src/scripts/manual.ts` (e `src/scripts/manual-comandos.ts`, que lê os comandos de cada bot).

## Gerar

```bash
npm run manual
```

Precisa do Microsoft Edge ou do Google Chrome instalado (`CHROME_PATH` aponta para outro navegador). O gerador:

1. lê os capítulos e troca as diretivas `{{...}}` pelas partes geradas do código;
2. confere se **todos os comandos** do Kex e da Nyx foram documentados (se faltar algum, para com erro; `--sem-checagem` ignora);
3. imprime o PDF uma vez para descobrir em que página cai cada título, escreve os números no sumário e no índice e imprime de novo.

## Escrever

Markdown comum: títulos (`#` capítulo, `##` seção, `###` comando ou subseção), parágrafos, listas, tabelas, blocos de código, **negrito**, *itálico*, `código` e links `https://`. Links para arquivos do projeto aparecem como texto (não funcionam no PDF).

Quadros de destaque: uma citação (`>`) que começa com um destes símbolos:

| Começo | Quadro |
|---|---|
| `> 💡` | Dica (verde) |
| `> ⚠️` | Atenção (laranja) |
| `> 💼` | Decisão comercial (amarelo) |
| `> ⚖️` | Revisão jurídica (roxo) |
| `>` sem símbolo | Nota (azul) |

HTML direto também funciona (por exemplo, `<div class="summary-box"><p>...</p></div>` para o resumo no início do capítulo).

## Diretivas

| Diretiva | Gera |
|---|---|
| `{{params /comando subcomando}}` | Bot, quem vê o comando e a tabela de parâmetros (obrigatória para cada comando) |
| `{{resumo-comandos kex}}` / `{{resumo-comandos nyx}}` | Tabela de todos os comandos do bot |
| `{{diagrama nome \| legenda}}` | O diagrama `diagramas/nome.svg` com a legenda |
| `{{gerado tabelas}}` | As tabelas do banco (do `prisma/schema.prisma`) |
| `{{gerado rotas}}` | Botões, menus e formulários (do `router.ts`) |
| `{{gerado tarefas}}` | As tarefas automáticas (do `jobs/index.ts`) |
| `{{gerado variaveis}}` | As variáveis de ambiente (do `.env.example`) |
| `{{gerado auditoria}}` | Os eventos do registro |
| `{{gerado erros}}` | Todas as mensagens de erro, por parte do código |
| `{{gerado permissoes}}` | As permissões dos convites dos bots |

## Nova versão

1. Edite os capítulos (e mude `VERSION` em `src/scripts/manual.ts` se for uma versão nova).
2. Salve no Git, para a capa mostrar o commit de base sem "alterações locais".
3. `npm run manual` e confira algumas páginas:

```bash
powershell -ExecutionPolicy Bypass -File docs\manual\ferramentas\ver-paginas.ps1 -Pdf docs\manual\Kernyx-Manual.pdf -Saida C:\temp\paginas -Paginas "1,2,3"
```

4. Salve o PDF no Git.
