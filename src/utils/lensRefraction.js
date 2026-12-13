// 光學斜角透鏡折射引擎（v20：Apple iOS 26 澄澈日光水晶感）
// 原理：以圓角矩形 SDF 的解析梯度（表面法線）計算邊緣凸面斜角（bevel）折射，
// 中心區域完全不位移以維持文字清晰，只在邊緣窄帶內產生平滑且銳利的光學彎折。
// 同時支援 .glass-panel（面板）與 .glass-pill（縮放膠囊），取代舊版噪點波紋。
// 僅 Chromium 支援 backdrop-filter: url(#svg-filter)，Safari / Firefox 自動走
// CSS 的高透亮 backdrop-filter 退路。
// 注意：預覽與匯出節點內沒有任何 .glass-* 元素，匯出 PNG 永遠不受影響。

const PROFILES = {
  panel: {
    band: 24, // 邊緣光學斜角寬度 px（窄而銳利，中心完全清澈）
    scale: 28, // feDisplacementMap 最大位移強度
    blur: 5, // 低霧度以維持晶透感
    saturate: 1.85,
    brightness: 1.05,
    contrast: 1.02,
  },
  pill: {
    band: 14, // 膠囊曲率較緊，折射帶更集中
    scale: 22,
    blur: 3,
    saturate: 1.9,
    brightness: 1.06,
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

/**
 * 依據元素實際尺寸與圓角，用圓角矩形 SDF 的表面法線（analytical gradient）
 * 生成凸面斜角位移圖：
 * - R 通道：X 軸位移（128 = 0，>128 往右，<128 往左）
 * - G 通道：Y 軸位移（128 = 0，>128 往下，<128 往上）
 * 方向沿邊緣內法線，在圓角處自然徑向收斂，呈現真實打磨玻璃倒角的放大折射。
 */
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
        // 中心完全無位移，維持最高銳利度
        d[i] = 128;
        d[i + 1] = 128;
        d[i + 2] = 128;
        d[i + 3] = 255;
        continue;
      }

      // 凸面斜角曲線：越靠近邊緣折射角越陡（近似 Snell 定律）
      const t = 1 - inward / band;
      const f = Math.pow(t, 2.2);

      // 計算 SDF 往內指向的單位法線 (nx, ny)
      let nx = 0;
      let ny = 0;
      if (qx > 0 && qy > 0 && outLen > 1e-4) {
        // 圓角區域：沿圓角半徑指向內側圓心
        nx = (-sx * ax) / outLen;
        ny = (-sy * ay) / outLen;
      } else if (qx > qy) {
        // 左右直邊：水平指向內側
        nx = -sx;
        ny = 0;
      } else {
        // 上下直邊：垂直指向內側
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
const attached = new WeakMap(); // el -> { id, w, h, r, kind }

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
  if (defs) return; // 只初始化一次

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
