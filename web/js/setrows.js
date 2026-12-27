// ⚙ 설정의 줄 목록 (2026-12-25 '설정 네 칸', 선생님 "네 칸 목록" 고름): 칸 4개·줄 23개, 줄마다 찾는 말과 작은 창 속 칸 이름.
// 화면 부품 없이 자료만 둠 → 설정 화면(views/settings.js)·찾기(Ctrl+K)·[설정 열기]가 같은 표를 보고, node 시험이 바로 읽음.
//
// ROWS[id] = { title 줄 이름, key 줄에 붙은 스위치의 설정 키, only 스위치만 있고 창은 없음, wide 넓은 창, words 찾는 말, fields [[칸 이름, 찾는 말]] }
// 칸 이름은 작은 창에 적힌 이름과 같아야 함(찾기에서 고르면 그 칸을 밝혀 줌 — tests/setrows.test.mjs 가 확인).

export const CARDS = [
    { title: '기본', rows: ['school', 'time', 'work', 'tidy', 'menus', 'backup'] },
    { title: 'AI', rows: ['aiuse', 'which', 'auto', 'chat', 'out'], note: '글 속 이름·학번·연락처는 가려서 AI 로 보냅니다. 평가 답안은 그대로 갑니다.' },
    { title: '연결', rows: ['cool', 'edu', 'ext', 'telegram', 'gcal', 'tablet'] },
    { title: '고급', rows: ['update', 'awake', 'multi', 'local', 'common', 'fix'] },
];

