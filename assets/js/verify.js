/* =========================================================
   verify.js — halaman verifikasi publik
   ========================================================= */
(function () {
  "use strict";

  const dict = {
    id: {
      brandSub: "Halaman verifikasi resmi",
      backToApp: "Buka Studio",
      loading: "Memeriksa sertifikat…",
      notFoundTitle: "Sertifikat tidak ditemukan",
      notFoundText: "Kode verifikasi tidak terdaftar. Periksa kembali tautan atau kode yang Anda pindai.",
      errorTitle: "Verifikasi belum dapat dilakukan",
      errorText: "Server verifikasi tidak merespons. Coba muat ulang halaman ini.",
      verified: "Sertifikat terverifikasi",
      certificate: "Data sertifikat",
      name: "Nama",
      certNo: "No. sertifikat",
      category: "Kategori",
      eventName: "Nama kegiatan",
      identity: "Identitas",
      institution: "Institusi",
      date: "Tanggal",
      issuedAt: "Diterbitkan",
      code: "Kode verifikasi",
      status: "Status",
      validStatus: "Valid & terdaftar",
      copyLink: "Salin tautan verifikasi",
      print: "Cetak halaman",
      checkTitle: "Cek sertifikat lain",
      checkText: "Masukkan kode verifikasi atau nomor sertifikat yang tertera pada sertifikat.",
      checkPlaceholder: "Kode verifikasi / no. sertifikat",
      check: "Periksa",
      footNote: "Halaman ini menampilkan data yang tercatat saat sertifikat diterbitkan.",
      copied: "Tautan verifikasi disalin",
      copyFail: "Tidak bisa menyalin tautan. Salin manual dari kolom kode verifikasi.",
      invalidCode: "Masukkan kode verifikasi terlebih dahulu."
    },
    en: {
      brandSub: "Official verification page",
      backToApp: "Open Studio",
      loading: "Checking certificate…",
      notFoundTitle: "Certificate not found",
      notFoundText: "The verification code is not registered. Please check the link or code you scanned.",
      errorTitle: "Verification is unavailable",
      errorText: "The verification server is not responding. Try reloading this page.",
      verified: "Verified certificate",
      certificate: "Certificate details",
      name: "Name",
      certNo: "Certificate no.",
      category: "Category",
      eventName: "Event name",
      identity: "Identity",
      institution: "Institution",
      date: "Date",
      issuedAt: "Issued",
      code: "Verification code",
      status: "Status",
      validStatus: "Valid & registered",
      copyLink: "Copy verification link",
      print: "Print page",
      checkTitle: "Check another certificate",
      checkText: "Enter the verification code or certificate number shown on the certificate.",
      checkPlaceholder: "Verification code / certificate no.",
      check: "Check",
      footNote: "This page shows the data recorded when the certificate was issued.",
      copied: "Verification link copied",
      copyFail: "Could not copy the link. Copy it manually from the verification code field.",
      invalidCode: "Enter a verification code first."
    }
  };

  const MONTHS = {
    id: ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"],
    en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
  };

  const CATEGORY_LABELS = {
    id: { peserta: "Peserta", pemateri: "Pemateri", mc: "MC", moderator: "Moderator" },
    en: { peserta: "Participant", pemateri: "Speaker", mc: "MC", moderator: "Moderator" }
  };

  let lang = "id";
  let certificate = null;
  const $ = (id) => document.getElementById(id);

  function t(key) {
    return (dict[lang] && dict[lang][key]) || dict.id[key] || key;
  }

  function applyLang() {
    document.documentElement.lang = lang;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-ph]").forEach((el) => {
      el.setAttribute("placeholder", t(el.getAttribute("data-i18n-ph")));
    });
    document.querySelectorAll("[data-lang]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.getAttribute("data-lang") === lang);
    });
    if (certificate) renderCertificate(certificate);
  }

  function parseDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return null;
    return { y: +m[1], m: +m[2], d: +m[3] };
  }

  function formatDate(iso) {
    const p = parseDate(iso);
    if (!p) return "—";
    if (lang === "en") return MONTHS.en[p.m - 1] + " " + p.d + ", " + p.y;
    return p.d + " " + MONTHS.id[p.m - 1] + " " + p.y;
  }

  function formatIssued(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return "—";
    try {
      return new Intl.DateTimeFormat(lang === "en" ? "en-GB" : "id-ID", {
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      }).format(d);
    } catch (e) {
      return d.toLocaleString();
    }
  }

  function showState(name) {
    ["stateLoading", "stateInvalid", "stateError", "stateValid"].forEach((id) => {
      $(id).hidden = id !== name;
    });
  }

  function renderCertificate(cert) {
    $("recipientName").textContent = cert.name || "—";
    $("recipientCategory").textContent = categoryLabel(cert.category);
    $("heroDate").textContent = formatDate(cert.date);
    $("detailName").textContent = cert.name || "—";
    $("detailCertNo").textContent = cert.certNo || "—";
    $("rowCertNo").hidden = !cert.certNo;
    $("detailCategory").textContent = categoryLabel(cert.category);
    $("detailEvent").textContent = cert.event || "—";
    $("rowEvent").hidden = !cert.event;
    $("detailIdentity").textContent = cert.identity || "—";
    $("rowIdentity").hidden = !cert.identity;
    $("detailInstitution").textContent = cert.institution || "—";
    $("rowInstitution").hidden = !cert.institution;
    $("detailDate").textContent = formatDate(cert.date);
    $("detailIssued").textContent = formatIssued(cert.issuedAt);
    $("detailCode").textContent = cert.token || "—";
    document.title = (cert.name || "Verifikasi") + " — Web Sertifikat PMA";
  }

  function categoryLabel(value) {
    const key = String(value || "").toLowerCase().trim();
    const map = CATEGORY_LABELS[lang] || CATEGORY_LABELS.id;
    return map[key] || value || "—";
  }

  function canonicalLink() {
    if (!certificate || !certificate.token) return location.href;
    return location.origin + "/v/" + certificate.token;
  }

  function getToken() {
    const m = /^\/v\/([^/]+)\/?$/.exec(location.pathname);
    if (m) return decodeURIComponent(m[1]);
    return new URLSearchParams(location.search).get("id") || "";
  }

  function fetchCertificate() {
    const token = getToken();
    if (!token) {
      showState("stateInvalid");
      return;
    }
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 12000) : null;

    fetch("/api/verify/" + encodeURIComponent(token), {
      signal: controller ? controller.signal : undefined,
      headers: { Accept: "application/json" }
    })
      .then((res) => res.json().then((data) => ({ status: res.status, data })).catch(() => ({ status: res.status, data: {} })))
      .then(({ status, data }) => {
        if (timer) clearTimeout(timer);
        if (data && data.valid && data.certificate) {
          certificate = data.certificate;
          renderCertificate(certificate);
          showState("stateValid");
        } else if (status === 404) {
          showState("stateInvalid");
        } else {
          showState("stateError");
        }
      })
      .catch(() => {
        if (timer) clearTimeout(timer);
        showState("stateError");
      });
  }

  let toastTimer = null;
  function toast(msg) {
    let el = document.querySelector(".vtoast");
    if (!el) {
      el = document.createElement("div");
      el.className = "vtoast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-visible"), 2600);
  }

  function normalizeCode(value) {
    const v = String(value || "").trim();
    if (!v) return "";
    const pathMatch = /\/v\/([^/?#]+)/.exec(v);
    if (pathMatch) return decodeURIComponent(pathMatch[1]);
    const idMatch = /[?&]id=([^&#]+)/.exec(v);
    if (idMatch) return decodeURIComponent(idMatch[1]);
    return v;
  }

  function init() {
    try {
      lang = localStorage.getItem("sertifikat-verify-lang") || "id";
    } catch (e) {
      lang = "id";
    }
    if (lang !== "en") lang = "id";

    document.querySelectorAll("[data-lang]").forEach((btn) => {
      btn.addEventListener("click", () => {
        lang = btn.getAttribute("data-lang") === "en" ? "en" : "id";
        try { localStorage.setItem("sertifikat-verify-lang", lang); } catch (e) { /* ignore */ }
        applyLang();
      });
    });

    $("btnCopy").addEventListener("click", () => {
      const link = canonicalLink();
      const done = () => toast(t("copied"));
      const fail = () => toast(t("copyFail"));
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(link).then(done).catch(fail);
      } else {
        try {
          const ta = document.createElement("textarea");
          ta.value = link;
          ta.style.position = "fixed";
          ta.style.opacity = "0";
          document.body.appendChild(ta);
          ta.select();
          document.execCommand("copy");
          ta.remove();
          done();
        } catch (e) {
          fail();
        }
      }
    });

    $("btnPrint").addEventListener("click", () => window.print());

    $("searchForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const code = normalizeCode($("searchInput").value);
      if (!code) {
        toast(t("invalidCode"));
        return;
      }
      location.href = "/verifikasi.html?id=" + encodeURIComponent(code);
    });

    applyLang();
    fetchCertificate();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
