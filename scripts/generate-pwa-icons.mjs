import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = process.cwd();
const PUBLIC_DIR = path.join(ROOT, "public");
const ICONS_DIR = path.join(PUBLIC_DIR, "icons");

fs.mkdirSync(ICONS_DIR, { recursive: true });

// 1. Write crisp SVG icon matching VoiceVaultLogo.tsx
const svgContent = `<svg width="512" height="512" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="vvBg" x1="4" y1="2" x2="36" y2="38" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0f766e" />
      <stop offset="100%" stop-color="#114643" />
    </linearGradient>
  </defs>
  <rect x="0" y="0" width="40" height="40" rx="10" fill="url(#vvBg)" />
  <rect x="7" y="8" width="26" height="24" rx="6" stroke="#FFFFFF" stroke-opacity="0.92" stroke-width="2" />
  <rect x="13" y="16" width="2.5" height="8" rx="1.25" fill="#FFFFFF" />
  <rect x="18" y="13" width="2.5" height="14" rx="1.25" fill="#FFFFFF" />
  <rect x="23" y="15" width="2.5" height="10" rx="1.25" fill="#FFFFFF" />
  <circle cx="28" cy="14" r="2.2" fill="#FBBF24" />
</svg>
`;
fs.writeFileSync(path.join(PUBLIC_DIR, "icon.svg"), svgContent, "utf8");

// 2. Pure-Node anti-aliased RGBA rasterizer + PNG encoder for PWA icons
function makeCrcTable() {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
}
const CRC_TABLE = makeCrcTable();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, crcInput, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

function sdRoundedBox(px, py, cx, cy, halfW, halfH, r) {
  const qx = Math.abs(px - cx) - halfW + r;
  const qy = Math.abs(py - cy) - halfH + r;
  const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return outside + inside - r;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function blendOver(dst, sr, sg, sb, sa) {
  const a = clamp01(sa);
  const inv = 1 - a;
  const outA = a + dst.a * inv;
  if (outA <= 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (sr * a + dst.r * dst.a * inv) / outA,
    g: (sg * a + dst.g * dst.a * inv) / outA,
    b: (sb * a + dst.b * dst.a * inv) / outA,
    a: outA,
  };
}

function renderVoiceVaultIcon(size, { maskable = false, opaqueSquare = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const scale = size / 40;
  const aa = 1 / scale;

  // For maskable / apple touch icon, scale foreground glyph cleanly inside safe center
  const fgScale = maskable ? 0.78 : 1.0;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = (x + 0.5) / scale;
      const gy = (y + 0.5) / scale;

      // Teal gradient across diagonal
      const t = clamp01(((gx - 4) * 0.8 + (gy - 2) * 0.9) / 56);
      const bgR = 15 + (17 - 15) * t;
      const bgG = 118 + (70 - 118) * t;
      const bgB = 110 + (67 - 110) * t;

      let pixel = { r: 0, g: 0, b: 0, a: 0 };
      if (maskable || opaqueSquare) {
        pixel = { r: bgR, g: bgG, b: bgB, a: 1 };
      } else {
        const bgDist = sdRoundedBox(gx, gy, 20, 20, 20, 20, 9.5);
        const bgAlpha = clamp01(0.5 - bgDist / aa);
        pixel = { r: bgR, g: bgG, b: bgB, a: bgAlpha };
      }

      if (pixel.a > 0) {
        // Transform coords around center (20,20) for foreground vault artwork
        const fx = 20 + (gx - 20) / fgScale;
        const fy = 20 + (gy - 20) / fgScale;
        const fAa = aa / fgScale;

        // Subtle inner glow highlight
        const glowDist = sdRoundedBox(fx, fy, 20, 20, 13, 12, 6);
        const glowFill = clamp01(0.5 - glowDist / fAa) * 0.06;
        if (glowFill > 0) {
          pixel = blendOver(pixel, 255, 255, 255, glowFill);
        }

        // Vault rounded stroke (centered around x:7..33, y:8..32 -> cx=20, cy=20, hw=13, hh=12, r=6)
        const strokeHalf = 1.0;
        const strokeDist = Math.abs(glowDist) - strokeHalf;
        const strokeAlpha = clamp01(0.5 - strokeDist / fAa) * 0.92;
        if (strokeAlpha > 0) {
          pixel = blendOver(pixel, 255, 255, 255, strokeAlpha);
        }

        // 3 waveform bars matching SVG geometry
        const bars = [
          { x: 13, y: 16, w: 2.5, h: 8 },
          { x: 18, y: 13, w: 2.5, h: 14 },
          { x: 23, y: 15, w: 2.5, h: 10 },
        ];
        for (const bar of bars) {
          const d = sdRoundedBox(
            fx,
            fy,
            bar.x + bar.w / 2,
            bar.y + bar.h / 2,
            bar.w / 2,
            bar.h / 2,
            1.25
          );
          const a = clamp01(0.5 - d / fAa);
          if (a > 0) {
            pixel = blendOver(pixel, 255, 255, 255, a);
          }
        }

        // Warm amber dot at (28, 14), r=2.2 (#FBBF24)
        const dotDist = Math.hypot(fx - 28, fy - 14) - 2.2;
        const dotAlpha = clamp01(0.5 - dotDist / fAa);
        if (dotAlpha > 0) {
          pixel = blendOver(pixel, 251, 191, 36, dotAlpha);
        }
      }

      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(pixel.r);
      buf[idx + 1] = Math.round(pixel.g);
      buf[idx + 2] = Math.round(pixel.b);
      buf[idx + 3] = Math.round(pixel.a * 255);
    }
  }

  return encodePng(size, size, buf);
}

fs.writeFileSync(
  path.join(ICONS_DIR, "icon-192.png"),
  renderVoiceVaultIcon(192)
);
fs.writeFileSync(
  path.join(ICONS_DIR, "icon-512.png"),
  renderVoiceVaultIcon(512)
);
fs.writeFileSync(
  path.join(ICONS_DIR, "icon-maskable-512.png"),
  renderVoiceVaultIcon(512, { maskable: true })
);
fs.writeFileSync(
  path.join(ICONS_DIR, "apple-touch-icon.png"),
  renderVoiceVaultIcon(180, { opaqueSquare: true, maskable: true })
);

console.log("Generated public/icon.svg and PNG app icons in public/icons/");
