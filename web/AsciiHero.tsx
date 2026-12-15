import { useEffect, useRef, useState } from "react";
import { PauseGlyph, PlayGlyph } from "./icons";

const ground = "#0f1114";
const lanternNx = 0.635,
  lanternNy = 0.1598,
  waterY = 0.6217;
const skyThreshold = 0.275,
  skySoftness = 0.085,
  skyMaxY = 0.635;
const ramp = " .,:;-~=+*#%@";
const bayer = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5],
];
const clamp = (n: number) => Math.max(0, Math.min(1, n));

function rebuildGrid(
  canvas: HTMLCanvasElement,
  image: HTMLImageElement,
  width: number,
  height: number,
  dpr: number,
) {
  const css = getComputedStyle(canvas);
  const art = (key: string, fallback: number) =>
    parseFloat(css.getPropertyValue("--art-" + key) || String(fallback));
  const scale = art("cell", 1),
    light = art("light", 1);
  const cellW = 3.7 * scale,
    cellH = 6.1 * scale,
    fontPx = 6.4 * scale;
  const cols = Math.ceil(width / cellW),
    rows = Math.ceil(height / cellH);
  const iw = image.naturalWidth,
    ih = image.naturalHeight;
  const cover = Math.max(width / iw, height / ih) * art("zoom", 1);
  const sw = width / cover,
    sh = height / cover;
  const sx = (iw - sw) * art("x", 0.64);
  const sy = Math.min(ih - sh, ih * art("top", 1), (ih - sh) * art("y", 1));
  const lx = (lanternNx * iw - sx) * cover,
    ly = (lanternNy * ih - sy) * cover;
  const waterRow = Math.max(0, Math.ceil(((waterY * ih - sy) * cover) / cellH));

  // The only surface that ever sees the photograph is the one-pixel-per-cell sampler.
  const sampler = document.createElement("canvas");
  sampler.width = cols;
  sampler.height = rows;
  const sample = sampler.getContext("2d", { willReadFrequently: true })!;
  sample.imageSmoothingQuality = "high";
  sample.drawImage(image, sx, sy, sw, sh, 0, 0, cols, rows);
  const pixels = sample.getImageData(0, 0, cols, rows).data;

  function surface(target: HTMLCanvasElement) {
    target.width = Math.round(width * dpr);
    target.height = Math.round(height * dpr);
    const ctx = target.getContext("2d", { alpha: false })!;
    ctx.scale(dpr, dpr);
    ctx.font = "700 " + fontPx + 'px "SF Mono", Menlo, ui-monospace, monospace';
    ctx.textBaseline = "top";
    ctx.fillStyle = ground;
    ctx.fillRect(0, 0, width, height);
    return ctx;
  }
  const ctx = surface(canvas);
  const plate = surface(document.createElement("canvas"));

  function cell(
    target: CanvasRenderingContext2D,
    row: number,
    col: number,
    source = col,
    shimmer = 1,
    boost = 0,
  ) {
    const i = (row * cols + source) * 4;
    const r = pixels[i],
      g = pixels[i + 1],
      b = pixels[i + 2];
    const rawLum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const lum = rawLum * shimmer + boost;
    if (lum < 0.044) return;
    const py = row * cellH;
    const ny = (sy + (py + cellH / 2) / cover) / ih;
    // Separate the bronze from the neutral sky, including the shadow side
    // of each pier where the red-blue spread is only a few levels.
    const warm = r - b > 7;
    const cool = ny > waterY && b >= r - 5;
    const skyBlend =
      ny < skyMaxY && !warm && boost < 0.025
        ? clamp((skyThreshold - rawLum) / skySoftness)
        : 0;
    const norm = clamp((lum - 0.032) / (warm ? 0.61 : 0.8));
    const lit = Math.pow(norm, cool ? 0.48 : 0.54);
    const curved = lit * (1 - skyBlend) + Math.pow(norm, 1.12) * 0.5 * skyBlend;
    const dither = (bayer[row & 3][col & 3] / 16 - 0.5) * (0.85 / ramp.length);
    const glyph =
      ramp[Math.max(1, Math.floor(clamp(curved + dither) * (ramp.length - 1)))];
    const footFade = clamp((height - py) / 40);
    const topFade = clamp(py / (height * 0.03));
    const alpha =
      ((0.74 + curved * 0.26) * (1 - skyBlend) +
        Math.min(0.54, 0.28 + curved * 0.42) * skyBlend) *
      footFade *
      topFade;
    if (alpha < 0.04) return;
    const gray = rawLum * 255 * 0.88 + 26;
    let red, green, blue;
    if (warm || boost) {
      red = r * 1.64 + 55 + boost * 480;
      green = Math.min(252, g * 1.58 + 45 + boost * 405);
      blue = Math.min(232, b * 1.45 + 34 + boost * 295);
    } else if (cool) {
      red = Math.min(192, r * 1.38 + 36);
      green = Math.min(236, g * 1.58 + 55);
      blue = b * 1.68 + 76;
    } else {
      red = (r * 1.48 + 44) * (1 - skyBlend) + gray * skyBlend;
      green = (g * 1.46 + 42) * (1 - skyBlend) + (gray + 1) * skyBlend;
      blue =
        Math.min(250, b * 1.42 + 40) * (1 - skyBlend) + (gray + 3) * skyBlend;
    }
    target.fillStyle = `rgba(${Math.round(red)},${Math.round(green)},${Math.round(blue)},${alpha.toFixed(3)})`;
    target.fillText(glyph, col * cellW, py);
  }
  for (let row = 0; row < Math.min(waterRow, rows); row++) {
    for (let col = 0; col < cols; col++) cell(plate, row, col);
  }

  const length = width * 0.42,
    reach = 18 * light;
  return (t: number, pointer: number) => {
    // Blit an opaque base (including blank water rows) before each pass.
    ctx.drawImage(plate.canvas, 0, 0, width, height);
    const angle = -3.02 + Math.sin(t * 0.52) * 0.08 + (pointer - 0.4) * 0.08;
    const cos = Math.cos(angle),
      sin = Math.sin(angle);
    const radius = 6 * light + length * 0.11;
    const top = Math.max(
      0,
      Math.floor((ly + length * sin - radius - reach) / cellH),
    );
    const bottom = Math.min(
      waterRow,
      Math.ceil((ly + Math.max(reach, length * sin + radius)) / cellH),
    );
    for (let row = top; row < bottom; row++) {
      const dy = row * cellH - ly;
      for (
        let col = Math.max(0, Math.floor((lx - length) / cellW));
        col * cellW < lx + reach;
        col++
      ) {
        const dx = col * cellW - lx;
        const along = dx * cos + dy * sin;
        const perp = Math.abs(-dx * sin + dy * cos);
        const beam =
          along > 6 * light && along < length
            ? Math.pow(clamp(1 - perp / (6 * light + along * 0.11)), 1.45) *
              (1 - along / length) *
              0.28
            : 0;
        const pulse =
          clamp(1 - Math.hypot(dx, dy) / reach) *
          (0.08 + 0.06 * Math.sin(t * 2.8));
        if (pulse + beam < 0.025) continue;
        ctx.fillStyle = ground;
        ctx.fillRect(col * cellW, row * cellH, cellW + 0.4, cellH + 0.4);
        cell(ctx, row, col, col, 1, pulse + beam);
      }
    }
    for (let row = waterRow; row < rows; row++) {
      const depth = ((row - waterRow) * cellH) / cover / ih;
      // Ease the displacement in below the stone piers.
      const shift = Math.round(
        Math.sin(t * 1.9 + row * 0.72) *
          (0.9 + depth * 4.2) *
          clamp((depth - 0.11) * 9),
      );
      for (let col = 0; col < cols; col++) {
        const source = Math.min(cols - 1, Math.max(0, col + shift));
        const i = (row * cols + source) * 4;
        const shimmer =
          pixels[i] - pixels[i + 2] > 14
            ? 0.86 + 0.18 * Math.sin(t * 3.1 + row * 1.3 + col * 0.22)
            : 0.9 + 0.12 * Math.sin(t * 2.2 + row * 1.05 + col * 0.11);
        cell(ctx, row, col, source, shimmer);
      }
    }
  };
}

