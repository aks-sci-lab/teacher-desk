import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DESK_FILE_MIME,
    acceptExts,
    matchesAccept,
    setDeskFileDrag,
    clearDeskFileDrag,
    currentDeskDrag,
    hasFileDrag,
    readDraggedFiles,
    bindDropZone,
    litZoneCount,
} from '../web/js/filedrag.js';

function fakeZone() {
    const listeners = new Map();
    const classes = new Set();
    return {
        classList: {
            add: c => classes.add(c),
            remove: c => classes.delete(c),
            contains: c => classes.has(c),
        },
        addEventListener(type, fn) {
            if (!listeners.has(type)) listeners.set(type, []);
            listeners.get(type).push(fn);
        },
        emit(type, ev) {
            for (const fn of listeners.get(type) || []) fn(ev);
        },
    };
}

function fakeDragEvent({ types = [], files = [], data = {} } = {}) {
    let prevented = false;
    let stopped = false;
    return {
        get defaultPrevented() { return prevented; },
        get stopped() { return stopped; },
        preventDefault() { prevented = true; },
        stopPropagation() { stopped = true; },
        dataTransfer: {
            types,
            files,
            dropEffect: '',
            effectAllowed: '',
            setData(k, v) { data[k] = v; if (!types.includes(k)) types.push(k); },
            getData(k) { return data[k] || ''; },
        },
    };
}

test('matchesAccept · acceptExts 확장자 판정 (대소문자·이중 확장자·MIME 포함)', () => {
    assert.deepEqual(acceptExts('.json,.deskshare.json,application/json'), ['.json', '.deskshare.json']);
    assert.equal(matchesAccept('학교-공통설정.DESKSHARE.JSON', '.json,.deskshare.json,application/json'), true);
    assert.equal(matchesAccept('회의록.HWPX', '.hwp,.hwpx'), true);
    assert.equal(matchesAccept('사진.png', '.hwp,.hwpx'), false);
    assert.equal(matchesAccept('아무파일.txt', ''), true);
});

test('setDeskFileDrag · hasFileDrag · readDraggedFiles — OS 파일과 앱 파일 탐색기 모두 인식', () => {
    clearDeskFileDrag();
    const plainEv = fakeDragEvent({ types: ['text/plain'] });
    assert.equal(hasFileDrag(plainEv), false);

    const osEv = fakeDragEvent({ types: ['Files'], files: [{ name: '시간표.xlsx', size: 120 }] });
    assert.equal(hasFileDrag(osEv), true);
    assert.equal(hasFileDrag(osEv, { acceptOs: false, acceptDesk: true }), false);
    assert.equal(readDraggedFiles(osEv).osFiles[0].name, '시간표.xlsx');

    const deskEv = fakeDragEvent();
    setDeskFileDrag(deskEv, { path: '2026학년도/과학/계획서.hwpx', name: '계획서.hwpx', ext: '.hwpx' });
    assert.equal(currentDeskDrag().path, '2026학년도/과학/계획서.hwpx');
    assert.equal(hasFileDrag(deskEv, { acceptDesk: true, acceptOs: false }), true);
    assert.equal(hasFileDrag(deskEv, { acceptDesk: false, acceptOs: true }), false);
    const read = readDraggedFiles(deskEv);
    assert.equal(read.deskFile.path, '2026학년도/과학/계획서.hwpx');
    assert.equal(deskEv.dataTransfer.getData(DESK_FILE_MIME).includes('계획서.hwpx'), true);
    clearDeskFileDrag();
    assert.equal(currentDeskDrag(), null);
});

test('bindDropZone — OS 드롭·앱 탐색기 드롭·확장자 거절·자식 요소 dragenter 깊이 처리', () => {
    const zone = fakeZone();
    const gotOs = [];
    const gotDesk = [];
    const rejected = [];
    let enters = 0;
    let leaves = 0;

    bindDropZone(zone, {
        accept: '.hwp,.hwpx',
        multiple: false,
        acceptDesk: true,
        onEnter: () => { enters += 1; },
        onLeave: () => { leaves += 1; },
        onOsFiles: files => gotOs.push(files),
        onDeskFile: f => gotDesk.push(f),
        onReject: msg => rejected.push(msg),
    });

    // 자식 요소로 들어가도 activeClass 가 깜빡이지 않고, 빠져나갈 때만 해제
    const e1 = fakeDragEvent({ types: ['Files'] });
    zone.emit('dragenter', e1);
    zone.emit('dragenter', fakeDragEvent({ types: ['Files'] }));
    assert.equal(e1.defaultPrevented, true);
    assert.equal(zone.classList.contains('drop-active'), true);
    assert.equal(enters, 1);
    zone.emit('dragleave', fakeDragEvent({ types: ['Files'] }));
    assert.equal(zone.classList.contains('drop-active'), true);
    zone.emit('dragleave', fakeDragEvent({ types: ['Files'] }));
    assert.equal(zone.classList.contains('drop-active'), false);
    assert.equal(leaves, 1);

    // 1) OS 에서 허용 확장자 드롭 (single 모드라 첫 번째만)
    zone.emit('drop', fakeDragEvent({
        types: ['Files'],
        files: [{ name: '서식1.hwpx' }, { name: '서식2.hwp' }],
    }));
    assert.equal(gotOs.length, 1);
    assert.deepEqual(gotOs[0].map(f => f.name), ['서식1.hwpx']);

    // 2) 허용되지 않은 확장자 드롭 → onReject 호출
    zone.emit('drop', fakeDragEvent({
        types: ['Files'],
        files: [{ name: '사진.jpg' }],
    }));
    assert.equal(rejected.length, 1);
    assert.match(rejected[0], /\.hwp/);

    // 3) 앱 파일 탐색기에서 끌어다 놓기
    const deskDrop = fakeDragEvent();
    setDeskFileDrag(deskDrop, { path: '2026학년도/안내장.hwp', name: '안내장.hwp', ext: '.hwp' });
    zone.emit('drop', deskDrop);
    assert.equal(gotDesk.length, 1);
    assert.equal(gotDesk[0].path, '2026학년도/안내장.hwp');
    assert.equal(currentDeskDrag(), null);
});

