const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'web', 'js', 'views', 'files-preview.js'), 'utf8')
    .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');

const ctx = vm.createContext({
    api: {}, el() {}, clear() {}, guarded: fn => fn, openPopup() {},
    document: { body: { append() {} } }, window: { innerWidth: 1400, innerHeight: 900 },
    setTimeout, clearTimeout,
});
vm.runInContext(source, ctx);

test('0.6.75 폴더 나무: 올해·작년 학년도 폴더만 맨 위에 두고 이전 연도는 오래된 폴더로 묶음', () => {
    const folders = [
        { path: '2026학년도', name: '2026학년도', n: 141, children: [] },
        { path: '2025학년도', name: '2025학년도', n: 338, children: [] },
        { path: '2024학년도', name: '2024학년도', n: 302, children: [] },
        { path: '2023학년도', name: '2023학년도', n: 208, children: [] },
        { path: '2022학년도', name: '2022학년도', n: 53, children: [] },
        { path: '2026 교육과정', name: '2026 교육과정', n: 10, children: [] },
        { path: '양식', name: '양식', n: 12, children: [] },
    ];
    const { top, archived } = ctx.groupFolders(folders, 2026);
    assert.deepEqual(
        Array.from(top, n => n.name),
        ['2026학년도', '2025학년도', '2026 교육과정', '양식', '오래된 폴더'],
    );
    assert.deepEqual(Array.from(archived, n => n.name), ['2024학년도', '2023학년도', '2022학년도']);
    const archiveNode = top[top.length - 1];
    assert.equal(archiveNode.virtual, true);
    assert.equal(archiveNode.n, 302 + 208 + 53);
    assert.equal(ctx.isArchivedFolder(folders, '2023학년도/평가'), true);
    assert.equal(ctx.isArchivedFolder(folders, '2025학년도/평가'), false);
    assert.equal(ctx.isArchivedFolder(folders, '양식'), false);

    // 올해·작년만 있으면 '오래된 폴더' 묶음을 만들지 않음
    const onlyTwo = folders.filter(f => ['2026학년도', '2025학년도', '양식'].includes(f.name));
    const small = ctx.groupFolders(onlyTwo, 2026);
    assert.equal(small.archived.length, 0);
    assert.deepEqual(Array.from(small.top, n => n.name), ['2026학년도', '2025학년도', '양식']);
});

test('F5 폴더 나무의 오래된 폴더 = 서버 오래된 문서 기준 (올해-2 이하·오래된 문서 폴더)', () => {
    const folders = [
        { path: '2026학년도', name: '2026학년도', n: 5, children: [] },
        { path: '2024학년도', name: '2024학년도', n: 7, children: [] },
        { path: '오래된 문서', name: '오래된 문서', n: 1482, children: [] },
        { path: '양식', name: '양식', n: 3, children: [] },
    ];
    // 예전 기준(폴더 중 최근 2개 연도)은 2024 를 맨 위에 두었지만, 검색·추천은 2024 를 오래된 문서로 봄
    const { top, archived } = ctx.groupFolders(folders, 2026);
    assert.deepEqual(Array.from(top, n => n.name), ['2026학년도', '양식', '오래된 폴더']);
    assert.deepEqual(Array.from(archived, n => n.name), ['2024학년도', '오래된 문서']);
    assert.equal(ctx.isArchivedFolder(folders, '오래된 문서/2023학년도'), true);
    // 해가 바뀌면 (2027학년도) 2025 도 오래된 폴더로
    assert.equal(ctx.isOldFolder('2025학년도', 2027), true);
    assert.equal(ctx.isOldFolder('2025학년도', 2026), false);
    assert.equal(ctx.isOldFolder('2026 수행평가', 2026), false);
    assert.equal(ctx.isOldFolder('20261학년도', 2026), false);
    // 3월에 학년도가 바뀜
    assert.equal(ctx.schoolYear(new Date(2027, 1, 28)), 2026);
    assert.equal(ctx.schoolYear(new Date(2027, 2, 1)), 2027);
});