export function AsciiHero() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [paused, setPaused] = useState(false);
  const sync = useRef<(paused: boolean) => void>(() => {});
  useEffect(() => {
    const canvas = ref.current!;
    const hero = canvas.parentElement!;
    const image = new Image();
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let draw: ReturnType<typeof rebuildGrid> | undefined;
    let key = "",
      visible = false,
      stopped = false,
      pointer = 0.4;
    let last = 0,
      frame = 0,
      timer = 0;
    function animate(now: number) {
      if (now - last >= 45) {
        draw?.(now / 1000, pointer);
        last = now;
      }
      frame = requestAnimationFrame(animate);
    }
    function resume() {
      cancelAnimationFrame(frame);
      if (visible && draw && !motion.matches && !stopped)
        frame = requestAnimationFrame(animate);
    }
    function resize() {
      const width = canvas.clientWidth,
        height = canvas.clientHeight;
      const dpr = Math.min(
        devicePixelRatio || 1,
        width * height < 400000 ? 3 : 2,
      );
      const box = width + "x" + height + "@" + dpr;
      if (!image.naturalWidth || !width || !height || key === box) return;
      key = box;
      draw = rebuildGrid(canvas, image, width, height, dpr);
      draw(1.4, 0.4);
      resume();
    }
    function debounce() {
      clearTimeout(timer);
      timer = window.setTimeout(resize, 140);
    }
    function point(e: PointerEvent) {
      pointer = clamp(
        (e.clientY - canvas.getBoundingClientRect().top) / canvas.clientHeight,
      );
    }
    sync.current = (value) => {
      stopped = value;
      resume();
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting && entry.intersectionRatio >= 0.05;
        resume();
      },
      { threshold: 0.05 },
    );
    observer.observe(canvas);
    const size = new ResizeObserver(debounce);
    size.observe(canvas);
    window.addEventListener("resize", debounce);
    hero.addEventListener("pointermove", point);
    motion.addEventListener("change", resume);
    image.onload = resize;
    image.onerror = () => hero.classList.add("no-art");
    image.src = "/art/hero-sluice-plate.jpg";
    return () => {
      image.onload = image.onerror = null;
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      size.disconnect();
      window.removeEventListener("resize", debounce);
      hero.removeEventListener("pointermove", point);
      motion.removeEventListener("change", resume);
    };
  }, []);
  const label = paused ? "Play animation" : "Pause animation";
  return (
    <>
      <canvas ref={ref} className="ascii-canvas" aria-hidden="true" />
      <button
        className="motion"
        aria-label={label}
        title={label}
        onClick={() => {
          sync.current(!paused);
          setPaused(!paused);
        }}
      >
        {paused ? <PlayGlyph /> : <PauseGlyph />}
      </button>
    </>
  );
}
