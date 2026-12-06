// Painel do Kernyx: só melhora o que já funciona sem JavaScript.
//  - pede confirmação antes das ações marcadas (data-confirm) e trava o botão ("Enviando…") para não
//    clicar duas vezes;
//  - acompanha um comando da fila (data-command) até o bot terminar, atualizando as etapas;
//  - lê um arquivo .txt de chaves (data-txt-into), uma foto (data-image-into) ou o arquivo de entrega
//    (data-file-into + data-name-into) para dentro do formulário.
"use strict";

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  const question = form.getAttribute("data-confirm");
  if (question && !window.confirm(question)) {
    event.preventDefault();
    return;
  }
  for (const button of form.querySelectorAll("button[type=submit]")) {
    button.disabled = true;
    button.classList.add("sending");
    button.textContent = "Enviando…";
  }
});

/** Etapas da tela de acompanhamento: a última vira "Feito" (verde) ou o erro (vermelho). */
function finishSteps(box, ok) {
  const steps = box.closest(".panel-body")?.querySelectorAll(".steps li") ?? [];
  steps.forEach((li, i) => {
    const dot = li.querySelector(".dot");
    const last = i === steps.length - 1;
    li.className = last ? (ok ? "now" : "fail") : "done";
    if (dot) dot.className = `dot ${last ? (ok ? "dot-ok" : "dot-bad") : "dot-ok"}`;
    if (last) li.lastChild.textContent = ok ? "Feito" : "Não deu certo";
  });
}

function watchCommand(box) {
  const url = box.getAttribute("data-command");
  if (!url) return;
  let tries = 0;
  const tick = async () => {
    tries += 1;
    try {
      const response = await fetch(url, { headers: { accept: "application/json" }, credentials: "same-origin" });
      const data = await response.json();
      if (data && data.status && data.status !== "PENDING" && data.status !== "RUNNING") {
        const ok = data.status === "DONE";
        const text = box.querySelector("p");
        if (text) text.textContent = data.message || "Pronto.";
        box.className = `result ${ok ? "result-ok" : "result-bad"} status-box`;
        const use = box.querySelector("use");
        if (use) use.setAttribute("href", ok ? "#i-check" : "#i-x");
        finishSteps(box, ok);
        if (data.link && typeof data.link.href === "string" && data.link.href.startsWith("https://")) {
          // Algo para abrir (anúncio, conexão do Mercado Pago): mostra o botão e fica na página.
          const link = document.createElement("a");
          link.className = "btn btn-primary";
          link.href = data.link.href;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = data.link.label || "Abrir";
          link.insertAdjacentHTML("beforeend", '<svg class="i" aria-hidden="true"><use href="#i-external"></use></svg>');
          const line = document.createElement("p");
          line.appendChild(link);
          box.after(line);
          return;
        }
        const back = data.next || box.getAttribute("data-back");
        if (data.status === "DONE" && back && /^\/(?!\/)/.test(back)) setTimeout(() => window.location.assign(back), 1200);
        return;
      }
    } catch {
      // Sem rede agora: tenta de novo.
    }
    if (tries < 90) setTimeout(tick, tries < 10 ? 700 : 2000);
  };
  setTimeout(tick, 500);
}
for (const box of document.querySelectorAll("[data-command]")) watchCommand(box);

for (const input of document.querySelectorAll("input[type=file][data-txt-into]")) {
  input.addEventListener("change", async () => {
    const target = document.getElementById(input.getAttribute("data-txt-into"));
    const file = input.files && input.files[0];
    if (!target || !file) return;
    if (file.size > 1024 * 1024) {
      window.alert("Arquivo grande demais: mande até 1 MB de chaves por vez.");
      input.value = "";
      return;
    }
    const text = await file.text();
    target.value = target.value ? `${target.value.trimEnd()}\n${text}` : text;
  });
}

/** Lê um arquivo do computador para um campo escondido do formulário (o servidor confere tudo de novo). */
function readInto(input, targetAttr, maxBytes, tooBig) {
  input.addEventListener("change", () => {
    const target = document.getElementById(input.getAttribute(targetAttr));
    const nameTarget = document.getElementById(input.getAttribute("data-name-into") || "");
    const file = input.files && input.files[0];
    if (!target || !file) return;
    if (file.size > maxBytes) {
      window.alert(tooBig);
      input.value = "";
      target.value = "";
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      target.value = String(reader.result || "");
      if (nameTarget) nameTarget.value = file.name;
    };
    reader.readAsDataURL(file);
  });
}
for (const input of document.querySelectorAll("input[type=file][data-image-into]")) readInto(input, "data-image-into", 5 * 1024 * 1024, "Foto grande demais: até 5 MB.");
for (const input of document.querySelectorAll("input[type=file][data-file-into]")) readInto(input, "data-file-into", 8 * 1024 * 1024, "Arquivo grande demais: até 8 MB.");
