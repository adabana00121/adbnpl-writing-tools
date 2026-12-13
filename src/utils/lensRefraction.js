// 光學斜角透鏡折射引擎（v21：WWDC25 / 水滴零霧度水晶玻璃）
// 核心關鍵：真正的 Liquid Glass 中心是「零模糊（blur 0px）」的純淨透明，
// 靠邊緣陡峭的凸面斜角（bevel）把背景線條與光影強烈彎折、壓縮，
// 才會出現水滴／水晶的剔透立體感，而不是磨砂白霧。

const PROFILES = {
  panel: {
    band: 36, // 邊緣折射斜角寬度 px（夠寬才能看清線條在玻璃邊緣彎折）
    scale: 72, // 強光學彎折，模擬厚實玻璃倒角
    blur: 0, // 零霧度！純淨水晶不磨砂
    saturate: 1.25,
    brightness: 1.02,
    contrast: 1.03,
  },
  pill: {
    band: 20,
    scale: 52,
    blur: 0,
    saturate: 1.3,
    brightness: 1.03,
    contrast: 1.04,
  },
};

const MAX_PIXELS = 240000;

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

      // 陡峭凸面曲線：模擬球面／圓角倒角越靠邊緣折射率越劇烈
      const t = 1 - inward / band;
      const f = Math.pow(t, 2.4);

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

  const blurPart = profile.blur > 0 ? `blur(${profile.blur}px) ` : "";
  const chain = `${blurPart}url(#${id}) saturate(${profile.saturate}) brightness(${profile.brightness}) contrast(${profile.contrast})`;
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
