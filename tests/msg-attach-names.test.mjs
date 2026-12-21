// 쪽지 창 첨부 목록: 같은 이름이라 날짜 붙여 받은 사본이 한 칸 더 보이지 않게 (12-21, 가짜 자료)
import test from 'node:test';
import assert from 'node:assert/strict';
import { originalName, memoAttachList } from '../web/js/views/msgattnames.js';

const NAME = '(붙임1) 가짜 학교 자료 제출(하반기).hwpx';

test('날짜 뗀 이름', () => {
    assert.equal(originalName('안내_2026-11-29.hwp'), '안내.hwp');
    assert.equal(originalName('안내_2026-11-29_2.hwp'), '안내.hwp');
    assert.equal(originalName('(붙임1) 자료(하반기)_2026-12-21.hwpx'), '(붙임1) 자료(하반기).hwpx');
    assert.equal(originalName('안내.hwp'), '안내.hwp');
});

test('날짜 붙은 사본은 쪽지에 적힌 첨부 한 칸으로', () => {
    const old = { name: NAME, exists: true, where: 'a/' + NAME };
    const dated = { name: NAME.replace('.hwpx', '_2026-12-21.hwpx'), exists: true, where: 'a/x_2026-12-21.hwpx' };
    const got = memoAttachList({ attach_names: [NAME], attach_files: [old, dated] });
    assert.equal(got.length, 1);
    assert.equal(got[0].name, NAME);
    assert.equal(got[0].rec, dated);   // 가장 최근에 받은 것
});

test('사본만 있어도 한 칸, 쪽지에 없는 다른 받은 파일은 그대로', () => {
    const dated = { name: '안내_2026-12-21.hwp', exists: true };
    const other = { name: '회의록_2026-01-02.hwp', exists: true };
    const got = memoAttachList({ attach_names: ['안내.hwp'], attach_files: [dated, other] });
    assert.deepEqual(got.map(f => f.name), ['안내.hwp', '회의록_2026-01-02.hwp']);
    assert.equal(got[0].rec, dated);
});

test('지금 없는 기록보다 있는 것, 받은 기록이 없으면 빈 칸', () => {
    const gone = { name: '안내_2026-12-21.hwp', exists: false };
    const here = { name: '안내.hwp', exists: true };
    assert.equal(memoAttachList({ attach_names: ['안내.hwp'], attach_files: [here, gone] })[0].rec, here);
    assert.deepEqual(memoAttachList({ attach_names: ['안내.hwp', '안내.hwp'] }), [{ name: '안내.hwp', rec: null }]);
    assert.deepEqual(memoAttachList({}), []);
});
