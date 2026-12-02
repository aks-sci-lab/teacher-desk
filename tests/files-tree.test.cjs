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

test('0.6.75 폴더 나무: 최근 2년 폴더만 맨 위에 두고 이전 연도는 오래된 폴더로 묶음', () => {
    const folders = [
        { path: '2026학년도', name: '2026학년도', n: 141, children: [] },
        { path: '2025학년도', name: '2025학년도', n: 338, children: [] },
        { path: '2024학년도', name: '2024학년도', n: 302, children: [] },
        { path: '2023학년도', name: '2023학년도', n: 208, children: [] },
        { path: '2022학년도', name: '2022학년도', n: 53, children: [] },
        { path: '2026 교육과정', name: '2026 교육과정', n: 10, children: [] },
        { path: '양식', name: '양식', n: 12, children: [] },
    ];
    const { top, archived } = ctx.groupFolders(folders);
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

    // 연도가 2개 이하이면 '오래된 폴더' 묶음을 만들지 않음
    const onlyTwo = folders.filter(f => ['2026학년도', '2025학년도', '양식'].includes(f.name));
    const small = ctx.groupFolders(onlyTwo);
    assert.equal(small.archived.length, 0);
    assert.deepEqual(Array.from(small.top, n => n.name), ['2026학년도', '2025학년도', '양식']);
});
