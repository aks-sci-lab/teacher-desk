// 선 아이콘 (이모지 대신 한 가지 모양·색으로). 24×24, 선 굵기 1.8 — 앱 메뉴·한글·엑셀 편집기 막대가 모두 이 한 벌을 씀(D1 2026-12-14)
// 값이 'M…' 이면 선 하나(path d), '<…' 이면 SVG 조각(rect·circle·여러 path).
const PATHS = {
    today: 'M4 5h16v14H4z M4 10h16 M9 10v9',
    inbox: 'M4 13l2.5-7h11L20 13v6H4z M4 13h5l1 2h4l1-2h5',
    calendar: 'M4 6h16v14H4z M4 10h16 M8 3v5 M16 3v5',
    week: 'M4 5h16v15H4z M4 9h16 M8 12v5 M12 12v5 M16 12v5',
    timetable: 'M4 4h16v16H4z M4 9h16 M4 14h16 M9 4v16 M14.5 4v16',
    passes: 'M4 7h16v4a2 2 0 0 0 0 4v4H4v-4a2 2 0 0 0 0-4z M14 7v12',
    attendance: 'M4 5h16v14H4z M8 9h3 M8 13l2 2 5-5',
    book: 'M12 7c-2-1.5-5-2-9-2v13c4 0 7 .5 9 2c2-1.5 5-2 9-2V5c-4 0-7 .5-9 2z M12 7v13',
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
    mail: 'M4 6h16v12H4z M4 7l8 6 8-6',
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
    play: 'M7 4.5l12 7.5-12 7.5z',
    slides: 'M3 4h18v12H3z M8 20l2-4 M16 20l-2-4 M10 7.5v5l4-2.5z',   // 차시 슬라이드(PR 1)
    clock: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16z M12 8v4l3 2',
    printer: 'M7 9V4h10v5 M5 9h14v7h-3 M8 16H5V9 M8 13h8v7H8z',
    copy: 'M9 9h11v11H9z M5 15H4V4h11v1',
    x: 'M6 6l12 12 M18 6L6 18',
    // 디자인 개편 P3(2026-12-18): 단추·메뉴의 이모지 대신 (🧹 ☰ ▦ 💻 📎 🔗 📋)
    tidy: 'M19.5 3.5l-6 6 M10.6 8.6l4.8 4.8 M10.6 8.6l-5.4 5.4c-.6.6-.6 1.5 0 2.1l3.9 3.9c.6.6 1.5.6 2.1 0l5.4-5.4 M7.2 16.8l2.4-2.4 M9.6 19.2l2.4-2.4',
    list: 'M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    pc: 'M3 4.5h18v11.5H3z M8.5 20h7 M12 16v4',
    clip: 'M20 11.5l-8 8a5 5 0 0 1-7.1-7.1l8.6-8.6a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4l7.9-7.9',
    link: 'M10 14a4.2 4.2 0 0 0 6 0l3.2-3.2a4.2 4.2 0 0 0-6-6L12 6 M14 10a4.2 4.2 0 0 0-6 0l-3.2 3.2a4.2 4.2 0 0 0 6 6L12 18',
    paste: 'M9 3h6v3.5H9z M7 4.8H5V21h14V4.8h-2 M8.5 11.5h7 M8.5 15.5h5',
    // 0.6.0: 이모지 대신 쓰는 아이콘
    'neis-fill': 'M3 4h18v16H3z M3 9h18 M8 9v11 M11 13h7 M11 16h4',   // 나이스 입력 칸(표 모양) — 문서 작성(종이+연필)과 구별 (12-15 어색 11)
    pin: 'M9 4h6 M10 4v6l-3 4h10l-3-4V4 M12 14v7',
    shuffle: 'M4 7h3c5 0 5 10 10 10h3 M4 17h3c1.6 0 2.7-1 3.6-2.4 M13.4 9.4C14.3 8 15.4 7 17 7h3 M17 4l3 3-3 3 M17 14l3 3-3 3',
    undo: '<path d="M8.4 7.2 H15.6 a4.8 4.8 0 0 1 0 9.6 H9.6"/><path d="M10.8 3.6 7.2 7.2 l3.6 3.6"/>',   // D1: 한글·엑셀 편집기 막대와 같은 모양 (redo 와 짝)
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
    // D1(2026-12-14): 한글 편집기 막대 그림(20칸 → 24칸으로 늘림)
    history: '<path d="M4.8 12 a7.2 7.2 0 1 0 2.4 -5.4"/><path d="M3.6 3.6 v4.8 h4.8"/><path d="M12 8.4 v4.2 l3 1.8"/>',
    save: '<path d="M4.8 3.6 h12 l3.6 3.6 v13.2 H4.8 z"/><path d="M8.4 3.6 v4.8 h7.2 V3.6 M8.4 20.4 v-6 h8.4 v6"/>',
    print: '<path d="M7.2 8.4 V3.6 h9.6 v4.8 M7.2 16.8 H3.6 V8.4 h16.8 v8.4 h-3.6"/><path d="M7.2 13.8 h9.6 v6.6 H7.2 z"/>',   // 인쇄 (프린터)
    saveAs: '<path d="M3.6 7.2 V4.8 h6 l2.4 2.4 h8.4 v12 H3.6 z"/><path d="M12 9.8 v6.4 M9.4 13.6 l2.6 2.6 2.6 -2.6"/>',   // 다른 폴더에 저장 (folder 와 같은 폴더 + 받기 화살표)
    download: '<path d="M12 3.6 v12 M7.2 10.8 l4.8 4.8 4.8 -4.8 M4.8 20.4 h14.4"/>',
    redo: '<path d="M15.6 7.2 H8.4 a4.8 4.8 0 0 0 0 9.6 h6"/><path d="M13.2 3.6 l3.6 3.6 -3.6 3.6"/>',
    folder: '<path d="M3.6 7.2 V4.8 h6 l2.4 2.4 h8.4 v12 H3.6 z"/>',
    justify: '<path d="M3.6 6 h16.8 M3.6 10.8 h16.8 M3.6 15.6 h16.8 M3.6 20.4 h16.8"/>',
    left: '<path d="M3.6 6 h16.8 M3.6 10.8 h10.8 M3.6 15.6 h16.8 M3.6 20.4 h10.8"/>',
    center: '<path d="M3.6 6 h16.8 M6.6 10.8 h10.8 M3.6 15.6 h16.8 M6.6 20.4 h10.8"/>',
    right: '<path d="M3.6 6 h16.8 M9.6 10.8 h10.8 M3.6 15.6 h16.8 M9.6 20.4 h10.8"/>',
    table: '<rect x="3.6" y="4.8" width="16.8" height="14.4"/><path d="M3.6 9.6 h16.8 M3.6 14.4 h16.8 M9.6 4.8 v14.4 M15 4.8 v14.4"/>',
    rowAdd: '<rect x="3.6" y="3.6" width="16.8" height="9.6"/><path d="M3.6 8.4 h16.8 M12 15.6 v6 M9 18.6 h6"/>',
    rowDel: '<rect x="3.6" y="3.6" width="16.8" height="9.6"/><path d="M3.6 8.4 h16.8 M9 18.6 h6"/>',
    colAdd: '<rect x="3.6" y="3.6" width="9.6" height="16.8"/><path d="M8.4 3.6 v16.8 M15.6 12 h6 M18.6 9 v6"/>',
    colDel: '<rect x="3.6" y="3.6" width="9.6" height="16.8"/><path d="M8.4 3.6 v16.8 M15.6 12 h6"/>',
    split: '<rect x="3.6" y="4.8" width="16.8" height="14.4"/><path d="M12 4.8 v14.4 M7.8 12 H3.6 M16.2 12 H20.4"/>',
    eqw: '<rect x="3.6" y="6" width="16.8" height="12"/><path d="M9.6 6 v12 M15 6 v12"/>',
    eqh: '<rect x="3.6" y="3.6" width="16.8" height="16.8"/><path d="M3.6 9.6 h16.8 M3.6 15 h16.8"/>',
    fill: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="1.2"/><path d="M3.6 13.2 l9.6 -9.6 h7.2 v7.2 l-9.6 9.6" fill="currentColor" fill-opacity=".25"/>',
    vtop: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="1.2"/><path d="M7.2 7.8 h9.6 M7.2 11.4 h9.6"/>',
    vmid: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="1.2"/><path d="M7.2 10.2 h9.6 M7.2 13.8 h9.6"/>',
    vbot: '<rect x="3.6" y="3.6" width="16.8" height="16.8" rx="1.2"/><path d="M7.2 12.6 h9.6 M7.2 16.2 h9.6"/>',
    tprops: '<rect x="3.6" y="4.8" width="16.8" height="14.4" stroke-width="2.6"/><path d="M3.6 12 h16.8 M12 4.8 v14.4" stroke-dasharray="2 2"/>',   // K4b 표/셀 속성 (굵은 바깥 선)
    merge: '<rect x="3.6" y="6" width="16.8" height="12"/><path d="M7.2 12 h9.6 M9.6 9.6 l-2.4 2.4 2.4 2.4 M14.4 9.6 l2.4 2.4 -2.4 2.4"/>',
    indent: '<path d="M9.6 4.8 h10.8 M3.6 9.6 h16.8 M3.6 14.4 h16.8 M3.6 19.2 h16.8"/><path d="M3.6 3 l3 1.8 L3.6 6.6"/>',
    outdent: '<path d="M3.6 4.8 h16.8 M9.6 9.6 h10.8 M9.6 14.4 h10.8 M9.6 19.2 h10.8"/><path d="M6.6 12.6 3.6 14.4 l3 1.8"/>',
    marginMore: '<path d="M10.8 6 h9.6 M10.8 10.8 h9.6 M10.8 15.6 h9.6 M10.8 20.4 h9.6"/><path d="M3.6 9.6 l3.6 3.6 -3.6 3.6"/>',
    marginLess: '<path d="M10.8 6 h9.6 M10.8 10.8 h9.6 M10.8 15.6 h9.6 M10.8 20.4 h9.6"/><path d="M7.2 9.6 l-3.6 3.6 3.6 3.6"/>',
    replace: '<circle cx="9.6" cy="9.6" r="5.4"/><path d="M13.8 13.8 l3 3"/><path d="M14.4 4.8 h6 M17.4 1.8 V7.8"/>',
    codes: '<path d="M19 5v7a3 3 0 0 1-3 3H5"/><path d="M9 10.5L4.5 15L9 19.5"/>',   // 조판 부호 (줄 바꿈 ↵)
    brush: '<path d="M4.8 4.8 h12 v4.8 H4.8 z"/><path d="M16.8 7.2 h2.4 v4.8 h-8.4 v3.6"/><path d="M9.6 15.6 h2.4 v6 H9.6 z"/>',
    mark: '<path d="M6 15.6 l8.4 -9.6 3.6 3.6 -9.6 8.4 z"/><path d="M6 15.6 l-1.8 4.2 L8.4 18"/><path d="M3.6 21.6 h16.8" stroke-width="3" stroke="#f5c400"/>',
    numList: '<path d="M9.6 6 h10.8 M9.6 12 h10.8 M9.6 18 h10.8"/><path d="M3.6 4.8 h1.8 v3.6 M3.36 8.4 h2.88 M3.24 14.64 c0.36 -0.96 2.64 -0.96 2.64 0.36 0 1.08 -2.76 1.68 -2.76 3 h2.88"/>',
    bulList: '<path d="M9.6 6 h10.8 M9.6 12 h10.8 M9.6 18 h10.8"/><circle cx="4.56" cy="6" r="1.56" fill="currentColor"/><circle cx="4.56" cy="12" r="1.56" fill="currentColor"/><circle cx="4.56" cy="18" r="1.56" fill="currentColor"/>',
    pic: '<rect x="3.6" y="4.8" width="16.8" height="14.4" rx="1.2"/><circle cx="9" cy="10.2" r="1.8"/><path d="M3.6 16.8 l5.4 -4.8 4.2 3.6 3 -2.4 4.2 3.6"/>',
    pageBreak: '<path d="M6 2.4 v6 h12 V2.4 M6 21.6 v-6 h12 v6"/><path d="M2.4 12 h3.6 M8.4 12 h2.4 M13.2 12 h2.4 M18 12 h3.6" />',
    // 12-15 한글 편집기 메모(말풍선)·메모 목록
    memo: 'M4 4.5h16v11.5H10.5L6 20v-4H4z M8 8.5h8 M8 12h5',
    comment: 'M4 4.5h16v11.5H12L7.5 20v-4H4z M12 7.2v6 M9 10.2h6',
    memoList: 'M3 4h11v8H8.5L5.5 14.5V12H3z M17 9h4 M17 13h4 M8 17.5h13 M8 21h13',
    // K2 문자표 (※ 같은 기호 칸)
    equation: 'M3 13h2.2l2.6 6.5L11.5 4.5H21 M13.5 9.5l5.5 7 M19 9.5l-5.5 7',
    symbol: '<rect x="3.5" y="3.5" width="17" height="17" rx="2"/><path d="M12 7v10 M7.7 9.5l8.6 5 M16.3 9.5l-8.6 5"/>',
    // D1: 엑셀 편집기 막대 (그림 문자 대신)
    cut: '<circle cx="6.5" cy="17.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/><path d="M8.3 15.7 18 4 M15.7 15.7 6 4"/>',
    erase: '<path d="M4 16l8.5-8.5 6 6-5.5 5.5H8z M9.5 11l6 6 M14 20.5h6"/>',
    selectAll: '<path d="M4 8V4h4 M16 4h4v4 M20 16v4h-4 M8 20H4v-4"/><rect x="8" y="8" width="8" height="8"/>',
    sortAsc: '<path d="M7 4v16 M3.5 7.5 7 4l3.5 3.5 M13 6h4 M13 12h6 M13 18h8"/>',
    sortDesc: '<path d="M7 4v16 M3.5 16.5 7 20l3.5-3.5 M13 6h8 M13 12h6 M13 18h4"/>',
    sort: '<path d="M8 4v16 M4.5 7.5 8 4l3.5 3.5 M16 20V4 M12.5 16.5 16 20l3.5-3.5"/>',
    filter: '<path d="M4 5h16l-6 7.5V19l-4 2v-8.5z"/>',
    sum: '<path d="M17 5H7l6 7-6 7h10"/>',
    average: '<path d="M7 4.5h10 M8 9l8 11 M16 9 8 20"/>',
    max: '<path d="M4 20h16 M7 20v-5 M12 20V9 M17 20v-7 M9.5 6 12 3.5 14.5 6"/>',
    min: '<path d="M4 20h16 M7 20v-9 M12 20v-3 M17 20v-6 M9.5 10.5 12 13l2.5-2.5"/>',
    freeze: '<rect x="3.5" y="3.5" width="17" height="17" rx="1.2"/><path d="M3.5 9h17 M9 3.5v17" stroke-width="2.8"/>',
    rowHeight: '<path d="M4 7h16 M4 17h16 M12 3v18 M9.5 5.5 12 3l2.5 2.5 M9.5 18.5 12 21l2.5-2.5"/>',
    colWidth: '<path d="M7 4v16 M17 4v16 M3 12h18 M5.5 9.5 3 12l2.5 2.5 M18.5 9.5 21 12l-2.5 2.5"/>',
    hideRow: '<path d="M4 6h16 M4 18h16 M4 12h3 M10.5 12h3 M17 12h3"/>',
    hideCol: '<path d="M6 4v16 M18 4v16 M12 4v3 M12 10.5v3 M12 17v3"/>',
    unhide: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    // D2(2026-12-14) 엑셀 서식 줄: 테두리(칸 네 개 선)·줄 바꿈(꺾인 화살표)
    border: '<rect x="3.6" y="3.6" width="16.8" height="16.8"/><path d="M12 3.6v16.8 M3.6 12h16.8" stroke-dasharray="2 2"/>',
    wrapText: 'M4 6h16 M4 12h12.5a3.5 3.5 0 0 1 0 7H12 M14.5 16.5L12 19l2.5 2.5 M4 18h4',
    // K3 한글 편집기 [쪽]: 편집 용지(여백 점선)·가로 용지·쪽 번호·머리말
    paper: '<path d="M5.5 2.5h13v19h-13z"/><path d="M8.5 6h7v12h-7z" stroke-dasharray="1.6 1.6"/>',
    landscape: '<path d="M2.5 6h19v12h-19z"/><path d="M6 9.5h12 M6 13h8"/>',
    pageNum: '<path d="M5.5 2.5h13v19h-13z"/><path d="M8.5 6h7 M8.5 9h7 M10.5 17.5h3"/>',
    header: '<path d="M5.5 2.5h13v19h-13z"/><path d="M8.5 5.5h7" stroke-width="2.6"/><path d="M8.5 10h7 M8.5 13h7 M8.5 16h4"/>',
};

export function icon(name, cls = '') {
    const d = PATHS[name];
    if (!d) return null;
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('class', `ic${cls ? ' ' + cls : ''}`);
    if (d[0] === '<') { svg.innerHTML = d; return svg; }   // 고정 그림 조각만 (밖에서 온 글 아님)
    const path = document.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
}
