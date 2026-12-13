// 光學斜角透鏡折射引擎（v22.3：甜蜜點平衡版）
// 1. 極窄陡降倒角曲線（t^3.4，面板 bezel 22px / scale 42；膠囊 16px / scale 32）：
//    中心 100% 筆直無變形，最外圈約 10–14px 呈現俐落單線彎折並迅速歸零，不打結、不重影。
// 2. 倒角帶內混入 38% 向心透鏡向量（中心為 0），讓垂直線在上下邊緣、水平線在左右邊緣
//    皆能自然弧形折光。
// 3. 零霧度純水晶（不加 feGaussianBlur），並疊加 -55° 定向高飽和（saturate 4.5）吃色高光邊。
// 4. 僅 Chromium 支援 backdrop-filter: url(#svg-filter)；Safari / Firefox 自動走 glass.css 退路。
//    預覽與匯出節點內沒有任何 .glass-* 元素，匯出 PNG 永遠不受影響。

const PROFILES = {
  panel: {
    bezelWidth: 22,
    scale: 42,
    rimWidth: 3.0,
    specularSaturation: 4.5,
    specularOpacity: 0.68,
    saturate: 1.25,
    brightness: 1.03,
  },
  pill: {
    bezelWidth: 16,
    scale: 32,
    rimWidth: 2.4,
    specularSaturation: 4.5,
    specularOpacity: 0.72,
    saturate: 1.3,
    brightness: 1.04,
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

/**
 * 依據面板實際尺寸與圓角生成兩張貼圖：
 * - dispUrl：陡降斜角位移圖（R=X, G=Y，128=無位移）
 * - specUrl：-55° 定向高光邊緣遮罩（兼顧主高光與對角焦散）
 */
function buildOpticalMaps(w, h, r, profile) {
  let sc = 1;
  if (w * h > MAX_PIXELS) sc = Math.sqrt(MAX_PIXELS / (w * h));
  const cw = Math.max(2, Math.round(w * sc));
  const ch = Math.max(2, Math.round(h * sc));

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
  const bw = Math.max(2, Math.min(profile.bezelWidth * sc, Math.min(cx, cy) * 0.75));
  const rimPx = Math.max(1.2, profile.rimWidth * sc);

  const lx = Math.cos((-55 * Math.PI) / 180);
  const ly = Math.sin((-55 * Math.PI) / 180);

  for (let y = 0; y < ch; y++) {
    const py = y + 0.5;
    const nyNorm = (py - cy) / cy;
    const dy0 = py - cy;
    const sy = dy0 >= 0 ? 1 : -1;
    const qy = Math.abs(dy0) - hy;

    for (let x = 0; x < cw; x++) {
      const px = x + 0.5;
      const nxNorm = (px - cx) / cx;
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

      const t = 1 - inward / bw;
      const mag = Math.pow(t, 3.4);

      let bx = 0;
      let by = 0;
      if (qx > 0 && qy > 0 && outLen > 1e-4) {
        bx = (-sx * ax) / outLen;
        by = (-sy * ay) / outLen;
      } else if (qx > qy) {
        bx = -sx;
      } else {
        by = -sy;
      }

      const rLen = Math.sqrt(nxNorm * nxNorm + nyNorm * nyNorm) || 1;
      const rx = -nxNorm / rLen;
      const ry = -nyNorm / rLen;
      let vx = bx * 0.62 + rx * 0.38;
      let vy = by * 0.62 + ry * 0.38;
      const vLen = Math.sqrt(vx * vx + vy * vy) || 1;
      vx /= vLen;
      vy /= vLen;

      dd[i] = Math.round(128 + vx * mag * 127);
      dd[i + 1] = Math.round(128 + vy * mag * 127);
      dd[i + 2] = 128;
      dd[i + 3] = 255;

      const rimFalloff = Math.pow(Math.max(0, 1 - inward / rimPx), 1.5);
      const dot = Math.abs(bx * lx + by * ly);
      const specAlpha = Math.min(1, rimFalloff * (0.38 + 0.62 * Math.pow(dot, 1.5)));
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

  const { dispUrl, specUrl } = buildOpticalMaps(w, h, r, profile);

  const SVGNS = "http://www.w3.org/2000/svg";
  const filter = document.createElementNS(SVGNS, "filter");
  filter.setAttribute("id", id);
  filter.setAttribute("filterUnits", "userSpaceOnUse");
  filter.setAttribute("x", "0");
  filter.setAttribute("y", "0");
  filter.setAttribute("width", String(w));
  filter.setAttribute("height", String(h));
  filter.setAttribute("color-interpolation-filters", "sRGB");

  // 1. 載入陡降斜角位移圖並做極微平滑（消除 8-bit 階梯鋸齒）
  const fiDisp = document.createElementNS(SVGNS, "feImage");
  fiDisp.setAttribute("href", dispUrl);
  fiDisp.setAttribute("x", "0");
  fiDisp.setAttribute("y", "0");
  fiDisp.setAttribute("width", String(w));
  fiDisp.setAttribute("height", String(h));
  fiDisp.setAttribute("preserveAspectRatio", "none");
  fiDisp.setAttribute("result", "disp_raw");

  const dmBlur = document.createElementNS(SVGNS, "feGaussianBlur");
  dmBlur.setAttribute("in", "disp_raw");
  dmBlur.setAttribute("stdDeviation", "0.5");
  dmBlur.setAttribute("result", "disp_map");

  // 2. 零霧度光學折射位移
  const disp = document.createElementNS(SVGNS, "feDisplacementMap");
  disp.setAttribute("in", "SourceGraphic");
  disp.setAttribute("in2", "disp_map");
  disp.setAttribute("scale", String(profile.scale));
  disp.setAttribute("xChannelSelector", "R");
  disp.setAttribute("yChannelSelector", "G");
  disp.setAttribute("result", "displaced");

  // 3. 高飽和折射層（供邊緣吃色焦散使用）
  const sat = document.createElementNS(SVGNS, "feColorMatrix");
  sat.setAttribute("in", "displaced");
  sat.setAttribute("type", "saturate");
  sat.setAttribute("values", String(profile.specularSaturation));
  sat.setAttribute("result", "displaced_sat");

  // 4. 載入 -55° 定向高光邊緣遮罩
  const fiSpec = document.createElementNS(SVGNS, "feImage");
  fiSpec.setAttribute("href", specUrl);
  fiSpec.setAttribute("x", "0");
  fiSpec.setAttribute("y", "0");
  fiSpec.setAttribute("width", String(w));
  fiSpec.setAttribute("height", String(h));
  fiSpec.setAttribute("preserveAspectRatio", "none");
  fiSpec.setAttribute("result", "spec_layer");

  // 5. 裁出高飽和吃色邊緣
  const specSat = document.createElementNS(SVGNS, "feComposite");
  specSat.setAttribute("in", "displaced_sat");
  specSat.setAttribute("in2", "spec_layer");
  specSat.setAttribute("operator", "in");
  specSat.setAttribute("result", "spec_colored");

  // 6. 柔化白色鏡面高光不透明度
  const specFade = document.createElementNS(SVGNS, "feComponentTransfer");
  specFade.setAttribute("in", "spec_layer");
  specFade.setAttribute("result", "spec_faded");
  const feFuncA = document.createElementNS(SVGNS, "feFuncA");
  feFuncA.setAttribute("type", "linear");
  feFuncA.setAttribute("slope", String(profile.specularOpacity));
  specFade.appendChild(feFuncA);

  // 7. 合成：折射底層 + 吃色焦散邊 + 定向白高光
  const m1 = document.createElementNS(SVGNS, "feBlend");
  m1.setAttribute("in", "spec_colored");
  m1.setAttribute("in2", "displaced");
  m1.setAttribute("mode", "normal");
  m1.setAttribute("result", "with_color_rim");

  const m2 = document.createElementNS(SVGNS, "feBlend");
  m2.setAttribute("in", "spec_faded");
  m2.setAttribute("in2", "with_color_rim");
  m2.setAttribute("mode", "screen");

  filter.appendChild(fiDisp);
  filter.appendChild(dmBlur);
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
