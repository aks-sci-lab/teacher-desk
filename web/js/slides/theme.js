// 차시 슬라이드의 모양(크기·색·간격) 한 곳. 목록 작은 그림·보기·발표·교실용 파일·메모 인쇄가 모두 이 글을 그대로 씀.
// web/css 가 아니라 여기 두는 까닭: 저장한 파일에도 똑같이 넣어야 하고, 앱 화면 모양(tokens.css)과 섞이면 안 됨(화면에서는 따로 막힌 칸 안에 그림).
// 값은 '수업 슬라이드 작성 규칙(모든 과목용)' 1장·6장. 화면은 늘 1920×1080 으로 그리고 통째로 줄여 보임.
export const FONT = 'Noto Sans KR';

export const SHEET_CSS = `
.sheet {
    --paper: #EEF1F5; --card: #F7F6F1; --ink: #14213D; --soft: #4A5568; --blue: #2B6CB0; --line: #C9D2DE; --warm: #B5651D;
    --bub: #FFF7EA; --bub-line: #E6CBA3; --bub-ink: #6B4A1F; --dash: #D9A867; --hl: #E1EBF7;
    --title: 60px; --key: 40px; --eq: 40px; --body: 34px; --small: 28px;
    --gap: 24px; --gap-max: 60px;
    position: relative; box-sizing: border-box; width: 1920px; height: 1080px; overflow: hidden; background: var(--paper); color: var(--ink);
    font: 400 var(--body)/1.45 '${FONT}', 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; letter-spacing: normal; text-align: left;
    word-break: keep-all; overflow-wrap: anywhere; white-space: normal;
}
.sheet *, .sheet *::before { box-sizing: border-box; }
.sheet p, .sheet ul, .sheet h2 { margin: 0; padding: 0; font: inherit; }
.sheet .w7 { font-weight: 700; }
.in { position: absolute; left: 128px; top: 128px; width: 1664px; height: 824px; display: flex; flex-direction: column; }
.hd { flex: none; margin-bottom: 28px; }
.hd .eye { font-size: var(--small); line-height: 1.4; color: var(--blue); margin-bottom: 6px; }
.hd .tt { font-size: var(--title); line-height: 1.18; }
.cols { flex: 1; min-height: 0; display: flex; gap: 64px; }
.col { flex: 1 1 0; min-width: 0; display: flex; flex-direction: column; }
.figl > .col:first-child, .figr > .col:last-child { flex-grow: 45; }
.figl > .col:last-child, .figr > .col:first-child { flex-grow: 55; }
/* 항목 사이: 남으면 60px 까지 벌어지고, 모자라면 14px 까지 좁아짐(줄 많은 단). .near 는 이름표와 바로 아래 식, .edge 는 옆에 테두리 있는 식 */
.sp { flex: 1 1 var(--gap); min-height: 14px; max-height: var(--gap-max); }
.sp.edge { min-height: 26px; }
.derive .sp { flex-basis: 28px; }
.sp.near { flex: 1 0 8px; min-height: 0; max-height: 16px; }
.sp.near.edge { flex-basis: 18px; max-height: 24px; }
.it { flex: none; min-width: 0; }
.it.off { visibility: hidden; }
.it.free { position: absolute; z-index: 1; }
.m svg, .ln svg { display: inline-block; overflow: visible; }
.m { white-space: nowrap; font-size: 1.06em; line-height: 0; }
/* 글 속 분수는 위아래 글자가 작아지므로 조금 키움 */
.m.fr { font-size: 1.2em; }
.nb { white-space: nowrap; }
.raw { font-family: Consolas, monospace; color: #B3261E; font-size: .8em; }
.text, .list { white-space: pre-line; }
.label { font-size: var(--small); line-height: 1.4; color: var(--blue); }
.list ul { list-style: none; }
.list li { position: relative; padding-left: 36px; }
.list li + li { margin-top: 12px; }
.list li::before { content: ''; position: absolute; left: 8px; top: .62em; width: 10px; height: 10px; border-radius: 50%; background: var(--blue); }
.card { background: var(--card); border: 2px solid var(--line); border-radius: 18px; padding: 24px 32px; }
.card .ch { font-size: var(--small); line-height: 1.4; color: var(--blue); }
.card .ch + p { margin-top: 6px; }
.card p { white-space: pre-line; }
.goal .it, .check .it, .summary .it, .ask .it { font-size: var(--key); }
.goal .label, .check .label, .summary .label, .ask .label { font-size: var(--small); }
.ln { display: inline-flex; align-items: center; font-size: var(--eq); line-height: 1; white-space: nowrap; }
.ln .l { display: inline-block; text-align: right; }
.ln .no { margin-left: 48px; font-size: var(--small); line-height: 1.4; color: var(--soft); }
.ln .bx { display: inline-flex; align-items: baseline; border-radius: 12px; }
.ln .bx > * { flex: none; }
.hl .bx { background: var(--hl); outline: 10px solid var(--hl); }
.pt .bx { border: 3px dashed var(--dash); padding: 8px 14px; margin: -11px -17px; }
.again { opacity: .5; }
.key svg g { stroke-width: 26; }
.bub { display: block; width: fit-content; max-width: 100%; margin-top: 22px; padding: 6px 18px; border: 2px solid var(--bub-line); border-radius: 14px;
    background: var(--bub); color: var(--bub-ink); font-size: var(--small); line-height: 1.4; }
.bub.free { position: absolute; z-index: 1; max-width: none; margin: 0; }
.tag { display: inline-block; vertical-align: middle; margin-right: 12px; padding: 0 12px; border-radius: 10px; background: var(--bub); color: var(--bub-ink);
    font-size: 24px; line-height: 34px; }
.eq > .tag { margin-bottom: 8px; }
.fig { flex: 30 1 260px; max-height: 620px; min-height: 180px; display: flex; flex-direction: column; gap: 10px; }
.fig .pic { flex: 1 1 0; min-height: 0; display: flex; align-items: center; justify-content: center; }
.fig .pic > img, .fig .pic > svg { width: 100%; height: 100%; object-fit: contain; display: block; }
.fig.free { max-height: none; min-height: 0; height: auto; }
.fig.free .pic { flex: none; }
.fig.free .pic > img, .fig.free .pic > svg { height: auto; }
.fig .say { flex: none; font-size: var(--small); line-height: 1.4; color: var(--soft); text-align: center; }
.fig .cut { padding: 16px; border-radius: 18px; background: #FFF; }
.fig .org { flex: none; font-size: 24px; line-height: 1.4; color: var(--soft); text-align: center; }
.fig .hole { flex-direction: column; gap: 8px; padding: 20px 32px; border: 3px dashed var(--line); border-radius: 18px; color: var(--soft); text-align: center; }
.fig .hole .say { color: var(--ink); }
.table table { width: 100%; border-collapse: collapse; }
.table th, .table td { padding: 10px 20px; border-bottom: 2px solid var(--line); text-align: left; vertical-align: middle; line-height: 1.35; }
.table th { color: var(--blue); font-weight: 700; border-bottom-color: var(--blue); }
.cover .in, .ask .in { justify-content: center; }
.cover .cols, .ask .cols { flex: 0 1 auto; }
.cover .tt { font-size: 84px; }
.ask .card { padding: 36px 44px; }
.sheet sup { font-size: .65em; line-height: 0; vertical-align: super; }
/* 교과서 밖 추천: 머리줄 색이 다르고 맨 아래에 출처 한 줄 */
.beyond .eye, .beyond .card .ch { color: var(--warm); }
.beyond .list li::before { background: var(--warm); }
.src { position: absolute; left: 128px; right: 128px; bottom: 56px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 24px; line-height: 1.4; color: var(--soft); }
.src.low { bottom: 18px; }
/* 디자인을 입힌 장(dress.js). 색과 글자 단계는 앱이 주고 AI 는 이 이름만 씀(desk/slideclean.py CLASSES·COLOR) */
.dz { position: absolute; inset: 0; background: var(--bg); color: var(--ink); --blue: var(--main); --card: var(--panel); }
.t-lesson { --bg: #EEF1F5; --panel: #FBFCFE; --ink: #14213D; --soft: #4A5568; --line: #D3DAE4; --main: #2B6CB0; --main2: #DCE8F6; --main3: #A9C6E6; --point: #B5651D; --point2: #F6E3CC; }
.t-paper { --bg: #FFFFFF; --panel: #FFFFFF; --ink: #1D2733; --soft: #55606C; --line: #CFD8D6; --main: #1F6F5C; --main2: #E4F1EC; --main3: #A8D0C2; --point: #C2571A; --point2: #FBE7DA; }
.t-warm { --bg: #FBF6EE; --panel: #FFFDF9; --ink: #2B2118; --soft: #655848; --line: #E2D6C4; --main: #9A3F2B; --main2: #F6E4DC; --main3: #E2B5A4; --point: #1F6E73; --point2: #D9ECEB; }
/* 기본 모양의 장도 같은 색 분위기로 */
.sheet.tone { --paper: var(--bg); --card: var(--panel); --blue: var(--main); --hl: var(--main2); --bub: var(--point2); --bub-line: var(--point); --bub-ink: var(--ink); --dash: var(--point); --warm: var(--point); }
.dz .abs { position: absolute; } .dz .col { display: flex; flex: 0 1 auto; flex-direction: column; } .dz .row { display: flex; }
.dz .title { font-size: 64px; line-height: 1.2; font-weight: 700; } .dz .huge { font-size: 104px; line-height: 1.18; font-weight: 700; } .dz .big { font-size: 84px; line-height: 1.1; font-weight: 700; }
.dz .head, .dz .key { font-size: 44px; line-height: 1.3; } .dz .body { font-size: 34px; line-height: 1.45; } .dz .small { font-size: 30px; line-height: 1.4; }
.dz .eq { font-size: 48px; } .dz .eqbig { font-size: 60px; }
.dz .soft { color: var(--soft); } .dz .main { color: var(--main); } .dz .point { color: var(--point); } .dz .white { color: #FFF; }
.dz .panel { background: var(--panel); border: 2px solid var(--line); border-radius: 24px; } .dz .panel2 { background: var(--main2); border-radius: 24px; } .dz .tint { background: var(--main2); }
.dz x-i, .dz x-m, .dz x-bar { display: block; } .dz x-i { flex: 0 1 auto; min-width: auto; white-space: pre-line; }
.dz x-bar svg { display: block; overflow: visible; } .dz svg.abs { overflow: visible; } .dz .off { visibility: hidden; }
.dz x-i > .it, .dz x-i > .it .ln { font-size: inherit; color: inherit; line-height: inherit; } .dz .hl .bx { background: none; outline: 0; }
/* 앱이 붙이는 것은 AI 가 고칠 수 없으므로 재기(gauge.js)에 걸리지 않는 크기와 진하기로 */
.dz .tag { font-size: 28px; line-height: 38px; } .dz .again { opacity: 1; }
.dz .key svg g { stroke-width: 0; } .dz x-i > .it.key svg g { stroke-width: 26; }
.dz x-i > .fig { height: 100%; max-height: none; min-height: 0; } .dz .fig .say, .dz .fig .org { font-size: 28px; }
`;

