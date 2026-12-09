// 웹 게시 H2: 화면이 PC 도우미와 이어지는 규칙 (web/js/desk-link.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { isWebMeta, validPort, takeLink, pairUrl, builtVersion, compareVersion, isHandOffKey, IS_WEB, IS_HOME, BASE, BUILD,
    LOAD_FAIL_TITLE, loadFailLines, loadScreen } from '../web/js/desk-link.js';

test('도우미가 준 화면이면 토큰이 박혀 있고, 웹 주소에서 받은 그대로면 자리표', () => {
    assert.equal(isWebMeta('__DESK_TOKEN__'), true);
    assert.equal(isWebMeta(''), true);
    assert.equal(isWebMeta('Abc_def-123456789012345678901234'), false);
});

test('브라우저 밖(시험)에서는 PC 화면처럼 같은 주소', () => {
    assert.equal(IS_WEB, false);
    assert.equal(BASE, '');
    assert.equal(IS_HOME, true);   // PC 화면은 예전처럼 교육과정·채점을 바로 엶
});

test('포트는 1024~65534 정수만 (채점 앱이 포트+1)', () => {
    assert.equal(validPort('8770'), 8770);
    for (const bad of ['80', '65535', 'abc', '8770.5', '', null, '-1']) assert.equal(validPort(bad), null, String(bad));
});

test("주소 '#' 뒤에서 토큰·포트만 꺼내고 나머지는 남김", () => {
    const tok = 'A'.repeat(32);
    assert.deepEqual(takeLink(`#desk-token=${tok}&desk-port=8770`), { token: tok, port: 8770, home: false, rest: '' });
    assert.deepEqual(takeLink(`#desk-token=${tok}&desk-port=8770&desk-home=1`), { token: tok, port: 8770, home: true, rest: '' });
    assert.deepEqual(takeLink(`#desk-token=${tok}&desk-port=8770&view=exam`), { token: tok, port: 8770, home: false, rest: '#view=exam' });
    assert.deepEqual(takeLink('#view=exam'), { token: '', port: null, home: false, rest: '#view=exam' });
    assert.deepEqual(takeLink(''), { token: '', port: null, home: false, rest: '' });
    // 이상한 토큰·포트는 버림
    assert.deepEqual(takeLink('#desk-token=<script>&desk-port=99999'), { token: '', port: null, home: false, rest: '' });
    assert.equal(takeLink('#desk-token=short').token, '');
});

test('토큰 다시 받기 주소: 도우미의 /open, 돌아올 경로는 안전한 것만', () => {
    const base = 'http://127.0.0.1:8770';
    assert.equal(pairUrl(base, '/'), 'http://127.0.0.1:8770/open?next=%2F');
    assert.equal(pairUrl(base, '/v/0.6.190/'), 'http://127.0.0.1:8770/open?next=%2Fv%2F0.6.190%2F');
    for (const bad of ['//evil.example/', 'https://evil.example', '/a b', '', null]) {
        assert.equal(pairUrl(base, bad), 'http://127.0.0.1:8770/open?next=%2F', String(bad));
    }
});

test('웹 게시 H3: 판별 화면 주소(/v/판/)에서 판 번호 읽기', () => {
    assert.equal(builtVersion('/v/0.6.190/'), '0.6.190');
    assert.equal(builtVersion('/v/0.6.190/index.html'), '0.6.190');
    assert.equal(builtVersion('/v/0.6.190'), '0.6.190');
    for (const bad of ['/', '/index.html', '/v/', '/v/x/', '/vv/0.6.1/', '/a/v/0.6.1/', '']) assert.equal(builtVersion(bad), null, bad);
    assert.equal(BUILD, null);   // PC 화면(시험)은 판 주소가 아님
});

test('판 번호는 숫자로 비교 (0.6.190 > 0.6.99)', () => {
    assert.equal(compareVersion('0.6.190', '0.6.99'), 1);
    assert.equal(compareVersion('0.6.99', '0.6.190'), -1);
    assert.equal(compareVersion('0.6.190', '0.6.190'), 0);
    assert.equal(compareVersion('0.7.0', '0.6.999'), 1);
    assert.equal(compareVersion('0.6', '0.6.0'), 0);
});

test('웹 화면으로 넘겨줄 저장값은 데스크 화면 것만 (교육과정 앱·연결 정보는 뺌)', () => {
    for (const k of ['desk.cal.mode', 'desk.hwp.session.v1', 'td-mpop-pos', 'hwpAutoSave', 'td.brief.notesOpen']) assert.equal(isHandOffKey(k), true, k);
    for (const k of ['desk.link.token', 'desk.link.port', 'curriculum-teacher-session-v1', 'course-certificate-studio-v1',
        'curriculum-cloud-links:a@b', 'sb-abc-auth-token', 'td-eval:auth:v1', 'tt-board', '', null, 'desk.' + 'x'.repeat(300)]) assert.equal(isHandOffKey(k), false, String(k));
});

test('빠른 배포 U0: 화면 본체를 못 불러오면 빈 화면 대신 안내를 부름', async () => {
    const quiet = console.error;
    console.error = () => {};
    try {
        let failed = null;
        assert.equal(await loadScreen(async () => { throw new TypeError('Failed to fetch dynamically imported module'); }, (e) => { failed = e; }), false);
        assert.equal(failed?.name, 'TypeError');
        let called = false;
        assert.equal(await loadScreen(async () => {}, () => { called = true; }), true);
        assert.equal(called, false);                       // 잘 불러오면 안내 없음
    } finally {
        console.error = quiet;
    }
    assert.equal(LOAD_FAIL_TITLE, '화면을 불러오지 못했어요');
    assert.match(loadFailLines(true).join(' '), /\[PC 화면으로 열기\]/);   // 웹 화면: PC 화면으로 쓸 길
    assert.doesNotMatch(loadFailLines(false).join(' '), /PC 화면으로 열기/);  // PC 화면: 이미 PC 화면
});
