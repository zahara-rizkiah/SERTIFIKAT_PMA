/* =========================================================
   app.js — Studio Sertifikat
   Alur: unggah template → daftar nama → QR → terbitkan/unduh
   ========================================================= */
(function () {
  "use strict";

  const STORAGE_KEY = "sertifikat-studio-v2";
  const UI_LANG_KEY = "sertifikat-ui-lang";
  const SIDEBAR_KEY = "sertifikat-sidebar-width";
  const SIDEBAR_OPEN_KEY = "sertifikat-sidebar-open";
  const ACTIVE_PROJECT_KEY = "sertifikat-active-project";
  const PROJECTS_DB = "sertifikat-projects";
  const PROJECTS_VERSION = 1;
  const ZOOM_MIN = 0.5;
  const ZOOM_MAX = 3;
  const ZOOM_STEPS = [0.5, 0.67, 0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  const CERT_DPI = 200;
  const NAME_MIN_PT = 16;
  const NAME_MAX_PT = 90;
  const CATEGORIES = ["peserta", "pemateri", "mc", "moderator"];

  const PRESETS = {
    navy: { bg1: "#0a1c34", bg2: "#14335c", line: "#c9a86a", text: "#f6efdd", sub: "#d9c89a", font: "serif" },
    ivory: { bg1: "#fdf8ed", bg2: "#f1e5cc", line: "#a9853b", text: "#2d3a4e", sub: "#7a6540", font: "serif" },
    emerald: { bg1: "#f0f9f4", bg2: "#d8ecdf", line: "#0f6b4f", text: "#14453a", sub: "#3f7a64", font: "sans" },
    blush: { bg1: "#fdf3f0", bg2: "#f6ded7", line: "#a85f63", text: "#4a2f36", sub: "#8a5a60", font: "script" }
  };

  const CERT_TEXT = {
    id: {
      title: "SERTIFIKAT",
      subtitle: "PENGHARGAAN",
      presented: "Diberikan kepada",
      scan: "Pindai untuk verifikasi"
    },
    en: {
      title: "CERTIFICATE",
      subtitle: "OF PARTICIPATION",
      presented: "This certificate is presented to",
      scan: "Scan to verify"
    }
  };

  const CAT_LABELS = {
    id: { peserta: "Peserta", pemateri: "Pemateri", mc: "MC", moderator: "Moderator" },
    en: { peserta: "Participant", pemateri: "Speaker", mc: "MC", moderator: "Moderator" }
  };

  const $ = (id) => document.getElementById(id);

  let state = loadState();
  let templateImage = null;
  let autoVerifyBase = "";
  let lastBoxes = {};
  let openDetailId = null;
  let issuing = false;
  let exporting = false;
  let plainPreview = false;
  let saveTimer = null;
  let renderRaf = 0;
  let fitRaf = 0;
  let statusTimer = null;
  let toastTimer = null;
  let drag = null;
  let galleryRecords = [];
  let galleryProjects = [];
  let editingRecord = null;
  let galleryFullCanvas = null;
  let galleryThumbCanvas = null;
  const galleryThumbCache = new Map();
  let projectDb = null;
  let projectsReady = false;
  let activeProjectId = "";
  let templateDirty = false;
  let projectSaveTimer = null;
  let projectSaveChain = Promise.resolve();

  const loadedScripts = new Map();

  /* ---------------- state ---------------- */

  function todayISO() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, "0");
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }

  function uid() {
    return Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  }

  function clampZoom(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return 1;
    return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(n * 100) / 100));
  }

  function defaultState() {
    return {
      version: 2,
      template: null,
      preset: "navy",
      certLang: "id",
      nameStyle: "auto",
      nameFit: true,
      color: PRESETS.navy.text,
      showQr: true,
      layout: Cert.defaultLayout(),
      settings: {
        prefix: "PMA",
        startNumber: 1,
        numberMode: "auto",
        sharedCertNo: "",
        lockLayout: false,
        previewZoom: 1,
        date: todayISO(),
        eventName: "",
        verifyUrl: ""
      },
      recipients: [],
      current: 0
    };
  }

  function normalizeState(data) {
    const base = defaultState();
    const st = Object.assign(base, data || {});
    st.layout = st.layout || {};
    const layoutDefaults = Cert.defaultLayout();
    ["name", "category", "qr"].forEach((key) => {
      st.layout[key] = Object.assign({}, layoutDefaults[key], st.layout[key] || {});
    });
    st.layout.qr.size = Math.max(0.05, Math.min(0.3, Number(st.layout.qr.size) || layoutDefaults.qr.size));
    st.layout.name.size = Math.max(0.02, Math.min(0.16, Number(st.layout.name.size) || layoutDefaults.name.size));
    st.nameFit = st.nameFit !== false;
    const source = data || {};
    st.settings = Object.assign(base.settings, source.settings || {});
    st.settings.lockLayout = !!st.settings.lockLayout;
    st.recipients = Array.isArray(source.recipients)
      ? source.recipients.map(normalizeRecipient).filter((r) => r.name)
      : [];
    st.current = Math.max(0, Math.min(st.recipients.length - 1, parseInt(st.current, 10) || 0));
    if (st.certLang !== "en") st.certLang = "id";
    if (!st.settings.date) st.settings.date = todayISO();
    if (st.settings.numberMode !== "shared") st.settings.numberMode = "auto";
    st.settings.sharedCertNo = String(st.settings.sharedCertNo || "");
    st.settings.previewZoom = clampZoom(st.settings.previewZoom);
    if (!PRESETS[st.preset]) st.preset = "navy";
    st.recipients.forEach((rec) => {
      if (rec.issued && rec.issued.token) {
        rec.issued.url = rec.issued.url || buildVerifyUrl(rec.issued.token, st.settings);
      }
    });
    return st;
  }

  function loadState() {
    let raw = null;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (e) {
      return defaultState();
    }
    if (!raw) return defaultState();
    try {
      return normalizeState(JSON.parse(raw));
    } catch (e) {
      return defaultState();
    }
  }

  function normalizeRecipient(r) {
    const cat = normalizeCategory(r.category) || "peserta";
    return {
      id: r.id || uid(),
      name: String(r.name || "").replace(/\s+/g, " ").trim(),
      category: cat,
      identity: String(r.identity || ""),
      email: String(r.email || ""),
      institution: String(r.institution || ""),
      issued: r.issued && r.issued.token
        ? {
            token: r.issued.token,
            certNo: r.issued.certNo || "",
            date: r.issued.date || "",
            url: r.issued.url || ""
          }
        : null
    };
  }

  function newRecipient(data) {
    return normalizeRecipient(Object.assign({ id: uid(), category: "peserta" }, data));
  }

  function persist() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    let stored = false;
    const storedState = JSON.parse(JSON.stringify(state));
    try {
      if (projectsReady && storedState.template) {
        storedState.template = { name: storedState.template.name || "", dataUrl: "" };
      }
      localStorage.setItem(STORAGE_KEY, JSON.stringify(storedState));
      stored = true;
    } catch (e) {
      try {
        if (storedState.template) storedState.template = { name: storedState.template.name || "", dataUrl: "" };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(storedState));
        stored = true;
        if (!projectsReady) toast(t("toast.storageFull"), true);
      } catch (e2) {
        stored = false;
      }
    }
    markSaved(stored);
    scheduleProjectSave();
  }

  function persistSoon() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 300);
  }

  function markSaved(ok) {
    const el = $("saveState");
    if (!el) return;
    el.textContent = t(ok ? "saved" : "notSaved");
    el.title = t(ok ? "saved" : "notSaved");
    el.classList.toggle("is-error", !ok);
  }

  /* ---------------- project storage (IndexedDB) ---------------- */

  function openProjectDb() {
    if (!("indexedDB" in window)) return Promise.reject(new Error("no_indexeddb"));
    if (projectDb) return Promise.resolve(projectDb);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(PROJECTS_DB, PROJECTS_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains("projects")) {
          db.createObjectStore("projects", { keyPath: "id" });
        }
        if (!db.objectStoreNames.contains("templates")) {
          db.createObjectStore("templates", { keyPath: "id" });
        }
      };
      req.onsuccess = () => {
        projectDb = req.result;
        resolve(projectDb);
      };
      req.onerror = () => reject(req.error || new Error("project_db_failed"));
    });
  }

  function idbRequest(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("project_db_request_failed"));
    });
  }

  async function idbGet(store, key) {
    const db = await openProjectDb();
    return idbRequest(db.transaction(store, "readonly").objectStore(store).get(key));
  }

  async function idbPut(store, value) {
    const db = await openProjectDb();
    return idbRequest(db.transaction(store, "readwrite").objectStore(store).put(value));
  }

  async function idbDelete(store, key) {
    const db = await openProjectDb();
    return idbRequest(db.transaction(store, "readwrite").objectStore(store).delete(key));
  }

  async function idbAll(store) {
    const db = await openProjectDb();
    return idbRequest(db.transaction(store, "readonly").objectStore(store).getAll());
  }

  function newProjectId() {
    return "prj_" + uid();
  }

  function projectSnapshot() {
    const clean = JSON.parse(JSON.stringify(state));
    delete clean.template;
    return {
      id: activeProjectId,
      event: String(state.settings.eventName || "").trim(),
      templateName: state.template && state.template.name ? state.template.name : "",
      updatedAt: new Date().toISOString(),
      state: clean
    };
  }

  async function saveActiveProject(forceTemplate) {
    if (!projectsReady || !activeProjectId) return null;
    const snapshot = projectSnapshot();
    await idbPut("projects", snapshot);
    if (forceTemplate || templateDirty) {
      if (state.template && state.template.dataUrl) {
        await idbPut("templates", {
          id: activeProjectId,
          name: state.template.name || "Template",
          dataUrl: state.template.dataUrl,
          updatedAt: snapshot.updatedAt
        });
      } else {
        await idbDelete("templates", activeProjectId);
      }
      templateDirty = false;
    }
    return snapshot;
  }

  function queueProjectSave(forceTemplate) {
    if (!projectsReady || !activeProjectId) return Promise.resolve(null);
    projectSaveChain = projectSaveChain
      .then(() => saveActiveProject(forceTemplate))
      .catch((err) => {
        console.error("[project-save]", err);
        markSaved(false);
        return null;
      });
    return projectSaveChain;
  }

  function scheduleProjectSave() {
    if (!projectsReady || !activeProjectId) return;
    if (projectSaveTimer) clearTimeout(projectSaveTimer);
    projectSaveTimer = setTimeout(() => {
      projectSaveTimer = null;
      queueProjectSave(false);
    }, 450);
  }

  async function flushProjectSave() {
    if (!projectsReady || !activeProjectId) return;
    if (projectSaveTimer) {
      clearTimeout(projectSaveTimer);
      projectSaveTimer = null;
    }
    await queueProjectSave(false);
  }

  async function readProject(projectId) {
    const snapshot = await idbGet("projects", projectId);
    if (!snapshot) return null;
    const template = await idbGet("templates", projectId);
    const projectState = normalizeState(snapshot.state || {});
    projectState.template = template && template.dataUrl
      ? { name: template.name || snapshot.templateName || "Template", dataUrl: template.dataUrl }
      : null;
    return { snapshot, state: projectState };
  }

  function setActiveProjectId(projectId) {
    activeProjectId = projectId;
    try { localStorage.setItem(ACTIVE_PROJECT_KEY, projectId); } catch (e) { /* ignore */ }
  }

  function applyStateToUi() {
    $("certPrefix").value = state.settings.prefix || "PMA";
    $("startNumber").value = state.settings.startNumber || 1;
    $("sharedCertNo").value = state.settings.sharedCertNo || "";
    applyNumberModeUi();
    $("certDate").value = state.settings.date || todayISO();
    $("eventName").value = state.settings.eventName || "";
    $("verifyUrl").value = state.settings.verifyUrl || "";
    $("nameInput").value = "";
    applyPreviewZoom();
    applyTemplateUi();
    applyLayoutUi();
    renderRecipientList();
    render();
    updateIssueStatus();
  }

  async function applyProjectState(projectId, selectIndex) {
    const data = await readProject(projectId);
    if (!data) return false;
    state = data.state;
    setActiveProjectId(projectId);
    if (typeof selectIndex === "number" && selectIndex >= 0 && selectIndex < state.recipients.length) {
      state.current = selectIndex;
    }
    templateDirty = false;
    await initTemplate();
    applyStateToUi();
    persist();
    return true;
  }

  async function switchProject(projectId, selectIndex) {
    if (!projectId) return;
    if (projectId === activeProjectId) {
      closeModal("galleryModal");
      return;
    }
    await flushProjectSave();
    const ok = await applyProjectState(projectId, selectIndex);
    if (!ok) {
      toast(t("toast.projectLoadFail"), true);
      return;
    }
    closeModal("galleryModal");
    toast(t("toast.projectLoaded", { name: state.settings.eventName || t("noEvent") }));
  }

  async function createProject() {
    await flushProjectSave();
    const st = normalizeState({
      version: 2,
      template: state.template ? { name: state.template.name || "", dataUrl: state.template.dataUrl } : null,
      preset: state.preset,
      certLang: state.certLang,
      nameStyle: state.nameStyle,
      nameFit: state.nameFit !== false,
      color: state.color,
      showQr: state.showQr,
      layout: JSON.parse(JSON.stringify(state.layout)),
      settings: Object.assign({}, state.settings, {
        numberMode: "auto",
        sharedCertNo: "",
        lockLayout: false,
        previewZoom: state.settings.previewZoom,
        date: todayISO(),
        eventName: ""
      }),
      recipients: [],
      current: 0
    });
    state = st;
    setActiveProjectId(newProjectId());
    templateDirty = !!(st.template && st.template.dataUrl);
    await initTemplate();
    applyStateToUi();
    persist();
    await queueProjectSave(true);
    closeModal("galleryModal");
    toast(t("toast.projectCreated"));
  }

  async function initProjects() {
    try {
      await openProjectDb();
      projectsReady = true;
    } catch (e) {
      projectsReady = false;
      return;
    }

    let storedId = "";
    try { storedId = localStorage.getItem(ACTIVE_PROJECT_KEY) || ""; } catch (e) { /* ignore */ }
    const all = await idbAll("projects");
    const hasLocalWork = state.recipients.length > 0
      || String(state.settings.eventName || "").trim() !== ""
      || !!(state.template && (state.template.name || state.template.dataUrl));

    if (storedId && all.some((p) => p.id === storedId)) {
      if (!hasLocalWork) {
        const loaded = await readProject(storedId);
        if (loaded) {
          state = loaded.state;
          setActiveProjectId(storedId);
          templateDirty = false;
          return;
        }
      }
      setActiveProjectId(storedId);
      if (!(state.template && state.template.dataUrl)) {
        const template = await idbGet("templates", storedId);
        if (template && template.dataUrl) {
          state.template = { name: template.name || "Template", dataUrl: template.dataUrl };
        }
      }
      templateDirty = !!(state.template && state.template.dataUrl);
      await queueProjectSave(templateDirty);
      return;
    }

    if (all.length) {
      const currentEvent = normalizeEventName(state.settings.eventName);
      const sorted = all.slice().sort((a, b) => String(b.updatedAt || "").localeCompare(String(a.updatedAt || "")));
      const target = sorted.find((p) => normalizeEventName(p.event) === currentEvent) || sorted[0];
      const loaded = await readProject(target.id);
      if (loaded) {
        state = loaded.state;
        setActiveProjectId(target.id);
        templateDirty = false;
        return;
      }
    }

    setActiveProjectId(newProjectId());
    templateDirty = !!(state.template && state.template.dataUrl);
    await queueProjectSave(true);
  }

  /* ---------------- helpers ---------------- */

  function t(key, vars) {
    return window.t ? window.t(key, vars) : key;
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function normalizeCategory(value) {
    const s = String(value || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    if (!s) return "";
    if (/^(peserta|participant|attendee|hadirin)$/.test(s) || s.indexOf("peserta") === 0) return "peserta";
    if (/^(pemateri|speaker|narasumber|presenter|pembicara)$/.test(s) || s.indexOf("pemateri") === 0) return "pemateri";
    if (s === "mc" || s === "host" || s.indexOf("master of ceremony") === 0) return "mc";
    if (s.indexOf("moderator") === 0) return "moderator";
    return "";
  }

  function uiCategory(key) {
    return t("cat." + key) || key;
  }

  function certCategory(key) {
    const map = CAT_LABELS[state.certLang] || CAT_LABELS.id;
    return map[key] || key;
  }

  function currentRecipient() {
    return state.recipients[state.current] || null;
  }

  function hasEmptyNames() {
    return state.recipients.some((r) => !String(r.name || "").trim());
  }

  function verifyBase(settings) {
    let base = String((settings && settings.verifyUrl) || "").trim();
    if (!base) {
      base = autoVerifyBase || window.location.origin;
      if (!base || base === "null") base = "http://localhost:3000";
    }
    if (!/^https?:\/\//i.test(base)) {
      base = (window.location.protocol === "https:" ? "https://" : "http://") + base;
    }
    return base.replace(/\/+$/, "");
  }

  function buildVerifyUrl(token, settings) {
    return verifyBase(settings || state.settings) + "/v/" + encodeURIComponent(token);
  }

  function updateAutoVerifyHint() {
    const hint = $("autoVerifyHint");
    const input = $("verifyUrl");
    if (!autoVerifyBase) {
      if (hint) hint.hidden = true;
      return;
    }
    if (input) input.placeholder = autoVerifyBase;
    if (hint) {
      hint.hidden = false;
      hint.textContent = t("autoVerify", { url: autoVerifyBase });
    }
  }

  function refreshIssuedUrls() {
    if (String(state.settings.verifyUrl || "").trim()) return;
    state.recipients.forEach((rec) => {
      if (rec.issued && rec.issued.token) rec.issued.url = buildVerifyUrl(rec.issued.token);
    });
  }

  async function loadServerConfig() {
    try {
      const res = await fetch("/api/config", { headers: { Accept: "application/json" } });
      const data = await res.json();
      if (data && data.ok && data.publicBase) {
        autoVerifyBase = String(data.publicBase).replace(/\/+$/, "");
      }
    } catch (e) {
      /* offline or static host: fall back to the browser origin */
    }
    updateAutoVerifyHint();
    const custom = String(state.settings.verifyUrl || "").trim();
    const staleTunnel = /(^|\/\/)([a-z0-9-]+\.)*trycloudflare\.com(\/|$)/i.test(custom);
    if (custom && (staleTunnel || /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(custom))) {
      state.settings.verifyUrl = "";
      const input = $("verifyUrl");
      if (input) input.value = "";
    }
    refreshIssuedUrls();
    persist();
    render();
  }

  function canvasBlob() {
    return new Promise((resolve, reject) => {
      $("certCanvas").toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("canvas_empty"));
      }, "image/png");
    });
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function slug(value) {
    const s = String(value || "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[\\/:*?"<>|]+/g, "")
      .replace(/\s+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "")
      .slice(0, 60);
    return s || "sertifikat";
  }

  function fileBaseName(rec) {
    const name = slug(rec && rec.name);
    const category = slug(uiCategory((rec && rec.category) || "peserta"));
    return name + " - " + category;
  }

  function toast(message, isError) {
    const el = $("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.toggle("is-error", !!isError);
    el.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("is-visible"), 3200);
  }

  function loadScript(src) {
    if (loadedScripts.has(src)) return loadedScripts.get(src);
    const promise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("script_failed:" + src));
      document.head.appendChild(s);
    });
    loadedScripts.set(src, promise);
    return promise;
  }

  function loadImage(src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("image_failed"));
      img.src = src;
    });
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("read_failed"));
      reader.readAsDataURL(file);
    });
  }

  function fileToArrayBuffer(file) {
    if (file.arrayBuffer) return file.arrayBuffer();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("read_failed"));
      reader.readAsArrayBuffer(file);
    });
  }

  function nextFrame() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  /* ---------------- preset artwork ---------------- */

  function drawCentered(ctx, text, x, y, size, family, weight, color, spacing, maxWidth) {
    ctx.save();
    let s = size;
    const limit = maxWidth || 1800;
    let font = weight + " " + Math.round(s) + "px " + family;
    ctx.font = font;
    let guard = 0;
    while (ctx.measureText(text).width > limit && s > 12 && guard < 40) {
      s *= 0.94;
      font = weight + " " + Math.round(s) + "px " + family;
      ctx.font = font;
      guard++;
    }
    if ("letterSpacing" in ctx) {
      try { ctx.letterSpacing = spacing + "px"; } catch (e) { /* ignore */ }
    }
    ctx.fillStyle = color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function buildPreset(name) {
    const meta = PRESETS[name] || PRESETS.navy;
    const W = 2339;
    const H = 1654;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const ctx = c.getContext("2d");
    const words = CERT_TEXT[state.certLang] || CERT_TEXT.id;

    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, meta.bg1);
    bg.addColorStop(0.55, meta.bg2);
    bg.addColorStop(1, meta.bg1);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    ctx.save();
    ctx.strokeStyle = meta.line;
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 5;
    ctx.strokeRect(70, 70, W - 140, H - 140);
    ctx.globalAlpha = 0.4;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(98, 98, W - 196, H - 196);
    ctx.restore();

    /* corner diamonds */
    ctx.save();
    ctx.fillStyle = meta.line;
    [
      [70, 70], [W - 70, 70], [70, H - 70], [W - 70, H - 70]
    ].forEach((p) => {
      ctx.save();
      ctx.translate(p[0], p[1]);
      ctx.rotate(Math.PI / 4);
      ctx.fillRect(-13, -13, 26, 26);
      ctx.restore();
    });
    ctx.restore();

    drawCentered(ctx, words.title, W / 2, H * 0.205, 108, '"Playfair Display", Georgia, serif', "700", meta.text, 14, W * 0.8);
    drawCentered(ctx, words.subtitle, W / 2, H * 0.272, 32, '"Inter", system-ui, sans-serif', "600", meta.sub, 10, W * 0.7);

    ctx.save();
    ctx.strokeStyle = meta.line;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 150, H * 0.312);
    ctx.lineTo(W / 2, H * 0.304);
    ctx.lineTo(W / 2 + 150, H * 0.312);
    ctx.stroke();
    ctx.restore();

    drawCentered(ctx, words.presented, W / 2, H * 0.338, 28, '"Cormorant Garamond", Georgia, serif', "400", meta.sub, 0.6, W * 0.7);
    drawCentered(ctx, words.scan, W * 0.87, H * 0.962, 19, '"Inter", system-ui, sans-serif', "500", meta.sub, 0.4, W * 0.24);

    /* small side ornaments */
    ctx.save();
    ctx.strokeStyle = meta.line;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const y = H * 0.52 + i * 22;
      ctx.beginPath();
      ctx.moveTo(60, y);
      ctx.lineTo(130, y);
      ctx.moveTo(W - 60, y);
      ctx.lineTo(W - 130, y);
      ctx.stroke();
    }
    ctx.restore();

    return c;
  }

  /* ---------------- rendering ---------------- */

  function applyOrientation() {
    let portrait = false;
    if (templateImage) {
      const w = templateImage.naturalWidth || templateImage.width;
      const h = templateImage.naturalHeight || templateImage.height;
      portrait = h > w;
    }
    Cert.setOrientation(portrait);
    const dims = Cert.dimensions();
    const canvas = $("certCanvas");
    if (canvas.width !== dims.w) canvas.width = dims.w;
    if (canvas.height !== dims.h) canvas.height = dims.h;
    const fit = document.querySelector(".canvas-fit");
    if (fit) {
      fit.style.setProperty("--cert-ratio", String(dims.w / dims.h));
      fit.style.setProperty("--cert-ar", dims.w + " / " + dims.h);
    }
    const dimsLabel = $("stageDims");
    if (dimsLabel) dimsLabel.textContent = dims.w + " \u00d7 " + dims.h + " px";
    document.body.classList.toggle("is-portrait", portrait);
    const printStyle = $("printPageStyle");
    if (printStyle) {
      printStyle.textContent = "@media print { @page { size: A4 " + (portrait ? "portrait" : "landscape") + "; margin: 0; } }";
    }
    scheduleFitCanvasWidth();
  }

  function resolveNameFont() {
    if (state.nameStyle && state.nameStyle !== "auto") return state.nameStyle;
    if (!state.template && PRESETS[state.preset]) return PRESETS[state.preset].font;
    return "serif";
  }

  function render() {
    if (!templateImage) templateImage = buildPreset(state.preset);
    applyOrientation();
    const canvas = $("certCanvas");
    const ctx = canvas.getContext("2d");
    const rec = currentRecipient();
    const display = rec
      ? { name: rec.name || "", category: certCategory(rec.category), identity: rec.identity || "" }
      : { name: "", category: "" };

    lastBoxes = Cert.render(ctx, {
      templateImage: templateImage,
      layout: state.layout,
      style: {
        font: resolveNameFont(),
        color: state.color,
        showQr: state.showQr !== false,
        fit: state.nameFit !== false
      },
      recipient: display,
      verifyUrl: rec && rec.issued ? rec.issued.url || buildVerifyUrl(rec.issued.token) : "",
      editing: !exporting && !plainPreview && (!!drag || isLayoutEditable()),
      final: exporting,
      lang: state.certLang
    });

    updateStageMeta();
  }

  function scheduleRender() {
    if (renderRaf) return;
    renderRaf = requestAnimationFrame(() => {
      renderRaf = 0;
      render();
    });
  }

  function updateStageMeta() {
    const rec = currentRecipient();
    $("recipientPos").textContent = rec ? String(state.current + 1) : "0";
    $("recipientTotal").textContent = String(state.recipients.length);
    $("currentWho").textContent = rec ? rec.name : "\u2014";
    $("currentCat").textContent = rec ? uiCategory(rec.category) : "";
    const badge = $("verifyBadge");
    if (!rec) {
      badge.hidden = true;
    } else {
      badge.hidden = false;
      badge.textContent = t(rec.issued ? "badgeIssued" : "badgeDraft");
      badge.classList.toggle("is-draft", !rec.issued);
    }
  }

  function updateCurrentHighlight() {
    const items = document.querySelectorAll(".recipient-item");
    items.forEach((item) => {
      const idx = state.recipients.findIndex((r) => r.id === item.dataset.id);
      item.classList.toggle("is-current", idx === state.current);
    });
  }

  function setCurrent(index, skipList) {
    if (!state.recipients.length) {
      state.current = 0;
      render();
      return;
    }
    state.current = (index + state.recipients.length) % state.recipients.length;
    updateCurrentHighlight();
    render();
    if (!skipList) persistSoon();
  }

  /* ---------------- template handling ---------------- */

  function updateQrSizeLabel() {
    const out = $("qrSizeValue");
    const input = $("qrSize");
    if (out && input) out.textContent = String(input.value) + "%";
  }

  function updateColorLabel() {
    const out = $("colorTextValue");
    const input = $("colorText");
    if (out && input) out.textContent = String(input.value || "").toUpperCase();
  }

  function namePtToRatio(pt) {
    const unit = Math.min(Cert.dimensions().w, Cert.dimensions().h);
    return (Number(pt) * CERT_DPI / 72) / unit;
  }

  function nameRatioToPt(ratio) {
    const unit = Math.min(Cert.dimensions().w, Cert.dimensions().h);
    return (Number(ratio) * unit) * 72 / CERT_DPI;
  }

  function updateNameSizeUi() {
    const input = $("nameSize");
    const out = $("nameSizeValue");
    const pt = Math.round(nameRatioToPt(state.layout.name.size));
    const shown = Math.max(NAME_MIN_PT, Math.min(NAME_MAX_PT, pt));
    if (input) input.value = String(shown);
    if (out) out.textContent = shown + " pt";
    const fit = $("nameAutoFit");
    if (fit) fit.checked = state.nameFit !== false;
  }

  function isLayoutEditable() {
    const mode = $("layoutMode");
    return !!(mode && mode.checked) && !state.settings.lockLayout;
  }

  function applyLayoutUi() {
    const mode = $("layoutMode");
    const lock = $("lockLayout");
    if (lock) {
      lock.checked = !!state.settings.lockLayout;
      lock.disabled = !(mode && mode.checked);
    }
    const editable = isLayoutEditable();
    const canvas = $("certCanvas");
    if (canvas) canvas.classList.toggle("is-editing", editable);
    const badge = $("layoutBadge");
    if (badge) badge.hidden = !editable;
  }

  function fitCanvasWidth() {
    const wrap = document.querySelector(".canvas-wrap");
    const canvas = $("certCanvas");
    if (!wrap || !canvas) return;
    const style = getComputedStyle(wrap);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const availW = Math.max(0, wrap.clientWidth - padX);
    const availH = Math.max(0, wrap.clientHeight - padY);
    const ratio = canvas.width && canvas.height ? canvas.width / canvas.height : 1.4142;
    const narrow = window.matchMedia("(max-width: 880px)").matches;
    let width = narrow ? availW : Math.min(availW, availH * ratio);
    if (!Number.isFinite(width) || width < 120) width = Math.max(120, availW || 120);
    document.documentElement.style.setProperty("--canvas-base-width", Math.round(width) + "px");
  }

  function scheduleFitCanvasWidth() {
    if (fitRaf) return;
    fitRaf = requestAnimationFrame(() => {
      fitRaf = 0;
      fitCanvasWidth();
    });
  }

  function applyPreviewZoom() {    const zoom = clampZoom(state.settings.previewZoom);
    state.settings.previewZoom = zoom;
    document.documentElement.style.setProperty("--preview-zoom", String(zoom));
    const label = $("zoomLevel");
    if (label) {
      label.textContent = Math.round(zoom * 100) + "%";
      label.title = t("zoomReset");
    }
    const out = $("btnZoomOut");
    if (out) out.disabled = zoom <= ZOOM_MIN + 0.001;
    const inn = $("btnZoomIn");
    if (inn) inn.disabled = zoom >= ZOOM_MAX - 0.001;
  }

  function setPreviewZoom(next, keepCenter) {
    const before = clampZoom(state.settings.previewZoom);
    const after = clampZoom(next);
    const wrap = document.querySelector(".canvas-wrap");
    let cx = 0.5;
    let cy = 0.5;
    if (keepCenter && wrap) {
      const maxX = wrap.scrollWidth - wrap.clientWidth;
      const maxY = wrap.scrollHeight - wrap.clientHeight;
      if (maxX > 0) cx = (wrap.scrollLeft + wrap.clientWidth / 2) / wrap.scrollWidth;
      if (maxY > 0) cy = (wrap.scrollTop + wrap.clientHeight / 2) / wrap.scrollHeight;
    }
    if (after === before) {
      applyPreviewZoom();
      return;
    }
    state.settings.previewZoom = after;
    applyPreviewZoom();
    if (keepCenter && wrap) {
      requestAnimationFrame(() => {
        wrap.scrollLeft = cx * wrap.scrollWidth - wrap.clientWidth / 2;
        wrap.scrollTop = cy * wrap.scrollHeight - wrap.clientHeight / 2;
      });
    }
    persistSoon();
  }

  function stepPreviewZoom(direction) {
    const current = clampZoom(state.settings.previewZoom);
    let next = current;
    if (direction > 0) {
      next = ZOOM_STEPS.find((z) => z > current + 0.001);
    } else {
      for (let i = ZOOM_STEPS.length - 1; i >= 0; i--) {
        if (ZOOM_STEPS[i] < current - 0.001) { next = ZOOM_STEPS[i]; break; }
      }
    }
    setPreviewZoom(next == null ? current : next, true);
  }

  function sidebarLimits() {
    const vw = window.innerWidth || 1280;
    const min = 300;
    const max = Math.max(min + 40, Math.min(720, vw - 420));
    return { min, max };
  }

  function applySidebarWidth(width) {
    const { min, max } = sidebarLimits();
    const raw = Number(width);
    const next = Math.max(min, Math.min(max, Math.round(Number.isFinite(raw) && raw > 0 ? raw : 428)));
    document.documentElement.style.setProperty("--sidebar-width", next + "px");
    const resizer = $("sidebarResizer");
    if (resizer) {
      resizer.setAttribute("aria-valuemin", String(min));
      resizer.setAttribute("aria-valuemax", String(max));
      resizer.setAttribute("aria-valuenow", String(next));
    }
    scheduleFitCanvasWidth();
    return next;
  }

  function loadSidebarWidth() {
    let saved = null;
    try { saved = localStorage.getItem(SIDEBAR_KEY); } catch (e) { /* ignore */ }
    if (saved == null) return;
    applySidebarWidth(parseInt(saved, 10));
  }

  function saveSidebarWidth(width) {
    try { localStorage.setItem(SIDEBAR_KEY, String(width)); } catch (e) { /* ignore */ }
  }

  function sidebarIsOpen() {
    try { return localStorage.getItem(SIDEBAR_OPEN_KEY) === "1"; } catch (e) { return false; }
  }

  function applySidebarOpen(open) {
    const app = document.querySelector(".app");
    const btn = $("btnSidebar");
    if (app) app.classList.toggle("is-sidebar-hidden", !open);
    if (btn) {
      btn.setAttribute("aria-expanded", open ? "true" : "false");
      btn.setAttribute("aria-label", open ? "Tutup menu sertifikat" : "Buka menu sertifikat");
    }
    scheduleFitCanvasWidth();
  }

  function bindSidebarToggle() {
    const btn = $("btnSidebar");
    applySidebarOpen(sidebarIsOpen());
    if (!btn) return;
    btn.addEventListener("click", () => {
      const open = !sidebarIsOpen();
      try { localStorage.setItem(SIDEBAR_OPEN_KEY, open ? "1" : "0"); } catch (e) { /* ignore */ }
      applySidebarOpen(open);
      if (open) {
        const first = document.querySelector(".sidebar .panel__head");
        if (first) first.focus({ preventScroll: true });
      }
    });
  }

  function bindZoomControls() {
    const out = $("btnZoomOut");
    const inn = $("btnZoomIn");
    const level = $("zoomLevel");
    if (out) out.addEventListener("click", () => stepPreviewZoom(-1));
    if (inn) inn.addEventListener("click", () => stepPreviewZoom(1));
    if (level) level.addEventListener("click", () => setPreviewZoom(1, true));
  }

  function setExportMenuOpen(open) {
    const menu = $("exportMenu");
    const list = $("exportMenuList");
    const btn = $("btnExport");
    if (!menu || !list || !btn) return;
    menu.classList.toggle("is-open", open);
    list.hidden = !open;
    btn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function bindExportMenu() {
    const menu = $("exportMenu");
    const list = $("exportMenuList");
    const btn = $("btnExport");
    if (!menu || !list || !btn) return;

    btn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      setExportMenuOpen(list.hidden);
    });

    list.addEventListener("click", (evt) => {
      if (evt.target.closest(".export-menu__item")) setExportMenuOpen(false);
    });

    document.addEventListener("click", (evt) => {
      if (list.hidden) return;
      if (menu.contains(evt.target)) return;
      setExportMenuOpen(false);
    });

    document.addEventListener("keydown", (evt) => {
      if (evt.key !== "Escape" || list.hidden) return;
      setExportMenuOpen(false);
      btn.focus();
    });
  }

  function bindSidebarResizer() {
    const resizer = $("sidebarResizer");
    const sidebar = document.querySelector(".sidebar");
    if (!resizer || !sidebar) return;
    let dragging = false;
    let startX = 0;
    let startWidth = 0;

    resizer.addEventListener("pointerdown", (evt) => {
      if (evt.button !== 0) return;
      if (window.matchMedia("(max-width: 880px)").matches) return;
      dragging = true;
      startX = evt.clientX;
      startWidth = sidebar.getBoundingClientRect().width;
      document.body.classList.add("is-resizing");
      try { resizer.setPointerCapture(evt.pointerId); } catch (e) { /* ignore */ }
      evt.preventDefault();
    });

    resizer.addEventListener("pointermove", (evt) => {
      if (!dragging) return;
      evt.preventDefault();
      applySidebarWidth(startWidth + (evt.clientX - startX));
    });

    const endDrag = (evt) => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove("is-resizing");
      if (evt && evt.pointerId != null && resizer.hasPointerCapture && resizer.hasPointerCapture(evt.pointerId)) {
        try { resizer.releasePointerCapture(evt.pointerId); } catch (e) { /* ignore */ }
      }
      const current = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--sidebar-width"), 10);
      saveSidebarWidth(Number.isFinite(current) ? current : 428);
    };
    resizer.addEventListener("pointerup", endDrag);
    resizer.addEventListener("pointercancel", endDrag);

    resizer.addEventListener("dblclick", () => {
      saveSidebarWidth(applySidebarWidth(428));
    });

    resizer.addEventListener("keydown", (evt) => {
      const current = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--sidebar-width"), 10) || 428;
      const step = evt.shiftKey ? 80 : 24;
      let next = null;
      if (evt.key === "ArrowLeft") next = current - step;
      else if (evt.key === "ArrowRight") next = current + step;
      else if (evt.key === "Home") next = 428;
      if (next == null) return;
      evt.preventDefault();
      saveSidebarWidth(applySidebarWidth(next));
    });

    window.addEventListener("resize", () => {
      const current = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--sidebar-width"), 10);
      if (Number.isFinite(current)) applySidebarWidth(current);
      scheduleFitCanvasWidth();
    });
  }

  function applyNumberModeUi() {
    const shared = state.settings.numberMode === "shared";
    const mode = $("numberMode");
    if (mode) mode.value = shared ? "shared" : "auto";
    const autoFields = $("autoNoFields");
    if (autoFields) autoFields.hidden = shared;
    const sharedField = $("sharedNoField");
    if (sharedField) sharedField.hidden = !shared;
    const sharedInput = $("sharedCertNo");
    if (sharedInput) {
      const value = state.settings.sharedCertNo || "";
      if (sharedInput.value !== value) sharedInput.value = value;
    }
  }

  function applyTemplateUi() {
    const hasTemplate = !!(state.template && state.template.dataUrl);
    const nameEl = $("templateName");
    if (nameEl) {
      nameEl.hidden = !hasTemplate;
      nameEl.textContent = hasTemplate ? (state.template.name || t("templateActive")) : "";
    }
    const clearBtn = $("btnClearBg");
    if (clearBtn) clearBtn.hidden = !hasTemplate;
    const clearStageBtn = $("btnClearBgStage");
    if (clearStageBtn) clearStageBtn.hidden = !hasTemplate;
    document.querySelectorAll(".preset").forEach((btn) => {
      btn.classList.toggle("is-active", !hasTemplate && btn.getAttribute("data-preset") === state.preset);
    });
    const color = $("colorText");
    if (color) color.value = state.color;
    updateColorLabel();
    const certLang = $("certLang");
    if (certLang) certLang.value = state.certLang;
    const nameStyle = $("nameStyle");
    if (nameStyle) nameStyle.value = state.nameStyle;
    const showQr = $("showQr");
    if (showQr) showQr.checked = state.showQr !== false;
    const qrSize = $("qrSize");
    if (qrSize) qrSize.value = String(Math.round(state.layout.qr.size * 200) / 2);
    updateQrSizeLabel();
    updateNameSizeUi();
    updateAutoVerifyHint();
  }

  async function initTemplate() {
    if (state.template && state.template.dataUrl) {
      try {
        templateImage = await loadImage(state.template.dataUrl);
      } catch (e) {
        state.template = null;
        state.color = (PRESETS[state.preset] || PRESETS.navy).text;
        templateImage = buildPreset(state.preset);
        persist();
      }
    } else {
      templateImage = buildPreset(state.preset);
    }
    applyTemplateUi();
    render();
  }

  function downscaleCanvas(src, maxLong) {
    const long = Math.max(src.width, src.height);
    if (long <= maxLong) return src;
    const scale = maxLong / long;
    const c = document.createElement("canvas");
    c.width = Math.round(src.width * scale);
    c.height = Math.round(src.height * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  function suggestTextColor(img) {
    try {
      const c = document.createElement("canvas");
      c.width = 48;
      c.height = 48;
      const ctx = c.getContext("2d");
      ctx.drawImage(img, 0, 0, 48, 48);
      const data = ctx.getImageData(0, 0, 48, 48).data;
      let sum = 0;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 120) continue;
        sum += (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
        count++;
      }
      const avg = count ? sum / count : 1;
      return avg > 0.58 ? "#1d2a42" : "#f6efdd";
    } catch (e) {
      return "#1d2a42";
    }
  }

  async function imageFileToDataUrl(file) {
    const src = await fileToDataUrl(file);
    const img = await loadImage(src);
    const scale = Math.min(1, 2800 / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round((img.naturalWidth || img.width) * scale));
    c.height = Math.max(1, Math.round((img.naturalHeight || img.height) * scale));
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.92);
  }

  async function pdfToDataUrl(file) {
    await loadScript("vendor/pdf.min.js");
    const pdfjs = window.pdfjsLib;
    if (!pdfjs) throw new Error("pdfjs_missing");
    try {
      pdfjs.GlobalWorkerOptions.workerSrc = "vendor/pdf.worker.min.js";
    } catch (e) { /* ignore */ }
    const data = await fileToArrayBuffer(file);
    const doc = await pdfjs.getDocument({ data: data }).promise;
    try {
      const page = await doc.getPage(1);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(3.2, Math.max(1, 2400 / base.width));
      const viewport = page.getViewport({ scale: scale });
      const c = document.createElement("canvas");
      c.width = Math.ceil(viewport.width);
      c.height = Math.ceil(viewport.height);
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: viewport }).promise;
      return downscaleCanvas(c, 2800).toDataURL("image/jpeg", 0.92);
    } finally {
      if (doc.destroy) doc.destroy();
    }
  }

  async function docxToDataUrl(file) {
    await loadScript("vendor/jszip.min.js");
    await loadScript("vendor/docx-preview.min.js");
    await loadScript("vendor/html2canvas.min.js");
    if (!window.docx || !window.html2canvas) throw new Error("docx_libs_missing");

    const holder = document.createElement("div");
    holder.className = "docx-holder";
    document.body.appendChild(holder);

    try {
      await window.docx.renderAsync(file, holder, null, {
        className: "docx",
        inWrapper: true,
        ignoreWidth: false,
        ignoreHeight: false,
        breakPages: false,
        ignoreLastRenderedPageBreak: true,
        experimental: true,
        renderHeaders: true,
        renderFooters: true
      });
      await new Promise((resolve) => setTimeout(resolve, 350));
      const page = holder.querySelector(".docx") || holder.firstElementChild || holder;
      const canvas = await window.html2canvas(page, {
        backgroundColor: "#ffffff",
        scale: 2.4,
        useCORS: true,
        logging: false
      });
      return downscaleCanvas(canvas, 2800).toDataURL("image/jpeg", 0.92);
    } finally {
      holder.remove();
    }
  }

  async function handleTemplateFile(file) {
    if (!file) return;
    const name = String(file.name || "").toLowerCase();
    const ext = name.split(".").pop() || "";
    let dataUrl = "";

    try {
      if (ext === "pdf") {
        toast(t("toast.convertingPdf"));
        dataUrl = await pdfToDataUrl(file);
      } else if (ext === "docx") {
        toast(t("toast.convertingDocx"));
        dataUrl = await docxToDataUrl(file);
      } else if (file.type.indexOf("image/") === 0 || /^(png|jpe?g|webp|gif|bmp)$/.test(ext)) {
        toast(t("toast.convertingImage"));
        dataUrl = await imageFileToDataUrl(file);
      } else {
        toast(t("toast.imageError"), true);
        return;
      }

      const img = await loadImage(dataUrl);
      state.template = { dataUrl: dataUrl, name: file.name };
      state.color = suggestTextColor(img);
      templateImage = img;
      applyTemplateUi();
      persist();
      render();
      toast(t("toast.bgLoaded"));
    } catch (err) {
      console.error(err);
      toast(t("toast.imageError"), true);
    }
  }

  /* ---------------- recipient list ---------------- */

  const CHEVRON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function renderRecipientList() {
    const list = $("recipientList");
    if (!list) return;
    list.innerHTML = "";
    $("recipientCount").textContent = String(state.recipients.length);
    $("recipientEmpty").hidden = state.recipients.length > 0;

    const frag = document.createDocumentFragment();
    state.recipients.forEach((rec, idx) => {
      const item = document.createElement("div");
      item.className = "recipient-item";
      if (rec.issued) item.classList.add("is-issued");
      if (idx === state.current) item.classList.add("is-current");
      if (rec.id === openDetailId) item.classList.add("is-open");
      item.dataset.id = rec.id;

      const options = CATEGORIES.map((key) => {
        const sel = key === rec.category ? " selected" : "";
        return '<option value="' + key + '"' + sel + ">" + escapeHtml(uiCategory(key)) + "</option>";
      }).join("");

      item.innerHTML =
        '<div class="recipient-row">' +
          '<span class="recipient-row__num">' + (idx + 1) + "</span>" +
          '<input type="text" data-field="name" autocomplete="off" aria-label="' + escapeHtml(t("namesBulk")) + '" />' +
          '<select data-field="category" aria-label="' + escapeHtml(t("category")) + '">' + options + "</select>" +
          '<button type="button" class="icon-detail" data-action="detail" aria-label="Detail">' + CHEVRON + "</button>" +
          '<button type="button" class="icon-del" data-action="delete" aria-label="Hapus">' + TRASH + "</button>" +
        "</div>" +
        '<div class="recipient-details"' + (rec.id === openDetailId ? "" : " hidden") + ">" +
          '<label class="field"><span class="field__label">' + escapeHtml(t("identity")) + '</span><input type="text" data-field="identity" autocomplete="off" /></label>' +
          '<label class="field"><span class="field__label">' + escapeHtml(t("email")) + '</span><input type="email" data-field="email" autocomplete="off" /></label>' +
          '<label class="field field--wide"><span class="field__label">' + escapeHtml(t("institution")) + '</span><input type="text" data-field="institution" autocomplete="off" /></label>' +
        "</div>";

      item.querySelector('[data-field="name"]').value = rec.name;
      item.querySelector('[data-field="identity"]').value = rec.identity || "";
      item.querySelector('[data-field="email"]').value = rec.email || "";
      item.querySelector('[data-field="institution"]').value = rec.institution || "";
      frag.appendChild(item);
    });
    list.appendChild(frag);
  }

  function findRecipient(node) {
    const item = node && node.closest ? node.closest(".recipient-item") : null;
    if (!item) return null;
    return state.recipients.find((r) => r.id === item.dataset.id) || null;
  }

  function invalidateRecipient(rec) {
    if (rec && rec.issued) rec.issued = null;
  }

  function invalidateAllRecipients() {
    state.recipients.forEach((rec) => {
      rec.issued = null;
    });
  }

  /* ---------------- issue / verification ---------------- */

  async function apiIssue(recipients) {
    const headers = { "Content-Type": "application/json", Accept: "application/json" };
    const numberMode = state.settings.numberMode === "shared" ? "shared" : "auto";
    const sharedCertNo = String(state.settings.sharedCertNo || "").trim();
    if (numberMode === "shared" && !sharedCertNo) {
      const err = new Error("missing_cert_no");
      err.status = 400;
      throw err;
    }
    const body = {
      prefix: state.settings.prefix || "PMA",
      startNumber: parseInt(state.settings.startNumber, 10) || 1,
      numberMode: numberMode,
      sharedCertNo: sharedCertNo,
      date: state.settings.date || todayISO(),
      event: state.settings.eventName || "",
      recipients: recipients.map((r) => ({
        name: r.name,
        category: r.category,
        identity: r.identity || "",
        email: r.email || "",
        institution: r.institution || ""
      }))
    };
    const res = await fetch("/api/certificates", {
      method: "POST",
      headers: headers,
      body: JSON.stringify(body)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || !data.ok) {
      const err = new Error((data && data.error) || "issue_failed");
      err.status = res.status;
      throw err;
    }
    return data.results || [];
  }

  async function apiUpdateRecord(token, payload) {
    const res = await fetch("/api/records/" + encodeURIComponent(token), {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload)
    });
    let data = null;
    try { data = await res.json(); } catch (e) { data = null; }
    if (!res.ok || !data || !data.ok) {
      const err = new Error((data && data.error) || "update_failed");
      err.status = res.status;
      throw err;
    }
    return data.certificate;
  }

  async function issuePending(recipients) {    const pending = recipients.filter((r) => !r.issued);
    if (!pending.length) return 0;
    const results = await apiIssue(pending);
    if (!Array.isArray(results) || results.length !== pending.length) {
      throw new Error("bad_response");
    }
    results.forEach((result, i) => {
      pending[i].issued = {
        token: result.token,
        certNo: result.certNo || "",
        date: result.date || "",
        url: buildVerifyUrl(result.token)
      };
    });
    persist();
    updateStageMeta();
    updateIssueStatus();
    renderRecipientList();
    render();
    return pending.length;
  }

  async function ensureIssued(recipients) {
    const pending = recipients.filter((r) => !r.issued);
    if (!pending.length) return true;
    try {
      await issuePending(pending);
      return true;
    } catch (err) {
      console.error(err);
      if (err && err.status === 401) {
        location.href = "/login";
        return false;
      }
      if (err && err.message === "missing_cert_no") {
        toast(t("toast.sharedNoRequired"), true);
        return false;
      }
      toast(t("toast.issueFail"), true);
      return window.confirm(t("toast.confirmNoVerify"));
    }
  }

  function updateIssueStatus() {
    const el = $("issueStatus");
    if (!el) return;
    const total = state.recipients.length;
    const done = state.recipients.filter((r) => r.issued).length;
    el.classList.remove("is-ok", "is-error");

    if (!total) {
      el.textContent = t("issue.needRecipients");
      return;
    }
    if (done === total) {
      el.textContent = t("issue.all", { n: total });
      el.classList.add("is-ok");
      return;
    }
    if (done > 0) {
      el.textContent = t("issue.partial", { done: done, total: total });
      return;
    }
    el.textContent = t("issue.none", { n: total });

    if (window.location.protocol === "file:") {
      el.textContent = t("issue.offline");
      el.classList.add("is-error");
      return;
    }
    fetch("/api/health", { headers: { Accept: "application/json" } })
      .then((res) => res.json())
      .then((data) => {
        if (!data || !data.ok) {
          el.textContent = t("issue.offline");
          el.classList.add("is-error");
        }
      })
      .catch(() => {
        el.textContent = t("issue.offline");
        el.classList.add("is-error");
      });
  }

  function scheduleIssueStatus() {
    if (statusTimer) clearTimeout(statusTimer);
    statusTimer = setTimeout(updateIssueStatus, 350);
  }

  async function handleIssueAll() {
    if (issuing) return;
    if (!state.recipients.length) {
      toast(t("toast.noRecipients"), true);
      updateIssueStatus();
      return;
    }
    if (hasEmptyNames()) {
      toast(t("toast.emptyName"), true);
      return;
    }
    const pending = state.recipients.filter((r) => !r.issued);
    if (!pending.length) {
      toast(t("issue.all", { n: state.recipients.length }));
      return;
    }

    issuing = true;
    $("btnIssue").disabled = true;
    const status = $("issueStatus");
    status.classList.remove("is-ok", "is-error");
    status.textContent = t("issue.loading");

    try {
      const n = await issuePending(pending);
      toast(t("toast.issued", { n: n }));
    } catch (err) {
      console.error(err);
      if (err && err.status === 401) toast(t("toast.unauthorized"), true);
      else if (err && err.message === "invalid_name") toast(t("toast.emptyName"), true);
      else if (err && err.message === "missing_cert_no") toast(t("toast.sharedNoRequired"), true);
      else toast(t("toast.needServer"), true);
      status.textContent = t("issue.offline");
      status.classList.add("is-error");
    } finally {
      issuing = false;
      $("btnIssue").disabled = false;
      updateIssueStatus();
    }
  }

  /* ---------------- downloads ---------------- */

  async function downloadPng() {
    const rec = currentRecipient();
    if (!rec) {
      toast(t("toast.noRecipients"), true);
      return;
    }
    if (!rec.name.trim()) {
      toast(t("toast.namesEmpty"), true);
      return;
    }
    const proceed = await ensureIssued([rec]);
    if (!proceed) return;
    exporting = true;
    render();
    try {
      const blob = await canvasBlob();
      downloadBlob(blob, fileBaseName(rec) + ".png");
      toast(t("toast.downloaded"));
    } catch (err) {
      console.error(err);
      toast(t("toast.imageError"), true);
    } finally {
      exporting = false;
      render();
    }
  }

  async function downloadZip() {
    if (!state.recipients.length) {
      toast(t("toast.noRecipients"), true);
      return;
    }
    if (hasEmptyNames()) {
      toast(t("toast.emptyName"), true);
      return;
    }
    if (issuing) return;
    const proceed = await ensureIssued(state.recipients);
    if (!proceed) return;

    issuing = true;
    exporting = true;
    $("btnZip").disabled = true;
    toast(t("toast.zipStart", { n: state.recipients.length }));

    const saved = state.current;
    const files = [];
    try {
      for (let i = 0; i < state.recipients.length; i++) {
        state.current = i;
        render();
        const blob = await canvasBlob();
        const buffer = await blob.arrayBuffer();
        files.push({
          name: String(i + 1).padStart(2, "0") + " - " + fileBaseName(state.recipients[i]) + ".png",
          data: new Uint8Array(buffer)
        });
        await nextFrame();
      }
      state.current = saved;
      render();
      renderRecipientList();
      const zip = zipStore(files);
      const batchName = slug(state.settings.eventName || "PMA");
      const batchDate = state.settings.date || todayISO();
      downloadBlob(zip, "Sertifikat - " + batchName + " - " + batchDate + ".zip");
      toast(t("toast.zipDone", { n: files.length }));
    } catch (err) {
      console.error(err);
      toast(t("toast.zipFail"), true);
    } finally {
      state.current = saved;
      issuing = false;
      exporting = false;
      $("btnZip").disabled = false;
      render();
    }
  }

  async function printCurrent() {
    const rec = currentRecipient();
    if (!rec) {
      toast(t("toast.noRecipients"), true);
      return;
    }
    const proceed = await ensureIssued([rec]);
    if (!proceed) return;
    exporting = true;
    render();
    const prevTitle = document.title;
    document.title = fileBaseName(rec);
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      document.title = prevTitle;
      exporting = false;
      render();
    };
    window.addEventListener("afterprint", finish, { once: true });
    setTimeout(finish, 120000);
    setTimeout(() => window.print(), 60);
  }

  /* ---------------- zip (store) ---------------- */

  const CRC_TABLE = (function () {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function zipStore(files) {
    const encoder = new TextEncoder();
    const parts = [];
    const central = [];
    let offset = 0;
    const now = new Date();
    const dosTime = ((now.getHours() & 31) << 11) | ((now.getMinutes() & 63) << 5) | (Math.floor(now.getSeconds() / 2) & 31);
    const dosDate = (((now.getFullYear() - 1980) & 127) << 9) | (((now.getMonth() + 1) & 15) << 5) | (now.getDate() & 31);

    files.forEach((file) => {
      const nameBytes = encoder.encode(file.name);
      const data = file.data;
      const crc = crc32(data);
      const size = data.length;

      const local = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      local.set(nameBytes, 30);
      parts.push(local, data);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      central.push(cd);

      offset += local.length + size;
    });

    const centralStart = offset;
    let centralSize = 0;
    central.forEach((cd) => { centralSize += cd.length; });

    const end = new Uint8Array(22);
    const ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralStart, true);

    return new Blob(parts.concat(central, [end]), { type: "application/zip" });
  }

  /* ---------------- import ---------------- */

  function parseDelimited(text) {
    const rows = [];
    let row = [];
    let cell = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            quoted = false;
          }
        } else {
          cell += ch;
        }
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === "," || ch === ";" || ch === "\t") {
        row.push(cell);
        cell = "";
      } else if (ch === "\n") {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = "";
      } else if (ch !== "\r") {
        cell += ch;
      }
    }
    if (cell !== "" || row.length) {
      row.push(cell);
      rows.push(row);
    }
    return rows;
  }

  const HEADER_MAP = {
    name: ["nama", "name", "namalengkap", "fullname", "full name", "peserta", "participant"],
    category: ["kategori", "category", "peran", "role", "jenis", "type"],
    identity: ["identitas", "identity", "nik", "nim", "nisn", "id", "idnumber", "no identitas"],
    email: ["email", "e-mail", "surel", "mail"],
    institution: ["institusi", "institution", "asal", "instansi", "sekolah", "universitas", "organisasi", "origin", "affiliation"]
  };

  function headerField(value) {
    const s = String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!s) return "";
    const keys = Object.keys(HEADER_MAP);
    for (let i = 0; i < keys.length; i++) {
      const list = HEADER_MAP[keys[i]];
      if (list.indexOf(s) >= 0) return keys[i];
    }
    for (let i = 0; i < keys.length; i++) {
      const list = HEADER_MAP[keys[i]];
      for (let j = 0; j < list.length; j++) {
        if (s.indexOf(list[j]) >= 0) return keys[i];
      }
    }
    return "";
  }

  function rowsToRecipients(rows) {
    if (!rows || !rows.length) return [];
    const first = rows[0] || [];
    let map = {};
    let start = 0;
    let headerFound = false;
    first.forEach((cell, index) => {
      const field = headerField(cell);
      if (field) {
        headerFound = true;
        if (map[field] === undefined) map[field] = index;
      }
    });
    if (headerFound) {
      start = 1;
    } else {
      map = { name: 0, category: 1, identity: 2, email: 3, institution: 4 };
    }

    const fallbackCategory = $("addCategory").value || "peserta";
    const out = [];
    for (let i = start; i < rows.length; i++) {
      const row = rows[i] || [];
      const name = String(row[map.name] !== undefined ? row[map.name] : "").replace(/\s+/g, " ").trim();
      if (!name) continue;
      const categoryValue = map.category !== undefined ? row[map.category] : "";
      const category = normalizeCategory(categoryValue) || fallbackCategory;
      out.push(newRecipient({
        name: name,
        category: category,
        identity: map.identity !== undefined ? String(row[map.identity] || "").trim() : "",
        email: map.email !== undefined ? String(row[map.email] || "").trim() : "",
        institution: map.institution !== undefined ? String(row[map.institution] || "").trim() : ""
      }));
    }
    return out;
  }

  async function importFile(file) {
    if (!file) return;
    const ext = String(file.name || "").toLowerCase().split(".").pop();

    try {
      let rows = null;
      if (ext === "txt") {
        const text = await file.text();
        rows = parseDelimited(text);
      } else {
        await loadScript("vendor/xlsx.full.min.js");
        if (!window.XLSX) throw new Error("xlsx_missing");
        const buffer = await fileToArrayBuffer(file);
        const wb = window.XLSX.read(buffer, { type: "array" });
        const sheet = wb.Sheets[wb.SheetNames[0]];
        rows = window.XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: "", blankrows: false });
      }

      const imported = rowsToRecipients(rows);
      if (!imported.length) {
        toast(t("toast.fileEmpty"), true);
        return;
      }
      const firstIndex = state.recipients.length;
      state.recipients = state.recipients.concat(imported);
      state.current = firstIndex;
      renderRecipientList();
      render();
      persist();
      updateIssueStatus();
      toast(t("toast.fileAdded", { n: imported.length }));
    } catch (err) {
      console.error(err);
      toast(t("toast.fileError"), true);
    }
  }

  /* ---------------- gallery ---------------- */

  const GALLERY_ICON_FOLDER = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>';
  const GALLERY_ICON_CERT = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M7 10h6M7 13h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="16.5" cy="13.5" r="1.6" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
  const GALLERY_ICON_EDIT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10-10-4-4L4 16v4zM14 6l4 4" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const GALLERY_ICON_DOWNLOAD = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11m0 0-4-4m4 4 4-4M5 19h14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const GALLERY_ICON_CHEVRON = '<svg class="gallery-folder__chevron" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function normalizeEventName(value) {
    return String(value || "").trim().toLowerCase();
  }

  function formatGalleryDate(value) {
    if (!value) return "";
    const raw = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value + "T00:00:00" : value;
    const d = new Date(raw);
    if (isNaN(d.getTime())) return value;
    try {
      return d.toLocaleDateString(state.certLang === "en" ? "en-GB" : "id-ID", {
        day: "numeric",
        month: "short",
        year: "numeric"
      });
    } catch (e) {
      return value;
    }
  }

  function galleryThumbKey(rec) {
    return [
      rec.token || ("draft:" + rec.id),
      rec.name || "",
      rec.category || "",
      rec.event || "",
      rec.date || ""
    ].join("|");
  }

  function findLocalIndex(rec) {
    if (rec.token) {
      return state.recipients.findIndex((r) => r.issued && r.issued.token === rec.token);
    }
    return state.recipients.findIndex((r) => r.id === rec.id);
  }

  function makeRecordThumb(rec) {
    const dims = Cert.dimensions();
    if (!galleryFullCanvas) galleryFullCanvas = document.createElement("canvas");
    galleryFullCanvas.width = dims.w;
    galleryFullCanvas.height = dims.h;
    const fctx = galleryFullCanvas.getContext("2d");
    Cert.render(fctx, {
      templateImage: templateImage,
      layout: state.layout,
      style: {
        font: resolveNameFont(),
        color: state.color,
        showQr: state.showQr !== false
      },
      recipient: {
        name: rec.name || "",
        category: certCategory(rec.category),
        identity: rec.identity || ""
      },
      verifyUrl: rec.token ? buildVerifyUrl(rec.token) : "__hidden__",
      editing: false,
      final: true,
      lang: state.certLang
    });

    const thumbW = 460;
    const thumbH = Math.max(1, Math.round(thumbW * dims.h / dims.w));
    if (!galleryThumbCanvas) galleryThumbCanvas = document.createElement("canvas");
    galleryThumbCanvas.width = thumbW;
    galleryThumbCanvas.height = thumbH;
    const tctx = galleryThumbCanvas.getContext("2d");
    tctx.fillStyle = "#ffffff";
    tctx.fillRect(0, 0, thumbW, thumbH);
    tctx.drawImage(galleryFullCanvas, 0, 0, thumbW, thumbH);
    return galleryThumbCanvas.toDataURL("image/jpeg", 0.74);
  }

  function applyGalleryThumb(card, src, alt) {
    const thumb = card.querySelector(".gallery__thumb");
    if (!thumb || !src) return;
    thumb.innerHTML = "";
    const img = document.createElement("img");
    img.src = src;
    img.alt = alt || "";
    img.loading = "lazy";
    thumb.appendChild(img);
  }

  function groupGalleryRecords(records) {
    const currentEvent = normalizeEventName(state.settings.eventName);
    const map = new Map();
    records.forEach((rec) => {
      const event = String(rec.event || "").trim();
      const key = normalizeEventName(event) || "__none";
      if (!map.has(key)) map.set(key, { event: event, records: [] });
      map.get(key).records.push(rec);
    });

    const groups = Array.from(map.values());
    groups.forEach((group) => {
      group.records.sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "id"));
      group.isCurrent = normalizeEventName(group.event) === currentEvent;
      const dates = group.records.map((r) => r.date).filter(Boolean).sort();
      group.dateLabel = dates.length ? formatGalleryDate(dates[dates.length - 1]) : "";
    });
    groups.sort((a, b) => {
      if (a.isCurrent !== b.isCurrent) return a.isCurrent ? -1 : 1;
      const aDate = (a.records[0] && (a.records[0].date || a.records[0].issuedAt)) || "";
      const bDate = (b.records[0] && (b.records[0].date || b.records[0].issuedAt)) || "";
      return String(bDate).localeCompare(String(aDate));
    });
    return groups;
  }

  function buildGalleryCard(rec, group) {
    const localIndex = findLocalIndex(rec);
    const card = document.createElement("div");
    card.className = "gallery__item";

    const thumb = document.createElement("div");
    thumb.className = "gallery__thumb";
    if (rec.thumb) {
      const img = document.createElement("img");
      img.src = rec.thumb;
      img.alt = rec.name || "";
      img.loading = "lazy";
      thumb.appendChild(img);
    } else {
      const placeholder = document.createElement("div");
      placeholder.className = "gallery__thumb-placeholder";
      placeholder.innerHTML = GALLERY_ICON_CERT;
      const label = document.createElement("span");
      label.textContent = rec.certNo || t("draft");
      placeholder.appendChild(label);
      thumb.appendChild(placeholder);
    }

    const meta = document.createElement("div");
    meta.className = "gallery__meta";

    const info = document.createElement("div");
    info.className = "gallery__meta-info";
    const name = document.createElement("span");
    name.textContent = rec.name || "—";
    const sub = document.createElement("small");
    sub.textContent = uiCategory(rec.category || "peserta") + " · " + (rec.certNo || t("draft"));
    info.appendChild(name);
    info.appendChild(sub);

    const actions = document.createElement("div");
    actions.className = "gallery__actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "is-ghost";
    editBtn.title = t("editCertTitle");
    editBtn.setAttribute("aria-label", t("editCertTitle"));
    editBtn.innerHTML = GALLERY_ICON_EDIT;
    editBtn.addEventListener("click", (evt) => {
      evt.stopPropagation();
      openEditRecord(rec);
    });
    actions.appendChild(editBtn);

    if (localIndex >= 0) {
      const dlBtn = document.createElement("button");
      dlBtn.type = "button";
      dlBtn.title = t("download");
      dlBtn.setAttribute("aria-label", t("download"));
      dlBtn.innerHTML = GALLERY_ICON_DOWNLOAD;
      dlBtn.addEventListener("click", async (evt) => {
        evt.stopPropagation();
        closeModal("galleryModal");
        setCurrent(localIndex);
        await downloadPng();
      });
      actions.appendChild(dlBtn);
    }

    meta.appendChild(info);
    meta.appendChild(actions);
    card.appendChild(thumb);
    card.appendChild(meta);

    card.addEventListener("click", (evt) => {
      if (evt.target.closest("button")) return;
      if (localIndex >= 0) {
        closeModal("galleryModal");
        setCurrent(localIndex);
      } else {
        openEditRecord(rec);
      }
    });

    return card;
  }

  async function renderGallery() {
    const grid = $("galleryGrid");
    if (!grid) return;
    const openKeys = new Set(
      Array.from(grid.querySelectorAll(".gallery-folder[open]")).map((f) => f.dataset.groupKey)
    );
    grid.innerHTML = "";

    const drafts = state.recipients.filter((r) => !r.issued);
    const groups = groupGalleryRecords(galleryRecords);
    if (drafts.length) {
      groups.unshift({
        event: t("galleryDraft"),
        records: drafts,
        isCurrent: true,
        isDraft: true,
        dateLabel: ""
      });
    }

    if (!groups.length) {
      grid.innerHTML = '<p class="gallery__empty">' + escapeHtml(t("galleryEmpty")) + "</p>";
      return;
    }

    const folders = document.createElement("div");
    folders.className = "gallery-folders";
    grid.appendChild(folders);

    for (let g = 0; g < groups.length; g++) {
      const group = groups[g];
      const details = document.createElement("details");
      details.className = "gallery-folder";
      const groupKey = group.isDraft ? "__draft" : (normalizeEventName(group.event) || "__none");
      details.dataset.groupKey = groupKey;
      if (group.isCurrent || openKeys.has(groupKey)) details.open = true;

      const summary = document.createElement("summary");
      summary.className = "gallery-folder__head";

      const icon = document.createElement("span");
      icon.className = "gallery-folder__icon";
      icon.innerHTML = GALLERY_ICON_FOLDER;

      const text = document.createElement("span");
      text.className = "gallery-folder__text";
      const title = document.createElement("span");
      title.className = "gallery-folder__title";
      title.textContent = group.event || t("noEvent");
      const meta = document.createElement("span");
      meta.className = "gallery-folder__meta";
      meta.textContent = group.dateLabel || t("certCount", { n: group.records.length });
      text.appendChild(title);
      text.appendChild(meta);

      const count = document.createElement("span");
      count.className = "gallery-folder__count";
      count.textContent = t("certCount", { n: group.records.length });

      summary.appendChild(icon);
      summary.appendChild(text);
      summary.appendChild(count);

      if (!group.isDraft) {
        const openBtn = document.createElement("button");
        openBtn.type = "button";
        openBtn.className = "gallery-folder__open";
        openBtn.textContent = t("openInStudio");
        openBtn.addEventListener("click", (evt) => {
          evt.preventDefault();
          evt.stopPropagation();
          loadEventGroup(group);
        });
        summary.appendChild(openBtn);
      }

      const chevron = document.createElement("span");
      chevron.innerHTML = GALLERY_ICON_CHEVRON;
      summary.appendChild(chevron.firstChild);

      const body = document.createElement("div");
      body.className = "gallery-folder__body";
      const gridEl = document.createElement("div");
      gridEl.className = "gallery-grid";
      body.appendChild(gridEl);

      details.appendChild(summary);
      details.appendChild(body);
      folders.appendChild(details);

      for (let i = 0; i < group.records.length; i++) {
        const rec = group.records[i];
        const card = buildGalleryCard(rec, group);
        gridEl.appendChild(card);

        if (!rec.thumb && group.isCurrent) {
          const key = galleryThumbKey(rec);
          let src = galleryThumbCache.get(key);
          if (!src) {
            try {
              src = makeRecordThumb(rec);
              galleryThumbCache.set(key, src);
            } catch (e) {
              src = null;
            }
            await nextFrame();
          }
          if (src) applyGalleryThumb(card, src, rec.name);
        }
      }
    }
  }

  async function fetchGalleryRecords() {
    try {
      const res = await fetch("/api/records", { headers: { Accept: "application/json" } });
      if (!res.ok) return null;
      const data = await res.json();
      if (!data || !data.ok || !Array.isArray(data.certificates)) return null;
      return data.certificates;
    } catch (e) {
      return null;
    }
  }

  async function openGallery() {
    const modal = $("galleryModal");
    const grid = $("galleryGrid");
    if (!modal || !grid) return;
    modal.hidden = false;
    grid.innerHTML = '<p class="gallery__empty">' + escapeHtml(t("galleryTitle")) + "…</p>";

    const records = await fetchGalleryRecords();
    if (records) {
      galleryRecords = records;
    } else {
      galleryRecords = state.recipients
        .filter((r) => r.issued)
        .map((r) => ({
          token: r.issued.token,
          certNo: r.issued.certNo || "",
          name: r.name,
          category: r.category,
          identity: r.identity || "",
          institution: r.institution || "",
          email: r.email || "",
          date: r.issued.date || state.settings.date,
          event: state.settings.eventName || ""
        }));
    }
    await renderGallery();
  }

  function openEditRecord(rec) {
    if (!rec) return;
    editingRecord = rec;
    const name = $("editCertName");
    const category = $("editCertCategory");
    const event = $("editCertEvent");
    const date = $("editCertDate");
    if (!name || !category || !event || !date) return;

    category.innerHTML = "";
    CATEGORIES.forEach((key) => {
      const opt = document.createElement("option");
      opt.value = key;
      opt.textContent = uiCategory(key);
      category.appendChild(opt);
    });

    name.value = rec.name || "";
    category.value = normalizeCategory(rec.category) || "peserta";
    event.value = rec.event || state.settings.eventName || "";
    date.value = rec.date || state.settings.date || todayISO();
    openModal("editCertModal");
    name.focus();
    name.select();
  }

  async function handleEditSubmit(evt) {
    evt.preventDefault();
    const rec = editingRecord;
    if (!rec) return;
    const nameValue = String($("editCertName").value || "").trim();
    if (!nameValue) {
      toast(t("toast.emptyName"), true);
      return;
    }

    const payload = {
      name: nameValue,
      category: normalizeCategory($("editCertCategory").value) || "peserta",
      event: String($("editCertEvent").value || "").trim(),
      date: $("editCertDate").value || state.settings.date || todayISO()
    };

    if (rec.token) {
      try {
        const updated = await apiUpdateRecord(rec.token, payload);
        Object.assign(rec, updated);
        const local = state.recipients.find((r) => r.issued && r.issued.token === rec.token);
        if (local) {
          local.name = updated.name;
          local.category = normalizeCategory(updated.category) || "peserta";
          local.identity = updated.identity || "";
          local.email = updated.email || "";
          local.institution = updated.institution || "";
          persist();
          renderRecipientList();
          render();
        }
        toast(t("toast.recordUpdated"));
      } catch (err) {
        console.error(err);
        if (err && err.status === 401) {
          location.href = "/login";
          return;
        }
        toast(t("toast.recordUpdateFail"), true);
        return;
      }
    } else {
      const local = state.recipients.find((r) => r.id === rec.id);
      if (local) {
        local.name = payload.name;
        local.category = payload.category;
      }
      Object.assign(rec, payload);
      persist();
      renderRecipientList();
      render();
      updateIssueStatus();
      toast(t("toast.recordUpdated"));
    }

    editingRecord = null;
    closeModal("editCertModal");
    await renderGallery();
  }

  function loadEventGroup(group) {
    if (!group || group.isDraft || !group.records.length) return;
    if (state.recipients.length && !window.confirm(t("confirm.loadEvent"))) return;

    state.recipients = group.records.map((rec) =>
      newRecipient({
        name: rec.name,
        category: rec.category,
        identity: rec.identity || "",
        email: rec.email || "",
        institution: rec.institution || "",
        issued: rec.token
          ? {
              token: rec.token,
              certNo: rec.certNo || "",
              date: rec.date || "",
              url: buildVerifyUrl(rec.token)
            }
          : null
      })
    );
    state.current = 0;
    openDetailId = null;
    state.settings.eventName = group.event || "";
    const dates = group.records.map((r) => r.date).filter(Boolean).sort();
    if (dates.length) state.settings.date = dates[dates.length - 1];
    const shared = group.records.length > 0 && group.records.every((r) => r.numberMode === "shared" && r.certNo === group.records[0].certNo);
    state.settings.numberMode = shared ? "shared" : "auto";
    state.settings.sharedCertNo = shared ? (group.records[0].certNo || "") : "";

    $("eventName").value = state.settings.eventName;
    $("certDate").value = state.settings.date;
    $("sharedCertNo").value = state.settings.sharedCertNo;
    applyNumberModeUi();

    persist();
    renderRecipientList();
    render();
    updateIssueStatus();
    closeModal("galleryModal");
    toast(t("toast.eventLoaded"));
  }

  /* ---------------- drag layout ---------------- */

  function pointerPosition(evt) {
    const canvas = $("certCanvas");
    const rect = canvas.getBoundingClientRect();
    return {
      x: (evt.clientX - rect.left) / rect.width,
      y: (evt.clientY - rect.top) / rect.height
    };
  }

  function initDrag() {
    const canvas = $("certCanvas");

    canvas.addEventListener("pointerdown", (evt) => {
      if (!isLayoutEditable()) return;
      const p = pointerPosition(evt);
      const keys = ["name", "qr"];
      let hit = null;
      for (let i = 0; i < keys.length; i++) {
        const box = lastBoxes[keys[i]];
        if (!box) continue;
        const x0 = box.x / Cert.dimensions().w;
        const y0 = box.y / Cert.dimensions().h;
        const x1 = (box.x + box.w) / Cert.dimensions().w;
        const y1 = (box.y + box.h) / Cert.dimensions().h;
        if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1) {
          hit = keys[i];
          break;
        }
      }
      if (!hit) return;
      drag = {
        key: hit,
        offsetX: p.x - state.layout[hit].x,
        offsetY: p.y - state.layout[hit].y
      };
      canvas.classList.add("is-dragging");
      canvas.setPointerCapture(evt.pointerId);
      evt.preventDefault();
    });

    canvas.addEventListener("pointermove", (evt) => {
      if (!drag) return;
      const p = pointerPosition(evt);
      const field = state.layout[drag.key];
      field.x = Math.max(0.03, Math.min(0.97, p.x - drag.offsetX));
      field.y = Math.max(0.03, Math.min(0.97, p.y - drag.offsetY));
      scheduleRender();
      evt.preventDefault();
    });

    function endDrag(evt) {
      if (!drag) return;
      drag = null;
      canvas.classList.remove("is-dragging");
      try { canvas.releasePointerCapture(evt.pointerId); } catch (e) { /* ignore */ }
      persist();
      render();
    }

    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
  }

  /* ---------------- modal ---------------- */

  function openModal(id) {
    const el = $(id);
    if (el) el.hidden = false;
  }

  function closeModal(id) {
    const el = $(id);
    if (el) el.hidden = true;
  }

  /* ---------------- events ---------------- */

  function clearTemplate() {
    state.template = null;
    state.color = (PRESETS[state.preset] || PRESETS.navy).text;
    templateImage = buildPreset(state.preset);
    applyTemplateUi();
    persist();
    render();
    toast(t("toast.bgRemoved"));
  }

  function bindEvents() {
    const logout = $("btnLogout");
    if (logout) {
      logout.addEventListener("click", async () => {
        try {
          await fetch("/api/auth/logout", { method: "POST", headers: { Accept: "application/json" } });
        } catch (e) {
          /* ignore */
        }
        location.href = "/login";
      });
    }

    document.querySelectorAll("[data-uilang]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lang = btn.getAttribute("data-uilang") === "en" ? "en" : "id";
        I18N.setLang(lang);
        try { localStorage.setItem(UI_LANG_KEY, lang); } catch (e) { /* ignore */ }
        applyPreviewZoom();
        applyTemplateUi();
        renderRecipientList();
        updateStageMeta();
        updateIssueStatus();
        render();
      });
    });

    $("btnHelp").addEventListener("click", () => openModal("helpModal"));
    $("btnGallery").addEventListener("click", openGallery);
    const editForm = $("editCertForm");
    if (editForm) editForm.addEventListener("submit", handleEditSubmit);
    $("btnDownload").addEventListener("click", downloadPng);
    $("btnZip").addEventListener("click", downloadZip);
    $("btnPrint").addEventListener("click", printCurrent);
    $("btnIssue").addEventListener("click", handleIssueAll);

    document.querySelectorAll("[data-close-modal]").forEach((el) => {
      el.addEventListener("click", () => {
        const id = el.getAttribute("data-close-modal");
        closeModal(id);
        if (id === "editCertModal") editingRecord = null;
      });
    });
    document.addEventListener("keydown", (evt) => {
      if (evt.key === "Escape") {
        if (!$("editCertModal").hidden) {
          closeModal("editCertModal");
          editingRecord = null;
          return;
        }
        if (!$("galleryModal").hidden) {
          closeModal("galleryModal");
          return;
        }
        closeModal("helpModal");
      }
      const tag = (evt.target && evt.target.tagName) || "";
      if (/^(INPUT|TEXTAREA|SELECT)$/.test(tag)) return;
      if (evt.key === "ArrowLeft") setCurrent(state.current - 1);
      if (evt.key === "ArrowRight") setCurrent(state.current + 1);
    });

    $("btnPrev").addEventListener("click", () => setCurrent(state.current - 1));
    $("btnNext").addEventListener("click", () => setCurrent(state.current + 1));

    $("btnAddNames").addEventListener("click", () => {
      const lines = $("nameInput").value.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (!lines.length) {
        toast(t("toast.namesEmpty"), true);
        return;
      }
      const category = $("addCategory").value || "peserta";
      const start = state.recipients.length;
      lines.forEach((name) => state.recipients.push(newRecipient({ name: name, category: category })));
      $("nameInput").value = "";
      state.current = start;
      renderRecipientList();
      render();
      persist();
      updateIssueStatus();
      toast(t("toast.namesAdded", { n: lines.length }));
    });

    $("btnClearNames").addEventListener("click", () => {
      if (!state.recipients.length) return;
      if (!window.confirm(t("confirm.clearNames"))) return;
      state.recipients = [];
      state.current = 0;
      openDetailId = null;
      renderRecipientList();
      render();
      persist();
      updateIssueStatus();
      toast(t("toast.cleared"));
    });

    $("fileInput").addEventListener("change", async (evt) => {
      const file = evt.target.files && evt.target.files[0];
      evt.target.value = "";
      await importFile(file);
    });

    $("bgUpload").addEventListener("change", async (evt) => {
      const file = evt.target.files && evt.target.files[0];
      evt.target.value = "";
      await handleTemplateFile(file);
    });

    const dropzone = $("dropzone");
    ["dragenter", "dragover"].forEach((name) => {
      dropzone.addEventListener(name, (evt) => {
        evt.preventDefault();
        dropzone.classList.add("is-drag");
      });
    });
    ["dragleave", "dragend"].forEach((name) => {
      dropzone.addEventListener(name, () => dropzone.classList.remove("is-drag"));
    });
    dropzone.addEventListener("drop", async (evt) => {
      evt.preventDefault();
      dropzone.classList.remove("is-drag");
      const file = evt.dataTransfer && evt.dataTransfer.files[0];
      await handleTemplateFile(file);
    });

    $("btnClearBg").addEventListener("click", clearTemplate);
    const clearStageBtn = $("btnClearBgStage");
    if (clearStageBtn) clearStageBtn.addEventListener("click", clearTemplate);

    document.querySelectorAll(".preset").forEach((btn) => {
      btn.addEventListener("click", () => {
        const name = btn.getAttribute("data-preset");
        if (!PRESETS[name]) return;
        state.template = null;
        state.preset = name;
        state.color = PRESETS[name].text;
        templateImage = buildPreset(name);
        applyTemplateUi();
        persist();
        render();
      });
    });

    $("certLang").addEventListener("change", (evt) => {
      state.certLang = evt.target.value === "en" ? "en" : "id";
      if (!state.template) templateImage = buildPreset(state.preset);
      renderRecipientList();
      persist();
      render();
    });

    $("nameStyle").addEventListener("change", (evt) => {
      state.nameStyle = evt.target.value;
      persist();
      render();
    });

    $("colorText").addEventListener("input", (evt) => {
      state.color = evt.target.value;
      updateColorLabel();
      persistSoon();
      scheduleRender();
    });

    $("showQr").addEventListener("change", (evt) => {
      state.showQr = !!evt.target.checked;
      persist();
      render();
    });

    $("nameSize").addEventListener("input", (evt) => {
      const pt = Math.max(NAME_MIN_PT, Math.min(NAME_MAX_PT, parseFloat(evt.target.value) || 42));
      state.layout.name.size = namePtToRatio(pt);
      updateNameSizeUi();
      persistSoon();
      scheduleRender();
    });

    $("nameAutoFit").addEventListener("change", (evt) => {
      state.nameFit = !!evt.target.checked;
      persist();
      render();
    });

    $("qrSize").addEventListener("input", (evt) => {
      const pct = parseFloat(evt.target.value) || 11;
      state.layout.qr.size = Math.max(0.05, Math.min(0.3, pct / 100));
      updateQrSizeLabel();
      persistSoon();
      scheduleRender();
    });

    $("layoutMode").addEventListener("change", (evt) => {
      const on = !!evt.target.checked;
      applyLayoutUi();
      toast(t(on ? "toast.layoutOn" : "toast.layoutOff"));
      render();
    });

    $("lockLayout").addEventListener("change", (evt) => {
      state.settings.lockLayout = !!evt.target.checked;
      applyLayoutUi();
      persist();
      render();
      toast(t(state.settings.lockLayout ? "toast.layoutLocked" : "toast.layoutUnlocked"));
    });

    $("btnResetLayout").addEventListener("click", () => {
      state.layout = Cert.defaultLayout();
      applyTemplateUi();
      applyLayoutUi();
      persist();
      render();
    });

    $("btnResetAll").addEventListener("click", () => {
      if (!window.confirm(t("confirm.resetAll"))) return;
      try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
      const lang = state.certLang;
      state = defaultState();
      state.certLang = lang;
      templateImage = buildPreset(state.preset);
      openDetailId = null;
      $("layoutMode").checked = true;
      applyStateToUi();
      persist();
      toast(t("toast.resetDone"));
    });

    $("certPrefix").addEventListener("input", (evt) => {
      state.settings.prefix = evt.target.value;
      persistSoon();
    });

    $("startNumber").addEventListener("input", (evt) => {
      state.settings.startNumber = Math.max(1, parseInt(evt.target.value, 10) || 1);
      persistSoon();
    });

    $("numberMode").addEventListener("change", (evt) => {
      state.settings.numberMode = evt.target.value === "shared" ? "shared" : "auto";
      applyNumberModeUi();
      persist();
    });

    $("sharedCertNo").addEventListener("input", (evt) => {
      state.settings.sharedCertNo = evt.target.value;
      persistSoon();
    });

    $("certDate").addEventListener("change", (evt) => {
      state.settings.date = evt.target.value || todayISO();
      invalidateAllRecipients();
      renderRecipientList();
      render();
      persist();
      updateIssueStatus();
    });

    $("eventName").addEventListener("input", (evt) => {
      state.settings.eventName = evt.target.value;
      persistSoon();
    });

    $("eventName").addEventListener("change", () => {
      invalidateAllRecipients();
      renderRecipientList();
      render();
      persist();
      updateIssueStatus();
    });

    $("verifyUrl").addEventListener("input", (evt) => {
      state.settings.verifyUrl = evt.target.value;
      state.recipients.forEach((rec) => {
        if (rec.issued) rec.issued.url = buildVerifyUrl(rec.issued.token);
      });
      persistSoon();
      scheduleRender();
    });

    $("recipientList").addEventListener("input", (evt) => {
      const field = evt.target.getAttribute("data-field");
      if (!field) return;
      const rec = findRecipient(evt.target);
      if (!rec) return;
      rec[field] = evt.target.value;
      if (field !== "email") invalidateRecipient(rec);
      updateStageMeta();
      scheduleRender();
      scheduleIssueStatus();
      persistSoon();
    });

    $("recipientList").addEventListener("change", (evt) => {
      const field = evt.target.getAttribute("data-field");
      if (field !== "category") return;
      const rec = findRecipient(evt.target);
      if (!rec) return;
      rec.category = normalizeCategory(evt.target.value) || "peserta";
      invalidateRecipient(rec);
      updateStageMeta();
      render();
      renderRecipientList();
      updateIssueStatus();
      persist();
    });

    $("recipientList").addEventListener("click", (evt) => {
      const actionEl = evt.target.closest("[data-action]");
      if (!actionEl) return;
      const rec = findRecipient(actionEl);
      if (!rec) return;
      const action = actionEl.getAttribute("data-action");

      if (action === "detail") {
        openDetailId = openDetailId === rec.id ? null : rec.id;
        const item = actionEl.closest(".recipient-item");
        item.classList.toggle("is-open", openDetailId === rec.id);
        item.querySelector(".recipient-details").hidden = openDetailId !== rec.id;
        return;
      }

      if (action === "delete") {
        const message = (I18N.lang === "en" ? "Remove " : "Hapus ") + rec.name + (I18N.lang === "en" ? " from the list?" : " dari daftar?");
        if (!window.confirm(message)) return;
        const index = state.recipients.findIndex((r) => r.id === rec.id);
        state.recipients.splice(index, 1);
        if (openDetailId === rec.id) openDetailId = null;
        if (state.current >= state.recipients.length) state.current = Math.max(0, state.recipients.length - 1);
        renderRecipientList();
        render();
        persist();
        updateIssueStatus();
      }
    });

    $("recipientList").addEventListener("focusin", (evt) => {
      const rec = findRecipient(evt.target);
      if (!rec) return;
      const idx = state.recipients.findIndex((r) => r.id === rec.id);
      if (idx >= 0 && idx !== state.current) {
        state.current = idx;
        updateCurrentHighlight();
        render();
        persistSoon();
      }
    });

    initDrag();
  }

  /* ---------------- init ---------------- */

  function applyUrlReset() {
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch (e) {
      return false;
    }
    const resetAll = params.get("reset") === "1";
    const resetTemplate = params.has("resetTemplate");
    if (!resetAll && !resetTemplate) return false;

    if (resetAll) {
      try {
        localStorage.removeItem(STORAGE_KEY);
        localStorage.removeItem(UI_LANG_KEY);
      } catch (e) { /* ignore */ }
    } else {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const st = JSON.parse(raw) || {};
          st.template = null;
          if (!PRESETS[st.preset]) st.preset = "navy";
          st.color = (PRESETS[st.preset] || PRESETS.navy).text;
          localStorage.setItem(STORAGE_KEY, JSON.stringify(st));
        }
      } catch (e) { /* ignore */ }
    }

    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("reset");
      url.searchParams.delete("resetTemplate");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch (e) { /* ignore */ }
    window.location.reload();
    return true;
  }

  function init() {
    if (applyUrlReset()) return;

    let savedLang = "id";
    try {
      savedLang = localStorage.getItem(UI_LANG_KEY) || "id";
    } catch (e) {
      savedLang = "id";
    }
    if (savedLang !== "en") savedLang = "id";
    I18N.setLang(savedLang);

    const printStyle = document.createElement("style");
    printStyle.id = "printPageStyle";
    printStyle.textContent = "@media print { @page { size: A4 landscape; margin: 0; } }";
    document.head.appendChild(printStyle);

    $("certPrefix").value = state.settings.prefix || "PMA";
    $("startNumber").value = state.settings.startNumber || 1;
    $("sharedCertNo").value = state.settings.sharedCertNo || "";
    applyNumberModeUi();
    $("certDate").value = state.settings.date || todayISO();
    $("eventName").value = state.settings.eventName || "";
    $("verifyUrl").value = state.settings.verifyUrl || "";
    $("layoutMode").checked = true;
    applyLayoutUi();

    applyPreviewZoom();
    loadSidebarWidth();
    bindSidebarToggle();
    applyTemplateUi();
    bindEvents();
    bindZoomControls();
    bindExportMenu();
    bindSidebarResizer();
    renderRecipientList();
    templateImage = buildPreset(state.preset);
    markSaved(true);
    render();
    updateIssueStatus();
    loadServerConfig();

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(async () => {
        await initTemplate();
        updateIssueStatus();
      }).catch(() => { /* ignore */ });
    } else {
      initTemplate();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