export const ROWS = {
    // ---- 기본
    school: { title: '학교와 우리 반', words: '일반 학교 정보 담임 출결 기본 설정', fields: [
        ['학교 이름', '조퇴증 인쇄'], ['선생님 이름', '담임 이름'], ['우리 반', '학년 반 학급 담임'],
        ['우리 반 명단', '학생 명단 번호 이름 학부모 연락처 붙여넣기'], ['학교 전체 명렬', '학생 명단 학번 엑셀 올리기 평가 설문 채점']] },
    time: { title: '시간표와 학사일정', words: '일정 시간표 엑셀', fields: [
        ['시간표', '엑셀 불러오기 수업'], ['교시 시각', '교시 시간 종 수업 시작 알림'],
        ['학사일정', '나이스 파일 가져오기 휴업일 공휴일 방학']] },
    work: { title: '업무 폴더', key: 'folder_use', words: '업무 파일 폴더 찾기 추천', fields: [['고른 폴더', '업무 폴더 고르기 바꾸기 경로 찾아보기']] },
    tidy: { title: '자료 정리', key: 'tidy_use', words: '파일 정리 자동 정리 분류 폴더 학년도', fields: [
        ['정리 기다리는 파일', '겹친 파일 중복 되돌리기 격리']] },
    menus: { title: '왼쪽 메뉴', words: '메뉴 편집 위쪽 막대', fields: [
        ['메뉴 차례', '순서 옮기기 끌기'], ['메뉴 숨기기', '켜기 끄기 보이기 사용할 메뉴']] },
    backup: { title: '내 자료와 백업', wide: true, words: '내 자료 용량 개수 어디 data 폴더 이사', fields: [
        ['내 자료 한눈에', '무엇 어디 위치 크기'], ['백업', '백업 파일 내려받기 만들기 내보내기 되살리기 복원 자동 백업 새 pc 옮기기'],
        ['교육과정 백업', '편제표 수강신청 되살리기'], ['지난 학년도 정리', '지우기 삭제 초기화 조퇴 결석계 출석부 상담'],
        ['키·토큰 지우기', '비밀값 공용 pc 반납'], ['교과서 사본', 'pdf 지우기 슬라이드']] },
    // ---- AI
    aiuse: { title: 'AI 쓰기', key: 'ai_enabled', only: true, words: '인공지능 켜기 끄기', fields: [] },
    which: { title: '쓰는 AI', words: '사용할 ai 업무자료 일반 질문 연결 로그인 설치 cli', fields: [
        ['Claude Code', 'claude cli 클로드'], ['Codex', 'openai cli chatgpt'], ['Antigravity', 'google gemini cli 안티그래비티 제미나이'],
        ['API 키로 쓰기', 'openai gpt claude gemini openrouter 호환 주소 요금 키 넣기'], ['모델', 'model 목록 직접 입력']] },
    auto: { title: '쪽지·공문 미리 요약', key: 'ai_auto_item', only: true, words: '자동 요약 ai 브리핑', fields: [] },
    chat: { title: '채팅 대화 보관', key: 'ai_chat_save', only: true, words: '대화 저장 ai 채팅창 기록 60일', fields: [] },
    out: { title: '밖으로 보내는 자료', words: '개인정보 외부 전송 동의 가림', fields: [
        ['일반 질문을 AI 로 보내기', '외부 전송 동의'], ['평가 답안을 AI 채점에 보내기', '외부 전송 동의 세특 채점'],
        ['텔레그램·캘린더에서 학생 이름 가리기', '이름 ○○ 구글 캘린더 올릴 때'],
        ['무엇을 가리나요', '이름 학번 전화번호 주민번호 이메일 명단']] },
    // ---- 연결
    cool: { title: '쿨메신저', wide: true, words: '수집 쪽지', fields: [
        ['쿨메신저 이름', '내 이름 로그인 연결 확인 쪽지 파일 직접 고르기 udb'], ['출근·퇴근에 맞춰 켜고 끄기', '쿨메신저 자동 켜기 끄기 켜는 때 끄는 때 시각']] },
    edu: { title: '에듀파인 공문', words: '수집 공문', fields: [['공문 받는 폴더', '에듀파인 공문 저장 폴더 pdf 한글']] },
    ext: { title: '크롬 확장', wide: true, words: '브라우저 연결 캡처 캡쳐 엣지 나이스 에듀파인 화면 보내기 단축키', fields: [
        ['확장 연결', '켜기 끄기'], ['설치 방법', '확장 프로그램 로드']] },
    telegram: { title: '텔레그램', wide: true, words: '폰 휴대폰 알림 봇', fields: [
        ['봇 토큰', 'botfather 연결 코드'], ['새 자료 알림에 담을 내용', '수집 알림 개수 제목 요약'],
        ['쪽지를 AI 로 요약해 받기', '쿨메신저'], ['쪽지 원문 받기', '쿨메신저 본문'], ['쪽지 사진 받기', '쿨메신저 그림'],
        ['그림 첨부 저절로 받기', '쿨메신저 읽음'], ['다가오는 일정·할 일 알림', '30분 전 아침'],
        ['텔레그램에서 쪽지 보내기', '쿨메신저 답장'], ['텔레그램에서 문서 작성', '/문서'], ['통화·문자 기록 받기', '상담 학부모 calls sms'],
        ['봇에게 보낼 수 있는 말', '명령 도움말']] },
    gcal: { title: '구글 캘린더', wide: true, words: '달력 일정 공유 동기화', fields: [
        ['가져오는 주소', '구글 일정을 달력에 보이기 가져오기 비공개 주소 ical'], ['올리는 주소', '내 일정을 구글에 올리기 보내기 웹 앱 url apps script 스크립트 비밀 키']] },
    tablet: { title: '학생 태블릿 평가', wide: true, words: '평가 클라우드 수행평가 firebase 답 받기 인증코드', fields: [
        ['선생님 계정', '이메일 비밀번호 로그인'], ['규칙 복사', 'firestore 게시'], ['올린 평가', '열기 닫기 답 받아 오기 지우기']] },
    // ---- 고급
    update: { title: '업데이트', words: '새 버전 최신', fields: [['지금 버전', '새 버전 확인 지금 업데이트'], ['켤 때 새 버전 확인', '자동 업데이트']] },
    awake: { title: '절전 막기', key: 'keep_awake', only: true, words: '대기 모드 잠자기 화면 꺼짐', fields: [] },
    multi: { title: '여러 PC 이어 쓰기', wide: true, words: '드라이브 구글 동기화 집 학교 백업', fields: [
        ['구글 로그인', 'json 클라이언트 id 준비 도우미'], ['복구 키', '암호화 암호문'], ['드라이브로 여러 PC 이어 쓰기 켜기', '동기화'],
        ['백업·되살리기', '날짜별 복원']] },
    local: { title: '이 PC 안의 AI', wide: true, words: 'lm studio 로컬 llm', fields: [
        ['보내기 전에 이 PC 의 AI 로 한 번 더 가리기', '로컬 거치기 개인정보'], ['모든 AI 를 이 PC 로만', 'lm studio 이 pc 만'],
        ['AI 모델', 'lm studio 모델 이름'], ['보내는 양', '짧게 보통'],
        ['LM Studio 연결', '주소 서버 1234 찾기'], ['LM Studio 설치 도우미', '사양 모델 추천 배치파일']] },
    common: { title: '학교 공통 설정', words: '다른 선생님 나눠 주기 파일', fields: [['내보내기', '만들기'], ['불러오기', '받은 파일 가져오기']] },
    fix: { title: '문제 해결', words: '고장 도움 점검', fields: [
        ['사용 기록 받기', '로그 내려받기 보내기'], ['설정 도우미', '처음 설정 다시'], ['앱 종료', '프로그램 끄기']] },
};

