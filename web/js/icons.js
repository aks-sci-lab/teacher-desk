// 선 아이콘 (이모지 대신 한 가지 모양·색으로). 24×24, 선 굵기 1.8
const PATHS = {
    today: 'M4 5h16v14H4z M4 10h16 M9 10v9',
    inbox: 'M4 13l2.5-7h11L20 13v6H4z M4 13h5l1 2h4l1-2h5',
    calendar: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5',
    week: 'M4 5h16v15H4z M4 9h16 M8 12v5 M12 12v5 M16 12v5',
    timetable: 'M4 4h16v16H4z M4 9h16 M4 14h16 M9 4v16 M14.5 4v16',
    passes: 'M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z M14 7v12',
    attendance: 'M4 5h16v14H4z M8 9h3 M8 13l2 2 5-5',
    lessons: 'M3 4h18v12H3z M8 20l2-4 M16 20l-2-4 M7 9h6 M7 12h4 M16 12h2',   // [수업] 메뉴(12-09 계획 L2): 칠판과 다리
    classroom: 'M3 10l9-6 9 6 M5 9v11h14V9 M10 20v-5h4v5 M8 12h1 M15 12h1',
    search: 'M10.5 4a6.5 6.5 0 1 0 0 13a6.5 6.5 0 1 0 0-13z M15.5 15.5L20 20',
    ai: 'M4 4h16v13H9l-5 4z M8 8h8 M8 12h5',
    documents: 'M6 3h8l4 4v6 M14 3v4h4 M6 3v18h6 M9 11h6 M9 15h3 M14 20l1-3 4.5-4.5 2 2L17 19z',
    files: 'M3 6h6l2 2h10v11H3z M13 12h5l2 2-2 2h-5z M15.5 14h.01',
    curriculum: 'M4 5.5A2.5 2.5 0 0 1 6.5 3H12v17H6.5A2.5 2.5 0 0 0 4 21z M20 5.5A2.5 2.5 0 0 0 17.5 3H12v17h5.5a2.5 2.5 0 0 1 2.5 1z',
    edufine: 'M6 3h12v18l-2-1.5-2 1.5-2-1.5-2 1.5-2-1.5L6 21z M9 8h6 M9 12h6 M9 16h3',   // [에듀파인] 메뉴(12-11 EF0): 영수증
    exam: 'M6 3h9l4 4v14H6z M14 3v5h5 M9 12l2 2 4-4 M9 17h6',
    settings: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M12 3v2.5 M12 18.5V21 M3 12h2.5 M18.5 12H21 M5.6 5.6l1.8 1.8 M16.6 16.6l1.8 1.8 M5.6 18.4l1.8-1.8 M16.6 7.4l1.8-1.8',
    plus: 'M12 5v14 M5 12h14',
    messenger: 'M4 5h16v11H9l-5 4z',
    'chev-left': 'M14 6l-6 6 6 6 M19 6l-6 6 6 6',
    'chev-right': 'M10 6l6 6-6 6 M5 6l6 6-6 6',
    refresh: 'M20 11a8 8 0 0 0-14.5-4.5L4 8 M4 4v4h4 M4 13a8 8 0 0 0 14.5 4.5L20 16 M20 20v-4h-4',
    doc: 'M6 3h8l4 4v14H6z M14 3v4h4 M9 12h6 M9 16h6',
    open: 'M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6',
    check: 'M5 12.5l4.5 4.5L19 7',
    edit: 'M4 20h4L19 9l-4-4L4 16z M13.5 6.5l4 4',
    trash: 'M5 7h14 M10 7V4h4v3 M7 7l1 13h8l1-13',
    archive: 'M4 5h16v4H4z M5 9v10h14V9 M10 13h4',
    spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z',
    clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M12 8v4l3 2',
    printer: 'M7 9V4h10v5 M5 9h14v7h-3 M8 16H5V9 M8 13h8v7H8z',
    copy: 'M9 9h11v11H9z M5 15H4V4h11v1',
    x: 'M6 6l12 12 M18 6L6 18',
    // 0.6.0: 이모지 대신 쓰는 아이콘
    'neis-fill': 'M5 3h10l4 4v6 M5 3v18h7 M8 9h7 M8 13h4 M14 21l1-3.5 5.5-5.5 2.5 2.5L17.5 20z',
    pin: 'M9 4h6 M10 4v6l-3 4h10l-3-4V4 M12 14v7',
    shuffle: 'M4 7h3c5 0 5 10 10 10h3 M4 17h3c1.6 0 2.7-1 3.6-2.4 M13.4 9.4C14.3 8 15.4 7 17 7h3 M17 4l3 3-3 3 M17 14l3 3-3 3',
    undo: 'M9 7L5 11l4 4 M5 11h9a5 5 0 0 1 0 10h-3',
    phone: 'M8 3h8v18H8z M11 18h2',
    compass: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M15.5 8.5l-2 5-5 2 2-5z',
    users: 'M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7z M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6 M16 4.5a3.5 3.5 0 0 1 0 6.5 M17.5 14.3c2 .8 3.5 3 3.5 5.7',
    lock: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3',
    unlock: 'M6 11h12v9H6z M8.5 11V8a3.5 3.5 0 0 1 6.8-1.2',
    school: 'M3 10l9-6 9 6 M5 9v11h14V9 M10 20v-5h4v5',
    send: 'M21 3L10 14 M21 3l-6.5 18-4.5-7-7-4.5z',
    globe: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M3 12h18 M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9 M12 3C9.5 5.6 8.2 8.6 8.2 12s1.3 6.4 3.8 9',
    cloud: 'M7 18h10.5a4 4 0 0 0 .6-8A6 6 0 0 0 6.6 9.3 4.4 4.4 0 0 0 7 18z',
    wrench: 'M14.5 4a5 5 0 0 0-4.7 6.7L4 16.5 7.5 20l5.8-5.8A5 5 0 0 0 20 9.5l-3 3-3.5-3.5 3-3a5 5 0 0 0-2-1z',
};

export function icon(name, cls = '') {
    const d = PATHS[name];
    if (!d) return null;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `ic${cls ? ' ' + cls : ''}`);
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
}
