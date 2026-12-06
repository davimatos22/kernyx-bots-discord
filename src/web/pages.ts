// Páginas do site do Kernyx (conexão do Mercado Pago). HTML simples, sem nada externo:
// nem fontes, nem scripts. Todo texto variável passa por escapeHtml.
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export function page(input: { title: string; message: string; kind: "ok" | "error" | "info"; details?: string[] }): string {
  const accent = input.kind === "ok" ? "#3ecf8e" : input.kind === "error" ? "#f87171" : "#22d3ee";
  const icon = input.kind === "ok" ? "✓" : input.kind === "error" ? "!" : "i";
  const details = (input.details ?? []).map((d) => `<li>${escapeHtml(d)}</li>`).join("");
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(input.title)} · Kernyx</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; padding: 24px 16px;
         background: #070c1b; color: #eaf0ff; font: 400 1.05rem/1.6 "Segoe UI", system-ui, -apple-system, sans-serif; }
  main { width: 100%; max-width: 30rem; background: #0d1430; border: 1px solid #223058; border-radius: 16px; padding: 28px; }
  .mark { font-weight: 800; letter-spacing: -0.03em; color: #a6b3d3; margin: 0 0 18px; }
  .icon { width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; font-weight: 800;
          color: #070c1b; background: ${accent}; margin-bottom: 14px; }
  h1 { font-size: 1.4rem; margin: 0 0 8px; line-height: 1.25; }
  p { margin: 0; color: #a6b3d3; }
  ul { margin: 14px 0 0; padding-left: 1.2rem; color: #a6b3d3; }
  li + li { margin-top: 6px; }
  footer { margin-top: 22px; color: #7584aa; font-size: 0.85rem; }
</style>
</head>
<body>
<main>
  <p class="mark">kernyx</p>
  <div class="icon" aria-hidden="true">${icon}</div>
  <h1>${escapeHtml(input.title)}</h1>
  <p>${escapeHtml(input.message)}</p>
  ${details ? `<ul>${details}</ul>` : ""}
  <footer>Pode fechar esta página e voltar ao Discord.</footer>
</main>
</body>
</html>`;
}