// 예전 설정 묶음 id 13개 → 새 줄. [설정 열기]·Ctrl+K·상태 줄·글 속 '설정 → AI' 가 예전 이름으로 불러도 그 창이 열림
export const OLD_IDS = {
    general: 'school', menus: 'menus', collect: 'cool', folder: 'work', schedule: 'time', attendance: 'school', telegram: 'telegram',
    ai: 'which', capture: 'ext', cloud: 'multi', evalcloud: 'tablet', mydata: 'backup', update: 'update',
};
// 예전 'ai' 는 AI 를 고르는 창으로 (AI 가 꺼져 있으면 그 창 맨 위에 [켜기])
export const rowOf = id => (ROWS[id] ? id : OLD_IDS[id] || '');

// 없어진 칸: 예전 이름으로 찾으면 어떻게 되었는지 알려 줌 [이름, 찾는 말, 알릴 글, 열 줄('' 이면 글만)]
// 저절로 정하는 칸(setauto.js)은 다르게 쓰던 선생님 창에만 같은 이름으로 남아 있어, 그때는 그 칸을 밝혀 줌
const KEPT = '다르게 정해 두셨으면 이 창에 그대로 있어요.';
export const GONE = [
    ['메뉴 이름 바꾸기', '메뉴 편집', '이제 바꾸지 않아요. 이미 바꾼 이름은 그대로 보여요.', 'menus'],
    ['올릴 일정 종류', '구글 캘린더 고르기', '직접 넣은 일정·마감·학사일정을 올려요. 이미 다르게 고르셨으면 그대로예요.', 'gcal'],
    ['하루 수집 시각', '주기 시간 쿨메신저 공문', `새 쪽지·공문은 오는 대로 읽어요. ${KEPT}`, 'cool'],
    ['새 쪽지·공문 바로 읽기', '실시간 감시 쿨메신저', `늘 바로 읽어요. ${KEPT}`, 'cool'],
    ['학교 쉬는 날은 켜고 끄지 않기', '쿨메신저 주말 휴일 방학', `쉬는 날은 저절로 건너뛰어요. ${KEPT}`, 'cool'],
    ['받은 파일 폴더', '쿨메신저 첨부', `첨부 폴더는 저절로 찾아요. ${KEPT}`, 'cool'],
    ["탐색기에 '_최근 정리된 파일' 두기", '바로 가기 윈도우 자료 정리', `자료 정리를 켜면 늘 만들어요. ${KEPT}`, 'tidy'],
    ['금요일마다 정리 알림', '텔레그램 매주 방과 후 자료 정리', `기다리는 파일이 있을 때만 보내요. ${KEPT}`, 'tidy'],
    ['미리 요약하는 때', '수업 시간에만 자동 요약 교시', `밖의 AI 는 받는 대로, 이 PC 의 AI 는 수업 시간에 해요. ${KEPT}`, 'which'],
    ['이 PC 이름', '컴퓨터 이름 드라이브', `컴퓨터 이름을 그대로 써요. ${KEPT}`, 'multi'],
    ['학생 공유 페이지 주소', '조퇴증 외출증 qr', `정해진 주소를 써요. ${KEPT}`, 'school'],
    ['전용 창으로 열기', '크롬 엣지 주소창 새 탭', `늘 전용 창으로 열어요. ${KEPT}`, 'fix'],
    ['화면을 웹에서 받기', '웹 화면 주소', `저절로 정해요. ${KEPT}`, 'fix'],
    ['사용 기록 남기기', '로그 점검', `늘 이 PC 에만 남겨요. ${KEPT}`, 'fix'],
    ['나이스 인증키', '학사일정 neis', '학사일정 [가져오기]의 나이스에서 넣어요.', 'time'],
    ['연결 키', '크롬 확장 키 복사 새로 만들기', '앱 폴더의 확장이 저절로 읽어요.', 'ext'],
    ['글자 크기', '글씨 폰트 글꼴 크게 작게 확대 화면', 'Ctrl 과 + 를 같이 누르면 커지고, Ctrl 과 - 는 작아져요.', ''],
];

