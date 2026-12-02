// 0.6.60 '그림 줄여서 저장' (web/js/hwp/shrink.js): zip 을 직접 읽고 써서 큰 그림만 바꾸고 나머지는 그대로.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { readZip, shrinkHwpx, crc32 } from '../web/js/hwp/shrink.js';

const root = path.resolve(import.meta.dirname, '..');
// 파이썬 zipfile 로 hwpx 비슷한 zip 을 만들고(본문은 deflate, 그림 하나는 stored·하나는 deflate), 결과도 파이썬으로 확인
const make = `
import io, sys, zipfile
b = io.BytesIO()
with zipfile.ZipFile(b, 'w') as z:
    z.writestr(zipfile.ZipInfo('mimetype'), 'application/hwp+zip')
    z.writestr('Contents/section0.xml', '<s>본문 글 ' + 'x' * 5000 + '</s>', zipfile.ZIP_DEFLATED)
    z.writestr('BinData/image1.jpg', b'J' * 300000)
    z.writestr('BinData/image2.png', b'P' * 300000, zipfile.ZIP_DEFLATED)
    z.writestr('BinData/small.png', b'S' * 100)
sys.stdout.buffer.write(b.getvalue())`;
const check = `
import sys, zipfile, io, json
z = zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
assert z.testzip() is None
print(json.dumps({i.filename: [len(z.read(i)), z.read(i)[:1].decode()] for i in z.infolist()}))`;

test('큰 그림만 바꾸고 본문·작은 그림은 그대로, 파이썬 zipfile 로 열림', async () => {
    const src = new Uint8Array(execFileSync('python', ['-c', make], { cwd: root }));
    assert.equal(readZip(src).length, 5);
    const seen = [];
    const fake = async (raw, type) => { seen.push(type); return raw.length > 1000 ? new Uint8Array(1000).fill(115) : null; };
    const r = await shrinkHwpx(src, fake);
    assert.equal(r.count, 2);
    assert.deepEqual(seen.sort(), ['image/jpeg', 'image/png', 'image/png']);
    assert.ok(r.after < r.before);
    const out = JSON.parse(execFileSync('python', ['-c', check], { input: Buffer.from(r.bytes) }).toString());
    assert.deepEqual(Object.keys(out), ['mimetype', 'Contents/section0.xml', 'BinData/image1.jpg', 'BinData/image2.png', 'BinData/small.png']);
    assert.deepEqual(out['BinData/image1.jpg'], [1000, 's']);
    assert.deepEqual(out['BinData/small.png'], [100, 'S']);
    assert.equal(out['Contents/section0.xml'][0], Buffer.byteLength('<s>본문 글 ' + 'x'.repeat(5000) + '</s>'));
    // 줄일 것이 없으면 같은 바이트 그대로
    const again = await shrinkHwpx(src, async () => null);
    assert.equal(again.bytes, src);
    assert.equal(again.count, 0);
});

test('zip 이 아니면 그대로', async () => {
    const hwp = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]);
    assert.equal((await shrinkHwpx(hwp)).bytes, hwp);
    assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
});
