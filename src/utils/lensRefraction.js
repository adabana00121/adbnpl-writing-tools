// 光學斜角透鏡折射引擎（v21.1：純 SVG 向量位移圖，修正 Chrome PNG feImage 失效問題）
// 實測發現：Chromium 的 backdrop-filter: url(#filter) 合成器會靜默忽略
// data:image/png 的 feImage，導致邊緣完全沒有折射；改用 data:image/svg+xml
// 向量漸層位移圖＋feGaussianBlur 平滑後，Chrome 即可穩定呈現真實的邊緣彎折。

const PROFILES = {
  panel: {
    band: 40, // 邊緣折射斜角寬度 px
    scale: 80, // 光學彎折強度
    blur: 0, // 零霧度，維持水晶清澈感
    saturate: 1.25,
    brightness: 1.02,
    contrast: 1.03,
  },
  pill: {
    band: 22,
    scale: 56,
    blur: 0,
    saturate: 1.3,
    brightness: 1.03,
    contrast: 1.04,
  },
};

function isChromium() {
  const brands = navigator.userAgentData?.brands || [];
  return (
    !!window.chrome ||
    brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand))
  );
}

/**
 * 以純 SVG 向量漸層生成平滑凸面斜角位移圖（中心 128,128 = 零位移，
 * 越靠近四邊呈二次曲線加速彎折，並透過 plus-lighter 合成 X/Y 向量）。
 */
function buildSvgBevelMap(w, h, r, bandPx) {
  const bandX = Math.min(bandPx, w * 0.42);
  const bandY = Math.min(bandPx, h * 0.42);
  const pct = (px, total) => ((px / total) * 100).toFixed(2);

  const svgStr = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="gx" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="rgb(0,0,0)"/>
      <stop offset="${pct(bandX * 0.25, w)}%" stop-color="rgb(52,0,0)"/>
      <stop offset="${pct(bandX * 0.58, w)}%" stop-color="rgb(100,0,0)"/>
      <stop offset="${pct(bandX, w)}%" stop-color="rgb(128,0,0)"/>
      <stop offset="${pct(w - bandX, w)}%" stop-color="rgb(128,0,0)"/>
      <stop offset="${pct(w - bandX * 0.58, w)}%" stop-color="rgb(156,0,0)"/>
      <stop offset="${pct(w - bandX * 0.25, w)}%" stop-color="rgb(204,0,0)"/>
      <stop offset="100%" stop-color="rgb(255,0,0)"/>
    </linearGradient>
    <linearGradient id="gy" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="rgb(0,0,0)"/>
      <stop offset="${pct(bandY * 0.25, h)}%" stop-color="rgb(0,52,0)"/>
      <stop offset="${pct(bandY * 0.58, h)}%" stop-color="rgb(0,100,0)"/>
      <stop offset="${pct(bandY, h)}%" stop-color="rgb(0,128,0)"/>
      <stop offset="${pct(h - bandY, h)}%" stop-color="rgb(0,128,0)"/>
      <stop offset="${pct(h - bandY * 0.58, h)}%" stop-color="rgb(0,156,0)"/>
      <stop offset="${pct(h - bandY * 0.25, h)}%" stop-color="rgb(0,204,0)"/>
      <stop offset="100%" stop-color="rgb(0,255,0)"/>
    </linearGradient>
  </defs>
  <rect width="${w}" height="${h}" rx="${r}" fill="rgb(0,0,128)"/>
  <rect width="${w}" height="${h}" rx="${r}" fill="url(#gx)" style="mix-blend-mode: plus-lighter"/>
  <rect width="${w}" height="${h}" rx="${r}" fill="url(#gy)" style="mix-blend-mode: plus-lighter"/>
</svg>`;

  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svgStr);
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
  feImage.setAttribute("href", buildSvgBevelMap(w, h, r, profile.band));
  feImage.setAttribute("x", "0");
  feImage.setAttribute("y", "0");
  feImage.setAttribute("width", String(w));
  feImage.setAttribute("height", String(h));
  feImage.setAttribute("preserveAspectRatio", "none");
  feImage.setAttribute("result", "mapRaw");

  const blurMap = document.createElementNS(SVGNS, "feGaussianBlur");
  blurMap.setAttribute("in", "mapRaw");
  blurMap.setAttribute("stdDeviation", kind === "pill" ? "3" : "5");
  blurMap.setAttribute("result", "map");

  const disp = document.createElementNS(SVGNS, "feDisplacementMap");
  disp.setAttribute("in", "SourceGraphic");
  disp.setAttribute("in2", "map");
  disp.setAttribute("scale", String(profile.scale));
  disp.setAttribute("xChannelSelector", "R");
  disp.setAttribute("yChannelSelector", "G");

  filter.appendChild(feImage);
  filter.appendChild(blurMap);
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
