// 수강신청 학생 화면의 이수 점검(교육과정 C2-2) — web/curriculum/course-checks.js 의 학생 쪽 계산을 옮긴 것.
// courseCheckApplicationState·courseCheckIssueText·courseCheckSemesterText·courseCheckJosa 와 같은 답을 내야 한다
// (시험 tests/course-student.test.mjs 가 두 쪽을 같은 자료로 돌려 비교). 고치면 두 곳을 같이.
// 차이: 교과(군)은 교육과정 창이 미리 붙인 course.family 를 쓰고, 없으면 교과 칸 글자로만 고른다(공식 과목표는 학생 페이지에 없음).

export const FAMILIES = ['국어', '수학', '영어', '한국사', '사회', '과학', '체육', '예술', '기술·가정/정보/제2외국어/한문/교양'];
const TOTALS = { subjects: 174, creative: 18, total: 192 };

function key(name) {
    return String(name ?? '').replace(/[ⅠⅡⅢⅣⅤ]/g, (ch) => String('ⅠⅡⅢⅣⅤ'.indexOf(ch) + 1))
        .replace(/[*＊★☆■↔]/g, '').replace(/[（(]\s*[12]\s*학기\s*[)）]/g, '').replace(/[·ㆍ•‧]/g, '').replace(/\s+/g, '').toLowerCase();
}

export function family(course, label) {
    if (course && course.family) return course.family;
    const text = String(course?.area ?? '').replace(/\s+/g, '');
    if (/^한국사[12]?$/.test(key(label)) || /한국사/.test(text)) return '한국사';
    const i = /외국어|한문|기술|가정|정보|교양/.test(text) ? 8 : /국어/.test(text) ? 0 : /수학/.test(text) ? 1 : /영어/.test(text) ? 2
        : /사회|역사|도덕|윤리|지리/.test(text) ? 4 : /과학/.test(text) ? 5 : /체육/.test(text) ? 6
            : /예술|음악|미술|연극/.test(text) ? 7 : -1;
    return i >= 0 ? FAMILIES[i] : '기타';
}

export function josa(word, pair) {
    const [withFinal, withoutFinal] = pair.split('/');
    const last = String(word ?? '').trim().slice(-1);
    const reading = { 'Ⅰ': '일', 'Ⅱ': '이', 'Ⅲ': '삼', 'Ⅳ': '사', 'Ⅴ': '오', 1: '일', 2: '이', 3: '삼', 4: '사', 5: '오', 6: '육', 7: '칠', 8: '팔', 9: '구', 0: '영' }[last] || last;
    const code = reading.charCodeAt(0) - 0xac00;
    if (code < 0 || code > 11171) return `${word}${withFinal}`;
    const final = code % 28;
    if (withFinal === '으로') return `${word}${final === 0 || final === 8 ? '로' : '으로'}`;
    return `${word}${final ? withFinal : withoutFinal}`;
}

