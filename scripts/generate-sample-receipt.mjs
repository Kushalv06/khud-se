import fs from "fs";
import path from "path";
import zlib from "zlib";

const WIDTH = 680;
const HEIGHT = 920;
const pixels = new Uint8Array(WIDTH * HEIGHT * 4);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
  const idx = (y * WIDTH + x) * 4;
  pixels[idx] = r;
  pixels[idx + 1] = g;
  pixels[idx + 2] = b;
  pixels[idx + 3] = a;
}

function fillRect(x, y, w, h, r, g, b) {
  const x0 = Math.max(0, Math.floor(x));
  const y0 = Math.max(0, Math.floor(y));
  const x1 = Math.min(WIDTH, Math.floor(x + w));
  const y1 = Math.min(HEIGHT, Math.floor(y + h));
  for (let py = y0; py < y1; py += 1) {
    for (let px = x0; px < x1; px += 1) {
      setPixel(px, py, r, g, b, 255);
    }
  }
}

function drawDashedLine(x0, x1, y, r, g, b) {
  for (let x = x0; x < x1; x += 14) {
    fillRect(x, y, 8, 2, r, g, b);
  }
}

// Crisp 5x7 uppercase/lowercase/digit bitmap font for clean Document AI OCR
const FONT = {
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  ",": ["00000", "00000", "00000", "00000", "00000", "01100", "00100"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "@": ["01110", "10001", "10111", "10101", "10110", "10000", "01110"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "11110", "10001", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11100", "10010", "10001", "10001", "10001", "10010", "11100"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
};

function drawText(text, x, y, scale, r, g, b) {
  const upper = text.toUpperCase();
  let cursorX = x;
  for (const ch of upper) {
    const glyph = FONT[ch] ?? FONT[" "];
    for (let row = 0; row < glyph.length; row += 1) {
      const line = glyph[row];
      for (let col = 0; col < line.length; col += 1) {
        if (line[col] === "1") {
          fillRect(
            cursorX + col * scale,
            y + row * scale,
            scale,
            scale,
            r,
            g,
            b
          );
        }
      }
    }
    cursorX += 6 * scale;
  }
}

// 1. Clean blue-slate super.money outer canvas (zero purple)
fillRect(0, 0, WIDTH, HEIGHT, 29, 78, 216);
// Top slot bar
fillRect(44, 44, WIDTH - 88, 22, 23, 37, 84);
// White paper receipt slip
fillRect(62, 56, WIDTH - 124, 780, 255, 255, 255);

// Serrated bottom triangles
const toothW = 24;
for (let tx = 62; tx < WIDTH - 62; tx += toothW) {
  for (let row = 0; row < 14; row += 1) {
    const span = Math.max(0, toothW - row * 2);
    fillRect(tx + row, 836 + row, span, 1, 255, 255, 255);
  }
}

// 2. Brand header: super.money + green check square
fillRect(98, 96, 44, 44, 37, 99, 235);
fillRect(108, 106, 24, 24, 255, 255, 255);
fillRect(114, 112, 12, 12, 37, 99, 235);
drawText("SUPER.MONEY", 160, 106, 4, 15, 23, 42);

// Green success badge
fillRect(512, 178, 72, 72, 22, 163, 74);
// White checkmark strokes inside badge
for (let i = 0; i < 14; i += 1) {
  fillRect(528 + i, 214 + i, 6, 6, 255, 255, 255);
}
for (let i = 0; i < 26; i += 1) {
  fillRect(542 + i, 226 - i, 6, 6, 255, 255, 255);
}

// 3. Payment details (high-contrast black for reliable OCR)
drawText("PAYMENT SUCCESSFUL", 98, 184, 3, 51, 65, 85);
drawText("INR 480", 98, 228, 7, 15, 23, 42);
drawText("DECEMBER 28, 2026 AT 9:42 PM", 98, 304, 2.5, 71, 85, 105);

drawDashedLine(98, WIDTH - 98, 356, 203, 213, 225);

drawText("TO: BIRYANI BY KILO", 98, 392, 3.5, 15, 23, 42);
drawText("FOOD AND DINING ORDER", 98, 434, 2.5, 71, 85, 105);
drawText("BIRYANIBYKILO@ICICI", 98, 468, 2.5, 100, 116, 139);

drawDashedLine(98, WIDTH - 98, 520, 203, 213, 225);

drawText("FROM: AARAV SHARMA", 98, 556, 3, 15, 23, 42);
drawText("XXXXXX4821@SUPERYES", 98, 594, 2.5, 100, 116, 139);

drawDashedLine(98, WIDTH - 98, 646, 203, 213, 225);

drawText("UPI REFERENCE ID: 671698534861", 98, 686, 2.5, 51, 65, 85);
drawText("PAID VIA UPI - YES BANK", 142, 744, 2.5, 100, 116, 139);

// 4. Encode raw RGBA into a valid PNG binary
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const stride = WIDTH * 4;
const raw = Buffer.alloc((stride + 1) * HEIGHT);
for (let y = 0; y < HEIGHT; y += 1) {
  const rowStart = y * (stride + 1);
  raw[rowStart] = 0; // filter type 0
  Buffer.from(pixels.buffer, y * stride, stride).copy(raw, rowStart + 1);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(WIDTH, 0);
ihdr.writeUInt32BE(HEIGHT, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  makeChunk("IHDR", ihdr),
  makeChunk("IDAT", zlib.deflateSync(raw, { level: 9 })),
  makeChunk("IEND", Buffer.alloc(0)),
]);

const outPath = path.resolve(process.cwd(), "web", "public", "sample-upi-receipt.png");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, png);
console.log(`Generated ${outPath} (${png.length} bytes)`);

