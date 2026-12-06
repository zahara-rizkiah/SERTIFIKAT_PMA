/* =========================================================
   certificate.js — overlay nama, kategori & QR pada template
   ========================================================= */
(function () {
  "use strict";

  let W = 2339;
  let H = 1654;

  const FONTS = {
    serif: '"Playfair Display", Georgia, serif',
    script: '"Great Vibes", "Segoe Script", cursive',
    cormorant: '"Cormorant Garamond", Georgia, serif',
    sans: '"Inter", system-ui, -apple-system, sans-serif'
  };

  function setOrientation(portrait) {
    if (portrait) {
      W = 1654;
      H = 2339;
    } else {
      W = 2339;
      H = 1654;
    }
  }

  function dimensions() {
    return { w: W, h: H };
  }

  function defaultLayout() {
    return {
      name: { x: 0.5, y: 0.395, size: 0.07, width: 0.76 },
      category: { x: 0.5, y: 0.478, size: 0.024, width: 0.62 },
      qr: { x: 0.87, y: 0.87, size: 0.11 }
    };
  }

  function roundRect(ctx, x, y, w, h, r) {
    if (ctx.roundRect) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      return;
    }
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function drawCover(ctx, img) {
    const iw = img.naturalWidth || img.width;
    const ih = img.naturalHeight || img.height;
    if (!iw || !ih) return;
    const scale = Math.max(W / iw, H / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);
  }

  function isLightColor(hex) {
    if (!hex) return false;
    let h = String(hex).replace("#", "").trim();
    if (h.length === 3) h = h.split("").map((c) => c + c).join("");
    const n = parseInt(h, 16);
    if (isNaN(n)) return false;
    const r = (n >> 16) & 255;
    const g = (n >> 8) & 255;
    const b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.6;
  }

  function setSpacing(ctx, px) {
    try { ctx.letterSpacing = px + "px"; } catch (e) { /* unsupported */ }
  }

  function drawFitText(ctx, text, opts) {
    const x = opts.x * W;
    const y = opts.y * H;
    const maxW = opts.maxWidth * W;
    let size = opts.size * Math.min(W, H);
    const family = FONTS[opts.font] || FONTS.serif;
    let font = (opts.italic ? "italic " : "") + (opts.weight || "400") + " " + Math.round(size) + "px " + family;
    ctx.font = font;
    setSpacing(ctx, 0);
    let width = ctx.measureText(text).width;
    let guard = 0;
    if (opts.fit !== false) {
      while (width > maxW && size > 10 && guard < 60) {
        size *= 0.96;
        font = (opts.italic ? "italic " : "") + (opts.weight || "400") + " " + Math.round(size) + "px " + family;
        ctx.font = font;
        width = ctx.measureText(text).width;
        guard++;
      }
    }
    ctx.save();
    ctx.font = font;
    setSpacing(ctx, size * (opts.spacing || 0));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = opts.color;
    ctx.shadowColor = opts.shadow || "transparent";
    ctx.shadowBlur = opts.shadow ? Math.max(3, size * 0.035) : 0;
    ctx.shadowOffsetY = opts.shadow ? Math.max(1, size * 0.02) : 0;
    ctx.fillText(text, x, y);
    ctx.restore();
    setSpacing(ctx, 0);
    return { width: ctx.measureText(text).width, height: size * 1.3, size };
  }

  /* ---------------- QR ---------------- */

  const qrCache = new Map();

  function buildQr(data) {
    if (qrCache.has(data)) return qrCache.get(data);
    let canvas = null;
    try {
      if (typeof qrcode === "function") {
        const qr = qrcode(0, "M");
        qr.addData(data);
        qr.make();
        const count = qr.getModuleCount();
        const cell = Math.max(3, Math.ceil(360 / count));
        const pad = 2;
        canvas = document.createElement("canvas");
        canvas.width = count * cell + pad * 2;
        canvas.height = canvas.width;
        const c = canvas.getContext("2d");
        c.fillStyle = "#ffffff";
        c.fillRect(0, 0, canvas.width, canvas.height);
        c.fillStyle = "#101828";
        for (let r = 0; r < count; r++) {
          for (let col = 0; col < count; col++) {
            if (qr.isDark(r, col)) c.fillRect(pad + col * cell, pad + r * cell, cell, cell);
          }
        }
      }
    } catch (e) {
      canvas = null;
    }
    qrCache.set(data, canvas);
    return canvas;
  }

  function drawQr(ctx, field, verifyUrl, editing, lang, final) {
    if (!verifyUrl && final) return null;
    const unit = Math.min(W, H);
    const size = field.size * unit;
    const cx = field.x * W;
    const cy = field.y * H;
    const pad = Math.round(size * 0.075);
    const x0 = cx - size / 2;
    const y0 = cy - size / 2;

    ctx.save();
    ctx.shadowColor = "rgba(10, 20, 35, 0.22)";
    ctx.shadowBlur = Math.round(size * 0.1);
    ctx.shadowOffsetY = Math.round(size * 0.025);
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, x0, y0, size, size, size * 0.06);
    ctx.fill();
    ctx.restore();

    if (verifyUrl) {
      const qr = buildQr(verifyUrl);
      if (qr) {
        const inner = size - pad * 2;
        ctx.drawImage(qr, x0 + pad, y0 + pad, inner, inner);
      }
    } else {
      ctx.save();
      ctx.strokeStyle = "rgba(20, 32, 54, 0.25)";
      ctx.lineWidth = Math.max(2, size * 0.008);
      roundRect(ctx, x0 + pad, y0 + pad, size - pad * 2, size - pad * 2, size * 0.03);
      ctx.stroke();
      ctx.fillStyle = "rgba(20, 32, 54, 0.55)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.font = "700 " + Math.round(size * 0.2) + 'px "Inter", sans-serif';
      ctx.fillText("QR", cx, cy - size * 0.08);
      ctx.font = "500 " + Math.round(size * 0.048) + 'px "Inter", sans-serif';
      ctx.fillText(lang === "en" ? "active on download" : "aktif saat diunduh", cx, cy + size * 0.1);
      ctx.restore();
    }

    if (editing) {
      ctx.save();
      ctx.strokeStyle = "rgba(53, 110, 200, 0.9)";
      ctx.lineWidth = Math.max(2, size * 0.01);
      ctx.setLineDash([12, 8]);
      roundRect(ctx, x0 - 4, y0 - 4, size + 8, size + 8, size * 0.07);
      ctx.stroke();
      ctx.restore();
    }

    return { key: "qr", x: x0, y: y0, w: size, h: size };
  }

  /* ---------------- render ---------------- */

  function render(ctx, m) {
    const layout = m.layout;
    const style = m.style;
    const editing = !!m.editing;
    const textColor = style.color || (isLightColor(style.color) ? "#f7f1e1" : "#1d2a42");
    const shadow = isLightColor(textColor) ? "rgba(0,0,0,0.4)" : "rgba(255,255,255,0.55)";
    const boxes = {};

    ctx.save();
    ctx.clearRect(0, 0, W, H);
    setSpacing(ctx, 0);

    if (m.templateImage) {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
      drawCover(ctx, m.templateImage);
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, W, H);
    }

    const nameText = (m.recipient && m.recipient.name) || "Nama Penerima";
    const nameRes = drawFitText(ctx, nameText, {
      x: layout.name.x,
      y: layout.name.y,
      size: layout.name.size,
      maxWidth: layout.name.width,
      font: style.font || "serif",
      weight: style.font === "script" ? "400" : "600",
      color: textColor,
      shadow: shadow,
      fit: style.fit !== false
    });
    if (editing) {
      ctx.save();
      ctx.strokeStyle = "rgba(53, 110, 200, 0.9)";
      ctx.lineWidth = 3;
      ctx.setLineDash([14, 9]);
      ctx.strokeRect(
        layout.name.x * W - nameRes.width / 2 - 12,
        layout.name.y * H - nameRes.height / 2 - 8,
        nameRes.width + 24,
        nameRes.height + 16
      );
      ctx.restore();
    }
    boxes.name = {
      key: "name",
      x: layout.name.x * W - nameRes.width / 2,
      y: layout.name.y * H - nameRes.height / 2,
      w: nameRes.width,
      h: nameRes.height
    };

    if (style.showQr !== false && m.verifyUrl !== "__hidden__") {
      const qrBox = drawQr(ctx, layout.qr, m.verifyUrl || "", editing, m.lang, !!m.final);
      if (qrBox) boxes.qr = qrBox;
    }

    ctx.restore();
    return boxes;
  }

  window.Cert = {
    setOrientation,
    dimensions,
    defaultLayout,
    render,
    FONTS,
    isLightColor
  };
})();