// application: {courses:[과목 정보], groups:[그룹(+checks)], student:{grade: 지금 학년}}
export function applicationState(application, selected = []) {
    const courses = Array.isArray(application?.courses) ? application.courses : [];
    const groups = Array.isArray(application?.groups) ? application.groups : [];
    const checks = groups.find((group) => group?.checks?.v === 1)?.checks || null;
    if (!checks && !courses.some((course) => Array.isArray(course?.requires) && course.requires.length)) return null;
    const grade = String(checks?.grade || (Number(application?.student?.grade) + 1) || '');
    const chosenSet = new Set(selected);
    const chosen = courses.filter((course) => chosenSet.has(course.subject));
    const semesterOf = (course) => (['1', '2'].includes(String(course?.semester)) ? String(course.semester) : '');
    const label = (course) => course.groupSubject || String(course.subject).replace(/\s*\([12]학기\)\s*$/, '');
    const issues = [];
    for (const course of chosen) {
        const semester = semesterOf(course);
        for (const rule of Array.isArray(course.requires) ? course.requires : []) {
            const optionCourses = courses.filter((item) => (rule.options || []).includes(item.subject));
            const picked = optionCourses.filter((item) => chosenSet.has(item.subject));
            const earlierOption = optionCourses.find((item) => semester && semesterOf(item) && semesterOf(item) < semester);
            if (rule.designatedSemester && semester && String(rule.designatedSemester) < semester) continue;
            if (picked.some((item) => semester && semesterOf(item) && semesterOf(item) < semester)) continue;
            let status = 'violation';
            let reason = 'missing';
            if (!semester) { status = 'unknown'; reason = 'semester'; } else if (picked.some((item) => semesterOf(item) === semester)) reason = 'same';
            else if (picked.some((item) => semesterOf(item) > semester)) reason = `later:${grade}-${semesterOf(picked.find((item) => semesterOf(item) > semester))}`;
            else if (rule.designatedSemester) reason = `designated-later:${grade}-${rule.designatedSemester}`;
            else if (rule.prior) { status = 'unknown'; reason = 'prior'; } else if (picked.some((item) => !semesterOf(item))) { status = 'unknown'; reason = 'semester'; }
            issues.push({ course: label(course), courseSubject: course.subject, requires: rule.name, semester, status, reason,
                offeredEarlier: earlierOption ? `${grade}-${semesterOf(earlierOption)}` : '' });
        }
    }
    const credit = (course) => Number(course?.credit) || 0;
    const groupRows = groups.map((group) => {
        const members = courses.filter((course) => (group.courses || []).includes(course.subject));
        const count = members.filter((course) => chosenSet.has(course.subject)).length;
        const credits = members.map(credit);
        const typical = credits.sort((a, b) => credits.filter((v) => v === b).length - credits.filter((v) => v === a).length)[0] || 0;
        const semester = ['1', '2'].includes(String(group.semester)) ? String(group.semester) : '';
        return { id: group.id, name: group.name, semester, pick: Number(group.count) || 0, chosen: count, credit: typical, diff: (count - (Number(group.count) || 0)) * typical };
    });
    const semesters = checks ? ['1', '2'].map((semester) => {
        const plan = checks.semesters?.[semester] || { label: `${grade}-${semester}`, designated: 0, target: 0 };
        const earned = (Number(plan.designated) || 0) + chosen.filter((course) => semesterOf(course) === semester).reduce((sum, course) => sum + credit(course), 0);
        const rows = groupRows.filter((row) => row.semester === semester);
        return { semester, label: plan.label, designated: Number(plan.designated) || 0, target: Number(plan.target) || 0, earned,
            diff: earned - (Number(plan.target) || 0), groups: rows.map((row) => ({ ...row, label: row.name })) };
    }).filter((row) => row.target > 0 || row.earned > 0) : [];
    const unplaced = chosen.filter((course) => !semesterOf(course)).reduce((sum, course) => sum + credit(course), 0);
    const families = (checks?.families || []).map((fam) => {
        const earned = (Number(fam.base) || 0) + chosen.filter((course) => family(course, label(course)) === fam.family).reduce((sum, course) => sum + credit(course), 0);
        const need = Number(fam.required) || 0;
        const status = earned >= need ? 'ok' : earned + (Number(fam.possible) || 0) >= need ? 'pending' : 'short';
        return { family: fam.family, required: need, earned, possible: Number(fam.possible) || 0, ok: status !== 'short', status };
    });
    const thisGrade = semesters.reduce((sum, row) => sum + row.earned, 0) + unplaced;
    const cumulative = checks ? { earned: (Number(checks.cumulative?.before) || 0) + thisGrade + (Number(checks.cumulative?.after) || 0),
        target: Number(checks.cumulative?.target) || TOTALS.subjects, creative: Number(checks.cumulative?.creative) || TOTALS.creative,
        total: Number(checks.cumulative?.total) || TOTALS.total } : null;
    return { grade, checks, issues, violations: issues.filter((i) => i.status === 'violation'),
        unknowns: issues.filter((i) => i.status === 'unknown'), semesters, groups: groupRows, unplaced, families, cumulative };
}