// 넘겨 보는 화면(발표·교실용 파일): 한 장만 보이고 화면에 맞춰 통째로 커짐
export const PLAY_CSS = `
.stage { position: fixed; inset: 0; overflow: hidden; background: #EEF1F5; cursor: default; user-select: none; -webkit-user-select: none; }
.stage .sheet { position: absolute; left: 0; top: 0; transform-origin: 0 0; display: none; }
.stage .sheet.on { display: block; }
.stage .pic { position: relative; }
.stage .zoom { position: absolute; right: 8px; bottom: 8px; min-width: 104px; height: 72px; padding: 0 20px; border: 0; border-radius: 16px;
    background: rgba(20, 33, 61, .62); color: #FFF; font: inherit; font-size: 28px; cursor: pointer; }
.stage .large { position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center; padding: 1.5vmin; box-sizing: border-box; background: #FFF; cursor: zoom-out; }
.stage .large > img, .stage .large > svg { width: 100%; height: 100%; object-fit: contain; }
.nav { position: absolute; right: 12px; bottom: 10px; display: flex; align-items: center; gap: 2px; padding: 2px 6px; border-radius: 999px;
    background: rgba(255, 255, 255, .7); color: #14213D; font: 400 18px/1 'Malgun Gothic', 'Apple SD Gothic Neo', sans-serif; opacity: .45; }
.nav:hover, .nav:focus-within { opacity: 1; }
.nav button { min-width: 40px; height: 40px; padding: 0 10px; border: 0; border-radius: 999px; background: none; color: inherit; font: inherit; cursor: pointer; white-space: nowrap; }
.nav button:hover { background: rgba(20, 33, 61, .08); }
.nav .no { min-width: 64px; text-align: center; }
`;
