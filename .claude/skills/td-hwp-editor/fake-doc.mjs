// 한글 편집기 시험용 가짜 문서 만들기 (실제 학교 자료 없음).
// 4쪽 안팎 hwpx: 1쪽 표(2×2) 칸에 그림 하나, 1쪽 본문에 떠 있는 그림 하나, 2쪽에 표 하나.
// 쓰는 법 (저장소 맨 위 폴더에서):
//   RHWP_DIR=/tmp/rp/package node .claude/skills/td-hwp-editor/fake-doc.mjs <저장할 파일.hwpx>
// 화면 확인(Playwright)이나 node 로 재 보기에 씀. 만든 파일은 scratchpad 에 두고 저장소에 넣지 않음.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';

const repo = process.cwd();
const out = process.argv[2];
const dir = process.env.RHWP_DIR;
if (!out || !dir) {
    console.error('쓰는 법: RHWP_DIR=<엔진 폴더> node .claude/skills/td-hwp-editor/fake-doc.mjs <저장할 파일.hwpx>');
    process.exit(1);
}
const { pageSlots, PIC, TABLE, HU_PER_CM } = await import(path.join(repo, 'web/js/hwp/core.js'));
const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
globalThis.measureTextWidth = (f, t) => 10 * t.length;   // 예전 판 엔진용 (시험과 같게)
await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });

// 본문: '회의록' + 60줄 (가짜 글)
const lines = Array.from({ length: 60 }, (_, i) => `${i + 1}번째 줄 ` + '가나다라마바사 '.repeat(6)).join('\n');
const py = `import sys; from desk import docwrite; sys.stdout.buffer.write(docwrite.hwpx_bytes(${JSON.stringify('회의록\n' + lines)}, title='회의록'))`;
const doc = new HwpDocument(new Uint8Array(execFileSync('python', ['-c', py], { cwd: repo })));

// 눈에 띄는 40×30 빨간 PNG (라이브러리 없이)
function png(w, h) {
    const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
    const crc = b => { let c = 0xFFFFFFFF; for (const x of b) c = crcTable[(c ^ x) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
    const chunk = (t, d) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(d.length);
        const td = Buffer.concat([Buffer.from(t), d]);
        const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
        return Buffer.concat([len, td, c]);
    };
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array(w).fill([220, 40, 40]).flat())]);
    return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
        chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]));
}
const img = png(40, 30);

TABLE.newTable(doc, pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.includes('회의록')), 2, 2);
TABLE.newTable(doc, pageSlots(doc, 1).find(s => s.kind === 'para' && s.text.startsWith('30번째')), 2, 2);
const para = pageSlots(doc, 0).find(s => s.kind === 'para' && s.text.startsWith('8번째'));
PIC.insertAt(doc, { sec: para.sec, para: para.para, off: 3, cell: null }, img, 'png', 40, 30, 4 * HU_PER_CM, '본문');
PIC.setInline(doc, PIC.listOnPage(doc, 0).find(p => !p.inCell), false);   // 떠 있는 그림으로
const cell = pageSlots(doc, 0).find(s => s.kind === 'cell');
PIC.insertAt(doc, { sec: cell.sec, para: cell.para, off: 0, cell: { pp: cell.para, path: cell.path } }, img, 'png', 40, 30, 2 * HU_PER_CM, '칸', cell.cellBox.w);

fs.writeFileSync(out, doc.exportHwpx());
console.log('쪽 수', doc.pageCount());
for (let p = 0; p < doc.pageCount(); p++) {
    const pics = PIC.listOnPage(doc, p).map(x => `${x.inCell ? '칸' : '본문'} (${x.x}, ${x.y}) ${x.w}×${x.h}`);
    if (pics.length) console.log(`${p + 1}쪽 그림:`, pics.join(' / '));
}
