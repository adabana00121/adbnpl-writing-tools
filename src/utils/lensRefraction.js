// 光學斜角透鏡折射引擎（v22：參考 kube.io Snell 定律＋Apple Convex Squircle＋定向高飽和光暈邊）
// 1. 曲面函數：Apple 偏好的 Convex Squircle y = (1 - (1 - x)^4)^(1/4)，
//    在倒角與平面交界處具備 C2 連續性，徹底消除「硬的一塊」斷層與條碼拉絲。
// 2. 定向高光邊（Specular Rim）：在同一個 SVG 濾鏡內疊加 -55° 光源高光遮罩，
//    並將折射後的背景色以 saturate(4) 映在玻璃極細邊緣上，呈現真實吃色焦散。
// 3. 僅 Chromium 支援 backdrop-filter: url(#svg-filter)；Safari / Firefox 自動走
//    glass.css 的高透亮退路。預覽與匯出節點內沒有任何 .glass-* 元素。

const PROFILES = {
  panel: {
    bezelWidth: 26, // 倒角寬度 px（Squircle 視覺上比實際更細緻自然）
    glassThickness: 14, // 虛擬玻璃厚度，控制 Snell 折射深度
    refractionRatio: 0.55, // 折射倍率（克制且平滑）
    maxScale: 28,
    blur: 0.8,
    rimWidth: 2.5,
    specularSaturation: 4,
    specularOpacity: 0.65,
    saturate: 1.25,
    brightness: 1.04,
  },
  pill: {
    bezelWidth: 16,
    glassThickness: 10,
    refractionRatio: 0.65,
    maxScale: 20,
    blur: 0.4,
    rimWidth: 2.2,
    specularSaturation: 4.5,
    specularOpacity: 0.72,
    saturate: 1.3,
    brightness: 1.05,
  },
};

const MAX_PIXELS = 220000;
const PROFILE_CACHE = new Map();

function isChromium() {
  const brands = navigator.userAgentData?.brands || [];
  return (
    !!window.chrome ||
    brands.some((b) => /Chromium|Google Chrome|Microsoft Edge/i.test(b.brand))
  );
}

/**
 * 以 Snell 定律（n1=1.0 空氣 → n2=1.5 玻璃）與 Apple Convex Squircle 曲面
 * 預先計算 1D 折射位移曲線（快取重用，避免重複計算）。
 */
function getSquircleSnellProfile(bezelWidth, glassThickness, ior = 1.5, samples = 128) {
  const key = `${bezelWidth}:${glassThickness}:${ior}:${samples}`;
  if (PROFILE_CACHE.has(key)) return PROFILE_CACHE.get(key);

  const f = (x) => Math.pow(Math.max(0, 1 - Math.pow(1 - x, 4)), 0.25);
  const raw = new Float32Array(samples);
  let maxDisp = 0;

  for (let i = 0; i < samples; i++) {
    const x = (i + 0.5) / samples; // 0 = 外緣, 1 = 平面內界
    const eps = 0.001;
    const x0 = Math.max(0.0001, x - eps);
    const x1 = Math.min(0.9999, x + eps);
    const deriv = (f(x1) - f(x0)) / (x1 - x0);
    const theta1 = Math.atan(deriv);
    const theta2 = Math.asin(Math.min(1, Math.sin(theta1) / ior));
    const deflect = theta1 - theta2;
    const h = f(x) * bezelWidth + glassThickness;
    const disp = h * Math.tan(deflect);
    raw[i] = disp;
    if (disp > maxDisp) maxDisp = disp;
  }

  const norm = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    norm[i] = maxDisp > 0 ? raw[i] / maxDisp : 0;
  }

  const result = { norm, maxDisp };
  PROFILE_CACHE.set(key, result);
  return result;
}

/**
 * 依據面板尺寸與圓角生成兩張貼圖：
 * - dispUrl：Snell 定律凸面 Squircle 位移圖（R=X, G=Y，128=無位移）
 * - specUrl：-55° 定向玻璃高光邊緣遮罩（兼顧主高光與對角焦散）
 */
