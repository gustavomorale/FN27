/* FN · Desafio Reset Metabólico · página iiii (sem dependências) */
(function () {
  "use strict";

  // Para onde vai quem se inscreve. CONFIRMAR: deve ser o mesmo destino do formulário do WordPress.
  var OBRIGADO = "/obrigado-reset-metabolico-v3/";
  var ENDPOINT = "/api/lead";

  var qs = new URLSearchParams(location.search);
  var UTM = ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term", "fbclid"];
  function utms() { var o = {}; UTM.forEach(function (k) { if (qs.get(k)) o[k] = qs.get(k); }); return o; }

  // Mesmos eventos para GTM (dataLayer) e Pixel, se o Pixel estiver na página
  function track(event, params) {
    try { (window.dataLayer = window.dataLayer || []).push(Object.assign({ event: event }, params || {})); } catch (e) {}
    try { if (window.fbq) window.fbq("track", event, params || {}); } catch (e) {}
  }

  // Formulário
  var form = document.getElementById("participar");
  var email = document.getElementById("email");
  var msg = document.getElementById("form-msg");
  var btn = form.querySelector("button[type=submit]");

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var val = email.value.trim();
    var ok = val !== "" && email.checkValidity();
    email.setAttribute("aria-invalid", ok ? "false" : "true");
    if (!ok) { msg.textContent = "Confira o seu e-mail."; msg.className = "form-msg err"; email.focus(); return; }

    btn.disabled = true; msg.textContent = "Enviando…"; msg.className = "form-msg";
    var payload = Object.assign({ email: val, page: location.pathname, form: "iiii" }, utms());

    fetch(ENDPOINT, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
      .then(function (r) { if (!r.ok) throw new Error(r.status); })
      .then(function () {
        track("Lead", { content_name: "Reset Metabólico" });
        var next = new URL(OBRIGADO, location.href);
        var u = utms(); Object.keys(u).forEach(function (k) { next.searchParams.set(k, u[k]); });
        setTimeout(function () { location.href = next.toString(); }, 250); // tempo para o Pixel/GTM enviarem
      })
      .catch(function () {
        btn.disabled = false;
        msg.textContent = "Não conseguimos enviar agora. Tente de novo em instantes.";
        msg.className = "form-msg err";
      });
  });

  // Botões "#participar": rola até o formulário e foca o e-mail
  document.querySelectorAll('a[href="#participar"]').forEach(function (a) {
    a.addEventListener("click", function () { setTimeout(function () { email.focus({ preventScroll: true }); }, 500); });
  });

  // Lightbox dos depoimentos
  var dlg = document.getElementById("lightbox");
  if (dlg && dlg.showModal) {
    var big = dlg.querySelector("img");
    document.getElementById("gallery").addEventListener("click", function (e) {
      var a = e.target.closest("a"); if (!a) return;
      e.preventDefault(); big.src = a.href; dlg.showModal();
    });
    dlg.addEventListener("click", function () { dlg.close(); });
  }
})();
