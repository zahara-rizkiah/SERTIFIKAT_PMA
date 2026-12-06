/* =========================================================
   login.js — autentikasi admin Studio Sertifikat PMA
   ========================================================= */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);

  function show(id) {
    ["loadingView", "errorView", "setupView", "loginView"].forEach((key) => {
      const el = $(key);
      if (el) el.hidden = key !== id;
    });
  }

  function setError(id, message) {
    const el = $(id);
    if (!el) return;
    if (message) {
      el.textContent = message;
      el.hidden = false;
    } else {
      el.hidden = true;
      el.textContent = "";
    }
  }

  async function postJson(path, body) {
    const res = await fetch(path, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body || {})
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    return { status: res.status, data: data || {} };
  }

  function messageFor(code) {
    const map = {
      invalid_password: "Password salah. Coba lagi.",
      too_many_attempts: "Terlalu banyak percobaan. Tunggu sekitar 15 menit lalu coba lagi.",
      password_too_short: "Password minimal 8 karakter.",
      password_too_long: "Password terlalu panjang.",
      already_configured: "Password admin sudah dibuat. Silakan masuk.",
      setup_required: "Password admin belum dibuat.",
      unauthorized: "Sesi berakhir. Silakan masuk kembali."
    };
    return map[code] || "Terjadi kesalahan. Coba lagi.";
  }

  function busy(button, on, label) {
    if (!button) return;
    if (on) {
      button.dataset.label = button.textContent;
      button.textContent = label;
      button.disabled = true;
    } else {
      button.textContent = button.dataset.label || button.textContent;
      button.disabled = false;
    }
  }

  function initToggles() {
    document.querySelectorAll("[data-pw-toggle]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = $(btn.getAttribute("data-pw-toggle"));
        if (!input) return;
        const showPw = input.type === "password";
        input.type = showPw ? "text" : "password";
        btn.textContent = showPw ? "Sembunyi" : "Lihat";
      });
    });
  }

  function initSetup() {
    const form = $("setupForm");
    form.addEventListener("submit", async (evt) => {
      evt.preventDefault();
      setError("setupError", "");
      const password = $("setupPassword").value;
      const confirm = $("setupConfirm").value;
      if (password.length < 8) {
        setError("setupError", "Password minimal 8 karakter.");
        $("setupPassword").focus();
        return;
      }
      if (password !== confirm) {
        setError("setupError", "Ulangi password dengan tepat.");
        $("setupConfirm").focus();
        return;
      }
      const button = form.querySelector("button[type=submit]");
      busy(button, true, "Menyimpan…");
      try {
        const { status, data } = await postJson("/api/auth/setup", { password });
        if (status === 201 && data.ok) {
          location.replace("/");
          return;
        }
        if (data.error === "already_configured") {
          location.reload();
          return;
        }
        setError("setupError", messageFor(data.error));
      } catch (e) {
        setError("setupError", "Server tidak merespons. Coba lagi.");
      }
      busy(button, false);
    });
  }

  function initLogin() {
    const form = $("loginForm");
    form.addEventListener("submit", async (evt) => {
      evt.preventDefault();
      setError("loginError", "");
      const password = $("loginPassword").value;
      const button = form.querySelector("button[type=submit]");
      busy(button, true, "Memeriksa…");
      try {
        const { status, data } = await postJson("/api/auth/login", { password });
        if (status === 200 && data.ok) {
          location.replace("/");
          return;
        }
        if (data.error === "setup_required") {
          location.reload();
          return;
        }
        setError("loginError", messageFor(data.error));
      } catch (e) {
        setError("loginError", "Server tidak merespons. Coba lagi.");
      }
      busy(button, false);
    });
  }

  async function init() {
    initToggles();
    initSetup();
    initLogin();

    if (/(^|\.)github\.io$/i.test(location.hostname)) {
      const previewLink = $("previewStudioLink");
      if (previewLink) previewLink.hidden = false;
    }

    try {
      const res = await fetch("/api/auth/status", { headers: { Accept: "application/json" } });
      const data = await res.json();
      if (!data || !data.ok) {
        show("errorView");
        return;
      }
      if (data.authenticated) {
        location.replace("/");
        return;
      }
      if (data.configured) {
        show("loginView");
        $("loginPassword").focus();
      } else {
        show("setupView");
        $("setupPassword").focus();
      }
    } catch (e) {
      show("errorView");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