function buildOpticalMaps(w, h, r, profile) {
  let sc = 1;
  if (w * h > MAX_PIXELS) sc = Math.sqrt(MAX_PIXELS / (w * h));
  const cw = Math.max(2, Math.round(w * sc));
  const ch = Math.max(2, Math.round(h * sc));

  const { norm, maxDisp } = getSquircleSnellProfile(
    profile.bezelWidth,
    profile.glassThickness
  );

  const dispCanvas = document.createElement("canvas");
  dispCanvas.width = cw;
  dispCanvas.height = ch;
  const dCtx = dispCanvas.getContext("2d");
  const dImg = dCtx.createImageData(cw, ch);
  const dd = dImg.data;

  const specCanvas = document.createElement("canvas");
  specCanvas.width = cw;
  specCanvas.height = ch;
  const sCtx = specCanvas.getContext("2d");
  const sImg = sCtx.createImageData(cw, ch);
  const sd = sImg.data;

  const cx = cw / 2;
  const cy = ch / 2;
  const rr = Math.min(r * sc, cx, cy);
  const hx = Math.max(0, cx - rr);
  const hy = Math.max(0, cy - rr);
  const bw = Math.max(2, Math.min(profile.bezelWidth * sc, Math.min(cx, cy) * 0.8));
  const rimPx = Math.max(1, profile.rimWidth * sc);

  const lx = Math.cos((-55 * Math.PI) / 180);
  const ly = Math.sin((-55 * Math.PI) / 180);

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
      const dist = outLen + Math.min(Math.max(qx, qy), 0) - rr;
      const inward = Math.max(0, -dist);
      const i = (y * cw + x) * 4;

      if (inward >= bw) {
        dd[i] = 128;
        dd[i + 1] = 128;
        dd[i + 2] = 128;
        dd[i + 3] = 255;
        sd[i] = 255;
        sd[i + 1] = 255;
        sd[i + 2] = 255;
        sd[i + 3] = 0;
        continue;
      }

      const u = inward / bw;
      const idx = Math.min(127, Math.floor(u * 128));
      const mag = norm[idx];

      let nx = 0;
      let ny = 0;
      if (qx > 0 && qy > 0 && outLen > 1e-4) {
        nx = (-sx * ax) / outLen;
        ny = (-sy * ay) / outLen;
      } else if (qx > qy) {
        nx = -sx;
      } else {
        ny = -sy;
      }

      dd[i] = Math.round(128 + nx * mag * 127);
      dd[i + 1] = Math.round(128 + ny * mag * 127);
      dd[i + 2] = 128;
      dd[i + 3] = 255;

      const rimFalloff = Math.pow(Math.max(0, 1 - inward / rimPx), 1.6);
      const dot = Math.abs(nx * lx + ny * ly);
      const specAlpha = Math.min(1, rimFalloff * (0.35 + 0.65 * Math.pow(dot, 1.5)));
      sd[i] = 255;
      sd[i + 1] = 255;
      sd[i + 2] = 255;
      sd[i + 3] = Math.round(specAlpha * 235);
    }
  }

  dCtx.putImageData(dImg, 0, 0);
  sCtx.putImageData(sImg, 0, 0);

  return {
    dispUrl: dispCanvas.toDataURL("image/png"),
    specUrl: specCanvas.toDataURL("image/png"),
    maxDisp,
  };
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

  const { dispUrl, specUrl, maxDisp } = buildOpticalMaps(w, h, r, profile);
  const effectiveScale = Math.min(
    profile.maxScale,
    maxDisp * profile.refractionRatio
  );

  const SVGNS = "http://www.w3.org/2000/svg";
  const filter = document.createElementNS(SVGNS, "filter");
  filter.setAttribute("id", id);
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  filter.setAttribute("width", String(w));
  filter.setAttribute("height", String(h));
  filter.setAttribute("color-interpolation-filters", "sRGB");

  // 1. 極微柔焦背景，保持水晶清澈度
  const bgBlur = document.createElementNS(SVGNS, "feGaussianBlur");
  bgBlur.setAttribute("in", "SourceGraphic");
  bgBlur.setAttribute("stdDeviation", String(profile.blur));
  bgBlur.setAttribute("result", "blurred_bg");

  // 2. 載入 Convex Squircle Snell 位移圖
  const fiDisp = document.createElementNS(SVGNS, "feImage");
  fiDisp.setAttribute("href", dispUrl);
  fiDisp.setAttribute("x", "0");
  fiDisp.setAttribute("y", "0");
  fiDisp.setAttribute("width", String(w));
  fiDisp.setAttribute("height", String(h));
  fiDisp.setAttribute("preserveAspectRatio", "none");
  fiDisp.setAttribute("result", "disp_map");

  // 3. 執行光學折射位移
  const disp = document.createElementNS(SVGNS, "feDisplacementMap");
  disp.setAttribute("in", "blurred_bg");
  disp.setAttribute("in2", "disp_map");
  disp.setAttribute("scale", effectiveScale.toFixed(1));
  disp.setAttribute("xChannelSelector", "R");
  disp.setAttribute("yChannelSelector", "G");
  disp.setAttribute("result", "displaced");

  // 4. 高飽和折射層（供邊緣吃色焦散使用）
  const sat = document.createElementNS(SVGNS, "feColorMatrix");
  sat.setAttribute("in", "displaced");
  sat.setAttribute("type", "saturate");
  sat.setAttribute("values", String(profile.specularSaturation));
  sat.setAttribute("result", "displaced_sat");

  // 5. 載入定向高光邊緣遮罩
  const fiSpec = document.createElementNS(SVGNS, "feImage");
  fiSpec.setAttribute("href", specUrl);
  fiSpec.setAttribute("x", "0");
  fiSpec.setAttribute("y", "0");
  fiSpec.setAttribute("width", String(w));
  fiSpec.setAttribute("height", String(h));
  fiSpec.setAttribute("preserveAspectRatio", "none");
  fiSpec.setAttribute("result", "spec_layer");

  // 6. 以高光邊緣遮罩裁出高飽和彩邊
  const specSat = document.createElementNS(SVGNS, "feComposite");
  specSat.setAttribute("in", "displaced_sat");
  specSat.setAttribute("in2", "spec_layer");
  specSat.setAttribute("operator", "in");
  specSat.setAttribute("result", "spec_colored");

  // 7. 柔化白色鏡面高光不透明度
  const specFade = document.createElementNS(SVGNS, "feComponentTransfer");
  specFade.setAttribute("in", "spec_layer");
  specFade.setAttribute("result", "spec_faded");
  const feFuncA = document.createElementNS(SVGNS, "feFuncA");
  feFuncA.setAttribute("type", "linear");
  feFuncA.setAttribute("slope", String(profile.specularOpacity));
  specFade.appendChild(feFuncA);

  // 8. 合成：折射底層 + 吃色焦散邊 + 定向白高光
  const m1 = document.createElementNS(SVGNS, "feBlend");
  m1.setAttribute("in", "spec_colored");
  m1.setAttribute("in2", "displaced");
  m1.setAttribute("mode", "normal");
  m1.setAttribute("result", "with_color_rim");

  const m2 = document.createElementNS(SVGNS, "feBlend");
  m2.setAttribute("in", "spec_faded");
  m2.setAttribute("in2", "with_color_rim");
  m2.setAttribute("mode", "screen");

  filter.appendChild(bgBlur);
  filter.appendChild(fiDisp);
  filter.appendChild(disp);
  filter.appendChild(sat);
  filter.appendChild(fiSpec);
  filter.appendChild(specSat);
  filter.appendChild(specFade);
  filter.appendChild(m1);
  filter.appendChild(m2);
  defs.appendChild(filter);

  const chain = `url(#${id}) saturate(${profile.saturate}) brightness(${profile.brightness})`;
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