test('0.6.136 여러 파일 한꺼번에 끌기: deskFiles 로 받고 onDeskFiles 에 모두, 확장자 안 맞는 것은 뺌', () => {
    clearDeskFileDrag();
    const files = [
        { path: '평가/계획.hwpx', name: '계획.hwpx', ext: '.hwpx' },
        { path: '평가/결과.xlsx', name: '결과.xlsx', ext: '.xlsx' },
    ];
    const ev = fakeDragEvent();
    setDeskFileDrag(ev, files[0], files);
    const read = readDraggedFiles(ev);
    assert.equal(read.deskFile.path, '평가/계획.hwpx');
    assert.deepEqual(read.deskFiles.map(f => f.path), ['평가/계획.hwpx', '평가/결과.xlsx']);
    assert.equal(ev.dataTransfer.getData('text/plain'), '계획.hwpx\n결과.xlsx');

    let got = null;
    const zone = fakeZone();
    bindDropZone(zone, { acceptDesk: true, acceptOs: false, multiple: true, onDeskFiles: list => { got = list; } });
    const drop = fakeDragEvent({ types: [DESK_FILE_MIME], data: { [DESK_FILE_MIME]: ev.dataTransfer.getData(DESK_FILE_MIME) } });
    zone.emit('drop', drop);
    assert.deepEqual(got.map(f => f.name), ['계획.hwpx', '결과.xlsx']);

    let only = null;
    const hwpZone = fakeZone();
    bindDropZone(hwpZone, { accept: '.hwp,.hwpx', acceptDesk: true, acceptOs: false, onDeskFiles: list => { only = list; } });
    hwpZone.emit('drop', fakeDragEvent({ types: [DESK_FILE_MIME], data: { [DESK_FILE_MIME]: ev.dataTransfer.getData(DESK_FILE_MIME) } }));
    assert.deepEqual(only.map(f => f.name), ['계획.hwpx']);

    // 예전 한 파일 받는 곳(onDeskFile)은 첫 파일만 (그대로 동작)
    let one = null;
    const oldZone = fakeZone();
    bindDropZone(oldZone, { acceptDesk: true, acceptOs: false, onDeskFile: f => { one = f; } });
    oldZone.emit('drop', fakeDragEvent({ types: [DESK_FILE_MIME], data: { [DESK_FILE_MIME]: ev.dataTransfer.getData(DESK_FILE_MIME) } }));
    assert.equal(one.path, '평가/계획.hwpx');
    clearDeskFileDrag();
});

test('screen-steady: 끌어 놓는 자리를 많이 만들어도 창 dragend 듣기는 하나, 끌기 끝나면 켜진 자리만 꺼짐', () => {
    const winListeners = [];
    const hadWindow = 'window' in globalThis;
    const oldWindow = globalThis.window;
    globalThis.window = { addEventListener: (type, fn) => winListeners.push([type, fn]) };
    try {
        const zones = [];
        for (let i = 0; i < 200; i += 1) {
            const z = fakeZone();
            bindDropZone(z, { acceptOs: true });
            zones.push(z);
        }
        assert.equal(winListeners.length, 0, '만들기만 해서는 창에 듣기를 달지 않음');
        const before = litZoneCount();
        zones[3].emit('dragenter', fakeDragEvent({ types: ['Files'] }));
        zones[7].emit('dragenter', fakeDragEvent({ types: ['Files'] }));
        assert.equal(winListeners.filter(([t]) => t === 'dragend').length, 1);
        assert.equal(litZoneCount(), before + 2);
        assert.equal(zones[3].classList.contains('drop-active'), true);
        for (const [type, fn] of winListeners) if (type === 'dragend') fn({});
        assert.equal(zones[3].classList.contains('drop-active'), false);
        assert.equal(zones[7].classList.contains('drop-active'), false);
        assert.equal(litZoneCount(), 0);
        // 다시 끌어도 듣기는 늘지 않음
        zones[1].emit('dragenter', fakeDragEvent({ types: ['Files'] }));
        zones[1].emit('dragleave', fakeDragEvent({ types: ['Files'] }));
        assert.equal(winListeners.length, 1);
        assert.equal(litZoneCount(), 0);
    } finally {
        if (hadWindow) globalThis.window = oldWindow; else delete globalThis.window;
    }
});
