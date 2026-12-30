// The review stays in memory. Only the two edited fields are handed to Calm.
(() => {
  "use strict";
  const labels = {
    heading: [
      "Review before sending",
      "Vérifier avant l’envoi",
      "Revisar antes del envío",
    ],
    where: [
      "Google Gemini will receive the text below. Edit or remove confidential information first.",
      "Google Gemini recevra le texte ci-dessous. Modifiez ou retirez les informations confidentielles avant l’envoi.",
      "Google Gemini recibirá el texto de abajo. Edita o elimina los datos confidenciales antes de enviarlo.",
    ],
    prompt: ["Instructions", "Consigne", "Instrucciones"],
    text: ["Reference text", "Texte de référence", "Texto de referencia"],
    mask: [
      "Mask email addresses",
      "Masquer les adresses e-mail",
      "Ocultar correos electrónicos",
    ],
    clear: ["Remove reference", "Retirer la référence", "Quitar referencia"],
    send: ["Send to Gemini", "Envoyer à Gemini", "Enviar a Gemini"],
    cancel: ["Cancel", "Annuler", "Cancelar"],
    warning: [
      "Review names, numbers and secrets manually. Email detection can miss some addresses.",
      "Vérifiez aussi les noms, numéros et secrets. Certaines adresses peuvent échapper à la détection.",
      "Revisa nombres, números y secretos. Algunas direcciones pueden quedar sin detectar.",
    ],
    locked: [
      "Your administrator has disabled Gemini. Local tools remain available.",
      "Votre administrateur a désactivé Gemini. Les outils locaux restent disponibles.",
      "Tu administrador ha desactivado Gemini. Las herramientas locales siguen disponibles.",
    ],
    reminder: [
      "You can edit the text before sending it to Google Gemini.",
      "Vous pourrez modifier le texte avant son envoi à Google Gemini.",
      "Podrás editar el texto antes de enviarlo a Google Gemini.",
    ],
  };
  const message = (key) =>
    labels[key][{ fr: 1, es: 2 }[document.documentElement.lang] || 0];
  const mask = (value) =>
    value.replace(
      /[\p{L}\p{N}._%+'-]{1,128}@[\p{L}\p{N}.-]{1,253}\.[\p{L}]{2,63}/gu,
      "[email]",
    );
  function review(prompt, text) {
    if (document.getElementById("calm-review")) return Promise.resolve(null);
    const dialog = document.createElement("dialog");
    dialog.id = "calm-review";
    dialog.setAttribute("aria-labelledby", "calm-review-title");
    dialog.innerHTML = `
      <h2 id="calm-review-title" tabindex="-1">${message("heading")}</h2>
      <p>${message("where")}</p>
      <label>${message("prompt")}<textarea rows="2" maxlength="3000" spellcheck="false" autocomplete="off"></textarea></label>
      <label>${message("text")}<textarea rows="6" maxlength="100000" spellcheck="false" autocomplete="off"></textarea></label>
      <div class="review-tools">
        <button type="button" class="act" data-mask>${message("mask")}</button>
        <button type="button" class="act" data-clear>${message("clear")}</button>
      </div>
      <small>${message("warning")}</small>
      <div class="review-controls">
        <button type="button" class="act" data-cancel>${message("cancel")}</button>
        <button type="button" class="act blue" data-send>${message("send")}</button>
      </div>`;
    const [q, excerpt] = dialog.querySelectorAll("textarea");
    const button = (action) => dialog.querySelector("[data-" + action + "]");
    q.value = prompt;
    excerpt.value = text;
    const update = () => {
      button("send").disabled =
        !q.value.trim() ||
        q.value.length > 3000 ||
        excerpt.value.length > 100000;
      button("clear").disabled = !excerpt.value;
    };
    update();
    dialog.oninput = update;
    dialog.addEventListener("keydown", (e) => e.stopPropagation());
    dialog.addEventListener("click", (e) => e.stopPropagation());
    button("mask").onclick = () => {
      for (const field of [q, excerpt]) field.value = mask(field.value);
      update();
    };
    button("clear").onclick = () => {
      excerpt.value = "";
      update();
    };
    return new Promise((resolve) => {
      let result = null;
      dialog.addEventListener(
        "close",
        () => {
          q.value = excerpt.value = "";
          dialog.remove();
          resolve(result);
        },
        { once: true },
      );
      button("cancel").onclick = () => dialog.close();
      button("send").onclick = () => {
        update();
        if (button("send").disabled || !dialog.open) return;
        result = { prompt: q.value, text: excerpt.value, reviewed: true };
        dialog.close();
      };
      document.body.append(dialog);
      dialog.showModal();
      dialog.querySelector("h2").focus();
    });
  }
  window.AtlasSendReview = { review, message };
})();
