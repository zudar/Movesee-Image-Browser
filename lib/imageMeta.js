'use strict';

/**
 * 极简图片头信息解析：仅读取文件头若干字节，不做完整解码。
 * 返回 { format, width, height, bitDepth }，解析失败时字段为 null。
 */

const fsp = require('fs/promises');

const FORMAT_BY_EXT = {
  '.jpg': 'JPEG', '.jpeg': 'JPEG', '.jpe': 'JPEG',
  '.png': 'PNG', '.bmp': 'BMP', '.gif': 'GIF', '.webp': 'WebP',
  '.tif': 'TIFF', '.tiff': 'TIFF', '.heic': 'HEIC', '.heif': 'HEIF',
  '.avif': 'AVIF', '.ico': 'ICO'
};

function readJpeg(buf) {
  // SOF0..SOF15 中的有效帧头
  const SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let off = 2;
  while (off + 9 < buf.length) {
    if (buf[off] !== 0xff) { off++; continue; }
    const marker = buf[off + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { off += 2; continue; }
    const len = buf.readUInt16BE(off + 2);
    if (SOF.has(marker)) {
      return {
        bitDepth: buf[off + 4],
        height: buf.readUInt16BE(off + 5),
        width: buf.readUInt16BE(off + 7)
      };
    }
    off += 2 + len;
  }
  return {};
}

function readPng(buf) {
  // IHDR: width(4) height(4) bitDepth colorType compression filter interlace
  if (buf.length < 33) return {};
  const colorType = buf[25];
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType] || 1;
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24] * channels
  };
}

function readGif(buf) {
  if (buf.length < 13) return {};
  const packed = buf[10];
  const colorBits = (packed & 0x07) + 1;
  return {
    width: buf.readUInt16LE(6),
    height: buf.readUInt16LE(8),
    bitDepth: colorBits * 3,
    animated: buf.length > 0
  };
}

function readBmp(buf) {
  if (buf.length < 34) return {};
  const headerSize = buf.readUInt32LE(14);
  if (headerSize === 12) {
    return { width: buf.readUInt16LE(18), height: buf.readUInt16LE(20), bitDepth: buf.readUInt16LE(24) };
  }
  return {
    width: buf.readInt32LE(18),
    height: Math.abs(buf.readInt32LE(22)),
    bitDepth: buf.readUInt16LE(28)
  };
}

function readWebp(buf) {
  if (buf.length < 30) return {};
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X') {
    return {
      width: 1 + buf.readUIntLE(24, 3),
      height: 1 + buf.readUIntLE(27, 3),
      bitDepth: 8,
      animated: (buf[20] & 0x02) !== 0
    };
  }
  if (chunk === 'VP8 ') {
    // 帧头：3 字节 frame tag 后为起始码 9D 01 2A，再 2 字节宽 / 2 字节高
    const start = buf.indexOf(Buffer.from([0x9d, 0x01, 0x2a]), 20);
    if (start > 0 && start + 7 < buf.length) {
      return {
        width: buf.readUInt16LE(start + 3) & 0x3fff,
        height: buf.readUInt16LE(start + 5) & 0x3fff,
        bitDepth: 8
      };
    }
  }
  if (chunk === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1, bitDepth: 8 };
  }
  return {};
}

function readTiff(buf) {
  if (buf.length < 8) return {};
  const le = buf.toString('ascii', 0, 2) === 'II';
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const magic = u16(2);
  if (magic !== 42) return {};
  const ifd = u32(4);
  if (ifd + 2 > buf.length) return {};
  const count = u16(ifd);
  let width = null, height = null, bits = null;
  for (let i = 0; i < count; i++) {
    const off = ifd + 2 + i * 12;
    if (off + 12 > buf.length) break;
    const tag = u16(off);
    const type = u16(off + 2);
    const value = type === 3 ? u16(off + 8) : u32(off + 8);
    if (tag === 0x0100) width = value;
    else if (tag === 0x0101) height = value;
    else if (tag === 0x0102) bits = value;
  }
  return { width, height, bitDepth: bits ? bits * 3 : 24 };
}

function readIsobmff(buf) {
  // AVIF / HEIC：在文件头中查 ispe box，取宽高
  const tag = buf.indexOf(Buffer.from('ispe', 'ascii'));
  if (tag < 0 || tag + 16 > buf.length) return {};
  return {
    width: buf.readUInt32BE(tag + 8),
    height: buf.readUInt32BE(tag + 12),
    bitDepth: 8
  };
}

async function readImageMeta(filePath) {
  const ext = require('path').extname(filePath).toLowerCase();
  const result = { format: FORMAT_BY_EXT[ext] || (ext ? ext.slice(1).toUpperCase() : '未知'), width: null, height: null, bitDepth: null };
  let buf;
  try {
    const handle = await fsp.open(filePath, 'r');
    try {
      buf = Buffer.alloc(64 * 1024);
      const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
      buf = buf.subarray(0, bytesRead);
    } finally {
      await handle.close();
    }
  } catch (e) {
    return result;
  }
  if (buf.length < 16) return result;

  try {
    let parsed = {};
    if (buf[0] === 0xff && buf[1] === 0xd8) parsed = readJpeg(buf);
    else if (buf[0] === 0x89 && buf[1] === 0x50) parsed = readPng(buf);
    else if (buf.toString('ascii', 0, 3) === 'GIF') parsed = readGif(buf);
    else if (buf.toString('ascii', 0, 2) === 'BM') parsed = readBmp(buf);
    else if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') parsed = readWebp(buf);
    else if (buf.toString('ascii', 0, 2) === 'II' || buf.toString('ascii', 0, 2) === 'MM') parsed = readTiff(buf);
    else if (buf.toString('ascii', 4, 8) === 'ftyp') parsed = readIsobmff(buf);
    if (parsed.width && parsed.height) Object.assign(result, {
      width: parsed.width,
      height: parsed.height,
      bitDepth: parsed.bitDepth || null
    });
  } catch (e) {
    /* 解析失败保持空值，由调用方兜底 */
  }
  return result;
}

module.exports = { readImageMeta, FORMAT_BY_EXT };
