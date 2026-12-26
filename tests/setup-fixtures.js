'use strict';
/* 生成测试素材：大图 + 小图（用于验证"原尺寸但不超过窗口"）+ 子目录 + 损坏文件 */
const fs = require('fs');
const path = require('path');
const { makePng } = require('./gen-images');

const OUT = process.env.OUT || path.join(process.env.TEMP || '.', 'limg-test');
const WEB = 'C:\\Windows\\Web';

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'sub', 'nested'), { recursive: true });

function collect(dir, out = []) {
  let ents = [];
  try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) collect(p, out);
    else if (/\.(jpg|jpeg|png)$/i.test(e.name)) out.push(p);
  }
  return out;
}

const wallpapers = collect(WEB);
let i = 0;
for (const src of wallpapers.slice(0, 18)) {
  i++;
  fs.copyFileSync(src, path.join(OUT, `big_${String(i).padStart(2, '0')}${path.extname(src)}`));
}
for (const src of wallpapers.slice(18, 22)) {
  fs.copyFileSync(src, path.join(OUT, 'sub', path.basename(src)));
}
if (wallpapers.length) fs.copyFileSync(wallpapers[0], path.join(OUT, 'sub', 'nested', 'deep.jpg'));

// 小图（小于窗口，默认应按 100% 显示）
for (let k = 0; k < 3; k++) {
  fs.writeFileSync(path.join(OUT, `small_${k + 1}.png`), makePng(k + 3, 600, 400));
}
// 损坏文件
fs.writeFileSync(path.join(OUT, 'broken.jpg'), 'not really an image');

const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p); else files.push(p);
  }
})(OUT);
console.log(`fixtures ready: ${files.length} files in ${OUT} (小图 3 张 600x400，其余为大尺寸壁纸)`);
