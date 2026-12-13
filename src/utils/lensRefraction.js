// 光學斜角透鏡折射引擎（v20.1：高透亮水晶玻璃）
// 原理：以圓角矩形 SDF 的解析梯度（表面法線）計算邊緣凸面斜角（bevel）折射，
// 中心區域完全不位移以維持文字清晰，只在邊緣窄帶內產生明顯的光學彎折。
// 降低 blur 至 2.5px / 1.5px，讓背景色彩與邊緣折射清晰可見，不糊成白卡。

const PROFILES = {
  panel: {
    band: 28, // 邊緣光學斜角寬度 px
    scale: 44, // 強化邊緣折射彎曲度，讓水晶厚度感一眼可見
    blur: 2.5, // 極低霧度：維持清澈透明感
    saturate: 1.75,
    brightness: 1.03,
    contrast: 1.02,
  },
  pill: {
    band: 16,
    scale: 32,
    blur: 1.5,
    saturate: 1.85,
    brightness: 1.04,
    contrast: 1.03,
  },
};

const MAX_PIXELS = 220000;

function isChromium() {
  const brands = navigator.userAgentData?.brands || [];
  return (
    !!window.chrome ||
    brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand))
  );
}

function buildBevelMap(w, h, r, bandPx) {
  let scale = 1;
  if (w * h > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (w * h));
  const cw = Math.max(2, Math.round(w * scale));
  const ch = Math.max(2, Math.round(h * scale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(cw, ch);
  const d = img.data;

  const cx = cw / 2;
  const cy = ch / 2;
  const rr = Math.min(r * scale, cx, cy);
  const hx = Math.max(0, cx - rr);
  const hy = Math.max(0, cy - rr);
  const band = Math.max(2, bandPx * scale);

  for (let y = 0; y < ch; y++) {
    const py = y + 0.5;
    const dy0 = py - cy;
    const sy = dy0 >= 0 ? 1 : -1;
    const qy = Math.abs(dy0) - hy;

    for (let x = 0; x < cw; x++) {
      const px = x + 0.5;
      const dx0 = px - cx;
      const sx = dx0 >= 0 ? 1 : -1;
      const qx = Math.abs(dx0) - hx;

      const ax = Math.max(qx, 0);
      const ay = Math.max(qy, 0);
      const outLen = Math.sqrt(ax * ax + ay * ay);
      const sd = outLen + Math.min(Math.max(qx, qy), 0) - rr;
      const inward = Math.max(0, -sd);

      const i = (y * cw + x) * 4;
      if (inward >= band) {
        d[i] = 128;
        d[i + 1] = 128;
        d[i + 2] = 128;
        d[i + 3] = 255;
        continue;
      }

      const t = 1 - inward / band;
      const f = Math.pow(t, 2.0);

      let nx = 0;
      let ny = 0;
      if (qx > 0 && qy > 0 && outLen > 1e-4) {
        nx = (-sx * ax) / outLen;
        ny = (-sy * ay) / outLen;
      } else if (qx > qy) {
        nx = -sx;
        ny = 0;
      } else {
        nx = 0;
        ny = -sy;
      }

      const amp = 127 * f;
      d[i] = Math.round(128 + nx * amp);
      d[i + 1] = Math.round(128 + ny * amp);
      d[i + 2] = 128;
      d[i + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

let defs = null;
let uid = 0;
const attached = new WeakMap();

function getKind(el) {
  return el.classList.contains("glass-pill") ? "pill" : "panel";
}

function attachLens(el) {
  const rect = el.getBoundingClientRect();
  const w = Math.round(rect.width);
  const h = Math.round(rect.height);
  if (w < 8 || h < 8) return;

  const kind = getKind(el);
  const profile = PROFILES[kind];
  const r = Math.min(
    parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0,
    w / 2,
    h / 2
  );

  const prev = attached.get(el);
  if (
    prev &&
    prev.kind === kind &&
    Math.abs(prev.w - w) <= 2 &&
    Math.abs(prev.h - h) <= 2 &&
    Math.abs(prev.r - r) <= 1
  ) {
    return;
  }

  const id = prev ? prev.id : `lens-${kind}-${uid++}`;
  const old = document.getElementById(id);
  if (old) old.remove();

  const SVGNS = "http://www.w3.org/2000/svg";
  const filter = document.createElementNS(SVGNS, "filter");
  filter.setAttribute("id", id);
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  filter.setAttribute("width", String(w));
  filter.setAttribute("height", String(h));
  filter.setAttribute("color-interpolation-filters", "sRGB");

  const feImage = document.createElementNS(SVGNS, "feImage");
  feImage.setAttribute("href", buildBevelMap(w, h, r, profile.band));
  feImage.setAttribute("x", "0");
  feImage.setAttribute("y", "0");
  feImage.setAttribute("width", String(w));
  feImage.setAttribute("height", String(h));
  feImage.setAttribute("preserveAspectRatio", "none");
  feImage.setAttribute("result", "map");

  const disp = document.createElementNS(SVGNS, "feDisplacementMap");
  disp.setAttribute("in", "SourceGraphic");
  disp.setAttribute("in2", "map");
  disp.setAttribute("scale", String(profile.scale));
  disp.setAttribute("xChannelSelector", "R");
  disp.setAttribute("yChannelSelector", "G");

  filter.appendChild(feImage);
  filter.appendChild(disp);
  defs.appendChild(filter);

  const chain = `blur(${profile.blur}px) url(#${id}) saturate(${profile.saturate}) brightness(${profile.brightness}) contrast(${profile.contrast})`;
  el.style.webkitBackdropFilter = chain;
  el.style.backdropFilter = chain;

  attached.set(el, { id, w, h, r, kind });
}

export function initLensRefraction() {
  if (typeof window === "undefined" || !isChromium()) return;
  if (defs) return;

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.position = "absolute";
  svg.style.pointerEvents = "none";
  defs = document.createElementNS("http://www.w3.org/2000/svg", "defs");
  svg.appendChild(defs);
  document.body.appendChild(svg);

  const resizeObserver = new ResizeObserver((entries) => {
    for (const entry of entries) attachLens(entry.target);
  });

  const seen = new WeakSet();
  const selector = ".glass-panel, .glass-pill";

  const observeEl = (el) => {
    attachLens(el);
    if (!seen.has(el)) {
      seen.add(el);
      resizeObserver.observe(el);
    }
  };

  const scan = (root) => {
    if (root.matches && root.matches(selector)) {
      observeEl(root);
    }
    if (root.querySelectorAll) {
      root.querySelectorAll(selector).forEach(observeEl);
    }
  };

  scan(document);

  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      scan(document);
    });
  }).observe(document.body, { childList: true, subtree: true });
}