export function issueText(issue, { student = false } = {}) {
    const course = issue.course;
    const need = issue.requires;
    const head = `${josa(course, '은/는')} ${josa(need, '을/를')} 먼저 이수해야 합니다`;
    if (issue.status === 'unknown') {
        if (issue.reason === 'transfer') return `${head} — 전입생이라 이 학교 기록이 없는 학기가 있어 확인 불가(이전 학교 이수 기록을 확인하세요)`;
        if (issue.reason === 'prior' && issue.priorSource === 'neis') return `${head} — 올린 나이스 자료에 그 학기가 없어 확인 불가(그 학기 수강학생 편성 파일도 올리세요)`;
        return issue.reason === 'semester'
            ? `${head} — 학기를 알 수 없어 확인 불가`
            : `${head} — 이전 학년 이수 결과가 없어 확인 불가${student ? '(이전 학년에 이수하지 않았다면 담당 선생님과 상의하세요)' : ''}`;
    }
    const why = issue.reason === 'same' ? `같은 학기(${issue.semester}학기)에 함께 고른 ${josa(need, '은/는')} 선이수로 인정되지 않습니다`
        : issue.reason.startsWith('later:') ? `${josa(need, '을/를')} 더 뒤 학기(${issue.reason.slice(6)})에 골랐습니다`
            : issue.reason.startsWith('designated-later:') ? `${josa(need, '은/는')} 편제표에서 ${issue.reason.slice(17)} 지정 과목입니다`
                : issue.priorSource === 'neis' ? `나이스 이수 기록에 ${josa(need, '이/가')} 없습니다` : `${josa(need, '을/를')} 이수한 근거가 없습니다`;
    const advice = issue.offeredEarlier ? `${issue.offeredEarlier}에 ${josa(need, '을/를')} 고르거나 담당 선생님과 상의하세요` : '담당 선생님과 상의하세요';
    return `${head} — ${why}. ${advice}.`;
}

export function semesterText(row, { short = false } = {}) {
    const groups = row.groups.filter((g) => g.diff !== 0)
        .map((g) => `${g.label.replace(/^[\d·-]+\s*/, '')} 중 ${g.chosen}개 선택, ${Math.abs(g.diff)}학점 ${g.diff < 0 ? '부족' : '초과'}`);
    const detail = groups.length ? ` (${groups.join(' / ')})` : row.diff ? ` (${Math.abs(row.diff)}학점 ${row.diff < 0 ? '부족' : '초과'})` : '';
    return short ? `${row.label} ${row.earned}/${row.target}${row.diff ? `(${row.diff > 0 ? '+' : ''}${row.diff})` : ''}`
        : `${row.label} 학기 이수 학점 ${row.earned}/${row.target}${detail}`;
}

// 국·영·수 과목인지(옛 학생 화면 isCoreApplicationCourse 와 같음). 교육과정 창이 core 를 붙였으면 그 값.
export function isCore(course) {
    if (course && typeof course.core === 'boolean') return course.core;
    const area = String(course?.area || course?.category || '').replace(/\s+/g, '');
    if (/국어|영어|수학/.test(area)) return true;
    const subject = String(course?.subject || course?.name || '').replace(/\s+/g, '');
    return /^(국어|화법과작문|독서와작문|문학|언어와매체|영어|영어회화|영어독해와작문|수학|대수|미적분|확률과통계|기하|경제수학|인공지능수학)/.test(subject);
}

// 같은 과목 두 학기 막기에 쓰는 이름(옛 baseApplicationSubject 와 같음)
export const baseName = (name) => String(name).replace(/\s*\([12]학기\)/g, '').replace(/\s+/g, ' ').trim();
