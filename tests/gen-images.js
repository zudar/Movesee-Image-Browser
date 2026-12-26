'use strict';
/* 生成测试用 PNG（不依赖第三方库，手写最小 PNG 编码）
   用法：node tests/gen-images.js            -> TEMP\limg-many 800 张 800x600
        COUNT=10 W=600 H=400 OUT=... node tests/gen-images.js */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c;
  const table = (() => {
    const t = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })();
  let crc = -1;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ -1) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}

function makePng(seed, W = 800, H = 600) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;   // bit depth
  ihdr[9] = 2;   // color type RGB
  const raw = Buffer.alloc((W * 3 + 1) * H);
  let p = 0;
  for (let y = 0; y < H; y++) {
    raw[p++] = 0; // filter: none
    for (let x = 0; x < W; x++) {
      raw[p++] = (x + seed * 7) & 0xff;
      raw[p++] = (y + seed * 13) & 0xff;
      raw[p++] = ((x >> 2) + (y >> 2) + seed * 3) & 0xff;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

module.exports = { makePng };

if (require.main === module) {
  const OUT = process.env.OUT || path.join(process.env.TEMP || '.', 'limg-many');
  const COUNT = Number(process.env.COUNT || 800);
  const W = Number(process.env.W || 800);
  const H = Number(process.env.H || 600);
  fs.mkdirSync(OUT, { recursive: true });
  for (let i = 0; i < COUNT; i++) {
    fs.writeFileSync(path.join(OUT, `pic_${String(i).padStart(4, '0')}.png`), makePng(i, W, H));
  }
  console.log(`generated ${COUNT} png (${W}x${H}) in ${OUT}`);
}