const SAME = [['글씨', '글자'], ['폰트', '글자'], ['크게', '크기']];   // 없어진 칸을 흔히 부르는 말(점검 161)
const cardOf = id => CARDS.find(c => c.rows.includes(id)).title;
const low = s => String(s || '').toLowerCase();
export const splitWords = q => low(q).split(/\s+/).filter(Boolean);

// 찾기: 줄 이름이 맞는 것 → 줄의 찾는 말 → 창 속 칸 → 없어진 칸 차례. [{ row, title, where, mark, gone }]
// 띄어 쓴 낱말이 모두 들어 있어야 맞음. 창 속 칸은 그 칸 이름·찾는 말에 적어도 한 낱말이 있어야 함('텔레그램'을 치면 칸 11개가 아니라 줄 하나)
export function findRows(q) {
    const words = splitWords(q);
    if (!words.length) return [];
    const all = hay => words.every(w => hay.includes(w));
    const title = [], word = [], field = [];
    for (const id of CARDS.flatMap(c => c.rows)) {
        const r = ROWS[id];
        const own = low(`${r.title} ${cardOf(id)} 설정`);
        const hit = { row: id, title: r.title, where: cardOf(id), mark: '' };
        if (all(own) || all(low(r.title).replace(/\s/g, ''))) title.push(hit);
        else if (all(`${own} ${low(r.words)}`)) word.push(hit);
        for (const [name, more] of r.fields) {
            const f = low(`${name} ${more}`);
            if (name !== r.title && all(`${f} ${own} ${low(r.words)}`) && words.some(w => f.includes(w) && !own.includes(w))) {
                field.push({ row: id, title: name, where: `${cardOf(id)} › ${r.title}`, mark: name, near: all(f) ? 1 : 0 });
            }
        }
    }
    const named = field.filter(h => words.every(w => low(h.title).includes(w)));   // 칸 이름 그대로 친 것을 먼저
    const rest = field.filter(h => !named.includes(h)).sort((a, b) => b.near - a.near);   // 그 칸의 찾는 말에 다 있는 것 먼저 ('담임 이름' → 선생님 이름)
    const gone = GONE.filter(([name, more]) => all(low(`${name} ${more}`)) && words.some(w => low(name).includes(w) || SAME.some(([a, b]) => a === w && low(name).includes(b))))
        .map(([name, , text, row]) => ({ row, title: name, where: text, mark: name, gone: true }));
    const goneNamed = gone.filter(h => words.every(w => low(h.title).includes(w)));   // 없어진 칸도 이름 그대로 치면 먼저
    return [...title, ...named, ...goneNamed, ...word, ...rest, ...gone.filter(h => !goneNamed.includes(h))];
}
