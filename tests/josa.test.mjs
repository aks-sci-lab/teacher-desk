import test from 'node:test';
import assert from 'node:assert/strict';
import { josa } from '../web/js/josa.js';

test('받침에 따라 을/를·이/가·으로/로 를 고른다 (12-15 어색 10)', () => {
    assert.equal(josa('물리학', '을'), '물리학을');
    assert.equal(josa('화학', '를'), '화학을');
    assert.equal(josa('지구과학', '을'), '지구과학을');
    assert.equal(josa('생명과학 보고서', '을'), '생명과학 보고서를');
    assert.equal(josa('2-3반', '이'), '2-3반이');
    assert.equal(josa('교과서', '이'), '교과서가');
    assert.equal(josa('서울', '으로'), '서울로');
    assert.equal(josa('학교', '으로'), '학교로');
    assert.equal(josa('교실', '로'), '교실로');
    assert.equal(josa('강당', '로'), '강당으로');
    assert.equal(josa("'통합과학1'", '을'), "'통합과학1'을");
    assert.equal(josa('통합과학2', '을'), '통합과학2를');
    assert.equal(josa('통합과학1', '으로'), '통합과학1로');
    assert.equal(josa('report.hwp', '을'), 'report.hwp을(를)');
    assert.equal(josa("'물리학'", '을'), "'물리학'을");
    assert.equal(josa("'비커'", '을'), "'비커'를");
});
