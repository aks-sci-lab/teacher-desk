// 저장 때 엔진의 내용 손실 보고 (web/js/hwp/exportcheck.js, E1 2026-12-14). 가짜 자료만.
// 엔진 시험은 RHWP_DIR 이 있을 때만. 예: RHWP_DIR=/tmp/rp/package node --test tests/hwp_exportcheck.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { exportChecked, lossText, lossFields, lossCount } from '../web/js/hwp/exportcheck.js';

const LOSS = { schemaVersion: 1, outputFormat: 'hwpx', count: 3, losses: [
    { code: 'binaryContentEmptied', subject: 'binaryData', path: 'BinData/image1.png', reason: 'resourceReadFailedOrLimitExceeded', resourceId: 1 },
    { code: 'binaryContentEmptied', subject: 'binaryData', path: 'BinData/image2.png', reason: 'rawPassthroughUnavailable', resourceId: 2 },
    { code: 'controlOmitted', subject: 'control', path: 'section0/p3', reason: 'unsupportedByOutputFormat' },
] };

test('보고가 있는 엔진: 바이트와 손실을 함께 받고 결과를 풀어 줌 (엔진 없이)', () => {
    let freed = 0;
    const report = { takeBytes: () => new Uint8Array([80, 75, 3, 4]), contentLoss: () => JSON.stringify(LOSS), free: () => { freed++; } };
    const doc = { exportHwpxWithReport: () => report, exportHwpx: () => assert.fail('보고가 있으면 옛 함수를 안 씀') };
    const r = exportChecked(doc, 'hwpx');
    assert.deepEqual([...r.bytes], [80, 75, 3, 4]);
    assert.equal(lossCount(r.loss), 3);
    assert.equal(freed, 1);
});

test('보고가 없는 옛 엔진이면 그냥 내보냄 (엔진 없이)', () => {
    const r = exportChecked({ exportHwp: () => new Uint8Array([1, 2]) }, 'hwp');
    assert.deepEqual([...r.bytes], [1, 2]);
    assert.equal(r.loss, null);
    assert.equal(lossText(r.loss), '');
    assert.deepEqual(lossFields(r.loss), {});
});

test('알림 글은 종류별 개수, 기록은 종류 이름·개수만 (엔진 없이)', () => {
    assert.equal(lossText(LOSS), '그림·붙인 파일 2개, 개체(표·글상자 등) 1개');
    assert.deepEqual(lossFields(LOSS), { loss: 3, lost: 'binaryContentEmptied,controlOmitted' });
    assert.ok(!JSON.stringify(lossFields(LOSS)).includes('BinData'), '경로는 기록에 안 보냄');
    assert.equal(lossText({ count: 0, losses: [] }), '');
    assert.equal(lossText({ count: 2, losses: [] }), '2개');
});

const dir = process.env.RHWP_DIR;
test('진짜 엔진: 새 문서를 hwp·hwpx 로 내보내면 빠진 것 0 (엔진)', { skip: !dir && 'RHWP_DIR 이 없어요' }, async () => {
    const { default: init, HwpDocument } = await import(path.join(dir, 'rhwp.js'));
    globalThis.measureTextWidth = (f, t) => 10 * t.length;
    await init({ module_or_path: fs.readFileSync(path.join(dir, 'rhwp_bg.wasm')) });
    const d = HwpDocument.createEmpty();
    d.createBlankDocument();
    d.insertText(0, 0, 0, '김가온 이하늘');
    const x = exportChecked(d, 'hwpx'), h = exportChecked(d, 'hwp');
    assert.deepEqual([...x.bytes.slice(0, 4)], [80, 75, 3, 4]);
    assert.equal(h.bytes[0], 0xd0);
    assert.equal(lossCount(x.loss), 0);
    assert.equal(lossCount(h.loss), 0);
});
