// 근무상황 대분류·소분류 목록은 popup-work.js (신청 창이 열리면 나이스 목록으로 바꿔 채움)
let work = NeisWork.DEFAULT_WORK;

const DEFAULT_PRESETS = [
  {
    name: '연가(전일)',
    lclf: 'W01',
    sclf: 'W0101',
    avAplySc: '1',
    avRsn: '09',
    startHour: '08',
    startMin: '30',
    endHour: '16',
    endMin: '30',
    reason: '개인 용무'
  },
  {
    name: '오후 조퇴',
    lclf: 'W01',
    sclf: 'W0104',
    avAplySc: '1',
    avRsn: '',
    startHour: '14',
    startMin: '30',
    endHour: '16',
    endMin: '30',
    reason: '개인 용무'
  },
  {
    name: '외출(2시간)',
    lclf: 'W01',
    sclf: 'W0105',
    avAplySc: '1',
    avRsn: '',
    startHour: '13',
    startMin: '00',
    endHour: '15',
    endMin: '00',
    reason: '개인 용무'
  },
  {
    name: '병조퇴',
    lclf: 'W02',
    sclf: 'W0205',
    avAplySc: '',
    avRsn: '',
    startHour: '14',
    startMin: '30',
    endHour: '16',
    endMin: '30',
    reason: '병원 진료'
  }
];

const $ = (id) => document.getElementById(id);

function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function setLog(msg, type = '') {
  const box = $('logBox');
  box.textContent = msg;
  box.className = `log-box ${type}`;
}

function populateTimeSelects() {
  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const mins = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

  ['startHour', 'endHour'].forEach((id) => {
    $(id).innerHTML = hours.map((h) => `<option value="${h}">${h}시</option>`).join('');
  });
  ['startMin', 'endMin'].forEach((id) => {
    $(id).innerHTML = mins.map((m) => `<option value="${m}">${m}분</option>`).join('');
  });

  $('startHour').value = '08';
  $('startMin').value = '30';
  $('endHour').value = '16';
  $('endMin').value = '30';
}

function updateAnnualReasonVisibility() {
  const isAnnualLclf = $('lclf').value === 'W01';
  const isAnnualSclf = $('sclf').value === 'W0101';
  $('rowAnnualOptions').style.display = isAnnualLclf ? 'grid' : 'none';
  $('avRsnWrap').style.display = isAnnualLclf && isAnnualSclf ? 'flex' : 'none';
}

function fillSelect(el, list, value) {
  el.replaceChildren(...list.map((it) => new Option(it.label, it.value)));
  el.value = value;
}

function populateSclf(lclfVal, selectedSclf = '') {
  const { list, value } = NeisWork.sclfChoices(work, lclfVal, selectedSclf);
  fillSelect($('sclf'), list, value);
  updateAnnualReasonVisibility();
  if (lclfVal === 'W08') $('destination').closest('details').open = true; // 연수는 나이스에 목적지 칸이 나옴
}

// 목록을 바꾸되 고르던 값은 그대로 둠
function setWork(next) {
  if (JSON.stringify(next) === JSON.stringify(work)) return;
  const [lclf, sclf] = [$('lclf').value, $('sclf').value];
  work = next;
  const same = work.lclf.some((it) => it.value === lclf);
  fillSelect($('lclf'), work.lclf, same ? lclf : work.lclf[0].value);
  populateSclf($('lclf').value, same ? sclf : '');
}

// 진짜 나이스 + 이 PC 의 모의 나이스(시험용, 데스크 도우미 /neis-mock/)
function isNeisTab(url) {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.protocol === 'https:' && (u.hostname.endsWith('.neis.go.kr') || u.hostname.endsWith('.use.go.kr'))) return true;
    return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.pathname.startsWith('/neis-mock/');
  } catch (_) { return false; }
}

async function sendToActiveTab(action, payload = {}) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.id) {
    return { ok: false, error: '활성 탭을 찾을 수 없습니다.' };
  }
  if (!isNeisTab(tab.url)) {
    return { ok: false, error: '현재 탭이 나이스(*.neis.go.kr)·에듀파인(*.use.go.kr)·모의 나이스가 아닙니다.' };
  }
  try {
    return await chrome.tabs.sendMessage(tab.id, { action, payload });
  } catch (e) {
    return {
      ok: false,
      error: '나이스 탭과 연결할 수 없습니다. 나이스 페이지를 새로고침(F5) 후 다시 시도해 주세요.'
    };
  }
}

// 맨 위 한 줄: 어디(나이스·에듀파인·모의 나이스) · 무슨 화면. 그 화면에서 할 일 칸을 바로 띄움(popup-shell.js 의 autoPanel — 선생님이 [다른 일]을 고른 뒤엔 바꾸지 않음)
async function refreshStatus() {
  const badge = $('statusBadge');
  const msg = $('statusMsg');
  const show = (name) => (window.autoPanel ? window.autoPanel(name) : null);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []);
  const mock = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/neis-mock\//.test(tab?.url || '');
  const site = mock ? '모의 나이스' : '나이스';

  const res = await sendToActiveTab('GET_STATUS');
  if (!res?.ok && res?.edufine) {   // 에듀파인: 나이스 기능은 없고 화면 기록·분석만 — '미연결'이 아님 (12-09 선생님 "연결 안됨이라고 뜨는데 괜찮아?")
    badge.textContent = '에듀파인';
    msg.textContent = '';
    show('edufine');
    return;
  }
  if (!res?.ok) {
    if (tab && isNeisTab(tab.url)) {   // 나이스 탭인데 연결이 안 됨 → 새로고침 안내
      badge.textContent = site;
      msg.textContent = '새로고침(F5) 해 주세요';
      $('singleHint').textContent = '';
      show('single');
    } else {
      const shop = window.shopPanel?.(tab);   // 쇼핑몰 상품 페이지면 🧾 품의에 담기 (popup-shop.js)
      badge.textContent = shop || '다른 페이지';
      msg.textContent = '';
      show(shop ? 'shop' : 'none');
    }
    return;
  }
  badge.textContent = site;
  const hint = $('singleHint');

  if (res.hasPopupApp) {
    msg.textContent = '근무상황 신청 창';
    hint.textContent = '신청 창이 열려 있어요';
    show('single');
    setWork(NeisWork.mergeWork(work, res.options));
    chrome.storage.local.set({ workSittn: work });
    // 실제 나이스 신청 팝업의 연가사유 목록으로 실시간 동기화
    if (Array.isArray(res.options?.avRsn) && res.options.avRsn.length > 0) {
      const prev = $('avRsn').value;
      $('avRsn').innerHTML = res.options.avRsn
        .map((it) => `<option value="${it.value}">${it.label}</option>`)
        .join('');
      if (res.options.avRsn.some((it) => it.value === prev)) {
        $('avRsn').value = prev;
      }
    }
  } else if (res.hasChcSugApp) {
    msg.textContent = '편제 2단계 선택과목군';
    show('edcoh');
    activateSubtab('chcsug');
  } else if (res.hasClassroomApp) {
    msg.textContent = '편제 3단계 강의실';
    show('edcoh');
    activateSubtab('classroom');
  } else if (res.hasStuFrmtnApp) {
    msg.textContent = '편제 5단계 수강생편성';
    show('edcoh');
    activateSubtab('students');
  } else if (res.hasSeteukApp) {
    msg.textContent = '세특 화면';
    show('seteuk');
  } else if (res.hasAttendApp) {
    msg.textContent = '교과교시별 출결';
    show('attend');
  } else if (res.hasMainApp) {
    msg.textContent = '근무상황 목록';
    hint.textContent = '누르면 [신청] 창을 열고 채워요';
    show('single');
  } else {
    msg.textContent = '';
    hint.textContent = '누르면 [복무 > 개인근무상황관리 > 신청] 창까지 열어요';
    show('single');
  }
}

async function loadPresets() {
  const data = await chrome.storage.local.get(['presets']);
  const presets = Array.isArray(data.presets) && data.presets.length ? data.presets : DEFAULT_PRESETS;
  renderPresets(presets);
}

function renderPresets(presets) {
  const container = $('presetList');
  container.innerHTML = '';

  presets.forEach((p, idx) => {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.innerHTML = `<span>${p.name}</span><span class="chip-del" title="삭제">×</span>`;

    chip.addEventListener('click', (e) => {
      if (e.target.classList.contains('chip-del')) {
        presets.splice(idx, 1);
        chrome.storage.local.set({ presets });
        renderPresets(presets);
        return;
      }
      applyPresetToForm(p);
      setLog(`프리셋 '${p.name}' 적용됨`);
    });

    container.appendChild(chip);
  });
}

function applyPresetToForm(p) {
  $('lclf').value = p.lclf || 'W01';
  populateSclf($('lclf').value, p.sclf);
  if (p.avAplySc) $('avAplySc').value = p.avAplySc;
  if (p.avRsn !== undefined) $('avRsn').value = p.avRsn;
  if (p.startHour) $('startHour').value = p.startHour;
  if (p.startMin) $('startMin').value = p.startMin;
  if (p.endHour) $('endHour').value = p.endHour;
  if (p.endMin) $('endMin').value = p.endMin;
  $('dailyRepeat').checked = Boolean(p.dailyRepeat);
  $('weeklyRepeat').checked = Boolean(p.weeklyRepeat);
  $('weekdayRow').style.display = p.weeklyRepeat ? 'flex' : 'none';
  const days = new Set(p.repeatDays || []);
  document.querySelectorAll('input[name="repeatDay"]').forEach((el) => {
    el.checked = days.has(el.value);
  });
  if (p.reason !== undefined) $('reason').value = p.reason;
  if (p.destination !== undefined) $('destination').value = p.destination;
}

function readFormEntry() {
  const lclf = $('lclf').value;
  const sclf = $('sclf').value;
  const repeatDays = [...document.querySelectorAll('input[name="repeatDay"]:checked')].map(
    (el) => el.value
  );
  return {
    lclf,
    sclf,
    avAplySc: lclf === 'W01' ? $('avAplySc').value : '',
    avRsn: lclf === 'W01' && sclf === 'W0101' ? $('avRsn').value : '',
    startDate: $('startDate').value,
    endDate: $('endDate').value || $('startDate').value,
    startHour: $('startHour').value,
    startMin: $('startMin').value,
    endHour: $('endHour').value,
    endMin: $('endMin').value,
    dailyRepeat: $('dailyRepeat').checked,
    weeklyRepeat: $('weeklyRepeat').checked,
    repeatDays,
    reason: $('reason').value.trim(),
    phone: $('phone').value.trim(),
    destination: $('destination').value.trim()
  };
}

function parseBatchLines(text) {
  const defaultAvAplySc = $('batchAvAplySc').value;
  const defaultAvRsn = $('batchAvRsn').value;

  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const cols = line.includes('\t')
        ? line.split('\t').map((c) => c.trim())
        : line.split(',').map((c) => c.trim());

      const [
        lclf,
        sclf,
        startDate,
        endDate,
        startTime = '08:30',
        endTime = '16:30',
        reason = '',
        repeatFlag = ''
      ] = cols;
      const [sh = '08', sm = '30'] = startTime.split(':');
      const [eh = '16', em = '30'] = endTime.split(':');

      const isAnnual = lclf === '연가' || lclf === 'W01';
      const isAnnualDay = isAnnual && (sclf === '연가' || sclf === 'W0101');
      return {
        lclf,
        sclf,
        avAplySc: isAnnual ? defaultAvAplySc : '',
        avRsn: isAnnualDay ? defaultAvRsn : '',
        startDate,
        endDate: endDate || startDate,
        startHour: sh.padStart(2, '0'),
        startMin: sm.padStart(2, '0'),
        endHour: eh.padStart(2, '0'),
        endMin: em.padStart(2, '0'),
        dailyRepeat: /^(y|yes|true|일반복|1)$/i.test(repeatFlag),
        reason
      };
    });
}

function activateSubtab(name) {
  document.querySelectorAll('.subtab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.subtab === name);
  });
  document.querySelectorAll('.subtab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `subtab-${name}`);
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  // 탭 전환
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.tab-panel').forEach((p) => p.classList.remove('active'));
      btn.classList.add('active');
      $(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  // 편제·개설 하위 탭 전환
  document.querySelectorAll('.subtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => activateSubtab(btn.dataset.subtab));
  });

  // 초기값 설정
  const today = todayISO();
  $('startDate').value = today;
  $('endDate').value = today;
  $('startDate').addEventListener('change', () => {
    if (!$('endDate').value || $('endDate').value < $('startDate').value) {
      $('endDate').value = $('startDate').value;
    }
  });

  populateTimeSelects();
  fillSelect($('lclf'), work.lclf, 'W01');
  populateSclf('W01', 'W0101');
  const { workSittn } = await chrome.storage.local.get(['workSittn']);
  if (workSittn?.lclf?.length && workSittn.sclf) setWork(workSittn); // 지난번 신청 창에서 읽어 둔 목록
  $('lclf').addEventListener('change', (e) => populateSclf(e.target.value));
  $('sclf').addEventListener('change', () => {
    updateAnnualReasonVisibility();
    // 육아시간·모성보호시간을 골랐는데 시각이 처음 값(하루 종일)이면 끝 2시간으로
    const day = ['startHour', 'startMin', 'endHour', 'endMin'].map((id) => $(id).value).join('') === '08301630';
    if (NeisWork.isTwoHour($('sclf').value) && day) $('startHour').value = '14';
  });

  // 일반복 / 요일반복 상호 배타 토글
  $('dailyRepeat').addEventListener('change', (e) => {
    if (e.target.checked) {
      $('weeklyRepeat').checked = false;
      $('weekdayRow').style.display = 'none';
    }
  });
  $('weeklyRepeat').addEventListener('change', (e) => {
    if (e.target.checked) {
      $('dailyRepeat').checked = false;
    }
    $('weekdayRow').style.display = e.target.checked ? 'flex' : 'none';
  });

  // 프리셋 저장
  $('btnSavePreset').addEventListener('click', async () => {
    const name = prompt('저장할 프리셋 이름을 입력하세요 (예: 금요일 오후 조퇴)');
    if (!name || !name.trim()) return;
    const data = await chrome.storage.local.get(['presets']);
    const presets = Array.isArray(data.presets) && data.presets.length ? data.presets : [...DEFAULT_PRESETS];
    presets.push({ ...readFormEntry(), name: name.trim() });
    await chrome.storage.local.set({ presets });
    renderPresets(presets);
    setLog(`프리셋 '${name.trim()}' 저장 완료`, 'ok');
  });

  // 신청 창 열기
  $('btnOpenPopup').addEventListener('click', async () => {
    setLog('신청 팝업을 여는 중...');
    const res = await sendToActiveTab('OPEN_APPLY_POPUP');
    if (res?.ok) {
      setLog('신청 팝업이 열렸습니다.', 'ok');
      refreshStatus();
    } else {
      setLog(res?.error || '팝업 열기 실패', 'err');
    }
  });

  // 단건 자동입력
  $('singleForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const entry = readFormEntry();
    setLog('나이스에 자동 입력 중...');
    const res = await sendToActiveTab('FILL_ENTRIES', { entries: [entry], autoOpen: true });
    if (res?.ok) {
      res.warnings = [...(res.warnings || []), ...NeisWork.workNotes(entry)];
      const warn = res.warnings?.length ? `\n확인할 것: ${res.warnings.join(' / ')}` : '';
      setLog(`입력 완료! 화면 내용을 확인한 뒤 직접 [승인요청]을 눌러주세요.${warn}`, 'ok');
      refreshStatus();
    } else {
      setLog(res?.error || '자동 입력 실패', 'err');
    }
  });

  // 다건 일괄입력
  $('btnBatchFill').addEventListener('click', async () => {
    const raw = $('batchText').value.trim();
    if (!raw) {
      setLog('일괄 입력할 데이터를 먼저 붙여넣어 주세요.', 'err');
      return;
    }
    const entries = parseBatchLines(raw);
    setLog(`총 ${entries.length}건 일괄 입력 중...`);
    const res = await sendToActiveTab('FILL_ENTRIES', { entries, autoOpen: true });
    if (res?.ok) {
      entries.forEach((en, i) => NeisWork.workNotes(en).forEach((n) => (res.warnings ||= []).push(`[${i + 1}행] ${n}`)));
      const warn = res.warnings?.length ? `\n확인할 것:\n${res.warnings.join('\n')}` : '';
      setLog(`총 ${res.count}건 입력 완료! 확인 후 직접 [승인요청]을 눌러주세요.${warn}`, 'ok');
      refreshStatus();
    } else {
      setLog(res?.error || '일괄 입력 실패', 'err');
    }
  });

  // 2단계: 선택과목군 일괄 추가
  $('btnChcSugGroupFill').addEventListener('click', async () => {
    const raw = $('chcSugGroupText').value.trim();
    if (!raw) {
      setLog('등록할 선택과목군 목록을 먼저 입력해 주세요.', 'err');
      return;
    }
    const entries = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const cols = line.includes('\t')
          ? line.split('\t').map((c) => c.trim())
          : line.split(',').map((c) => c.trim());
        const [name, sbjtCnt = '', unitCnt = '', chcPnt = '', noGradeStr = ''] = cols;
        return {
          name,
          sbjtCnt,
          unitCnt,
          chcPnt,
          noGrade: noGradeStr ? /^(y|yes|true|1|무학년)$/i.test(noGradeStr) : undefined
        };
      });

    setLog(`선택과목군 ${entries.length}건 일괄 입력 중...`);
    const res = await sendToActiveTab('FILL_CHC_SUG_GROUPS', { entries });
    if (res?.ok) {
      const warn = res.warnings?.length ? `\n참고: ${res.warnings.join(' / ')}` : '';
      setLog(`선택과목군 ${res.count}건 입력 완료! 확인 후 직접 [저장]을 눌러주세요.${warn}`, 'ok');
    } else {
      setLog(res?.error || '선택과목군 입력 실패', 'err');
    }
  });

  // 2단계: 편제과목 자동 체크 후 추가
  $('btnChcSugSubjectAdd').addEventListener('click', async () => {
    const raw = $('chcSugSubjectText').value.trim();
    if (!raw) {
      setLog('추가할 편제과목명을 입력해 주세요.', 'err');
      return;
    }
    const subjectNames = raw
      .split(/[\r\n,\t]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    setLog(`편제과목 ${subjectNames.length}개 찾아서 체크하는 중...`);
    const res = await sendToActiveTab('ADD_CHC_SUG_SUBJECTS', { subjectNames });
    if (res?.ok) {
      const warn = res.warnings?.length ? `\n${res.warnings.join('\n')}` : '';
      setLog(`편제과목 ${res.count}개 체크했어요. 체크된 줄을 확인하고 직접 [추가]를 누른 뒤 [저장]하세요.${warn}`, 'ok');
    } else {
      setLog(res?.error || '편제과목 추가 실패', 'err');
    }
  });

  // 5단계: 수강생편성 미편성학생 자동 체크 후 추가
  $('btnStudentAdd').addEventListener('click', async () => {
    const raw = $('studentListText').value.trim();
    if (!raw) {
      setLog('편성할 학생 명단을 먼저 붙여넣어 주세요.', 'err');
      return;
    }
    const mode = document.querySelector('input[name="stuMode"]:checked')?.value || 'grade';

    const students = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        // 1-2-15 또는 1-2-15 홍길동 형식
        const dashMatch = line.match(/^(\d+)\s*[-/]\s*(\d+)\s*[-/]\s*(\d+)(?:\s+(.+))?$/);
        if (dashMatch) {
          return {
            grd: dashMatch[1],
            cls: dashMatch[2],
            num: dashMatch[3],
            name: (dashMatch[4] || '').trim(),
            raw: line
          };
        }
        // 탭 또는 쉼표 구분: 학년, 반, 번호(, 성명)
        const cols = line.includes('\t')
          ? line.split('\t').map((c) => c.trim())
          : line.split(',').map((c) => c.trim());
        if (cols.length >= 3 && /^\d+$/.test(cols[0]) && /^\d+$/.test(cols[1]) && /^\d+$/.test(cols[2])) {
          return {
            grd: cols[0],
            cls: cols[1],
            num: cols[2],
            name: cols[3] || '',
            raw: line
          };
        }
        // 성명 단독
        return { name: line, raw: line };
      });

    setLog(`학생 ${students.length}명 찾아서 체크하는 중...`);
    const res = await sendToActiveTab('ADD_STUDENTS', { students, mode });
    if (res?.ok) {
      const warn = res.warnings?.length ? `\n${res.warnings.join('\n')}` : '';
      setLog(`학생 ${res.count}명 체크했어요. 체크된 학생을 확인하고 직접 [추가]를 누른 뒤 [저장]하세요.${warn}`, 'ok');
    } else {
      setLog(res?.error || '수강생 추가 실패', 'err');
    }
  });

  // 3단계: 강의실관리 일괄입력
  $('btnClassroomFill').addEventListener('click', async () => {
    const raw = $('classroomText').value.trim();
    if (!raw) {
      setLog('등록할 강의실 목록을 먼저 붙여넣어 주세요.', 'err');
      return;
    }

    const defaultCap = $('defaultClassroomCap').value.trim();
    let nextOrder = parseInt($('defaultClassroomOrder').value, 10);
    if (Number.isNaN(nextOrder)) nextOrder = 1;

    const entries = raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const cols = line.includes('\t')
          ? line.split('\t').map((c) => c.trim())
          : line.split(',').map((c) => c.trim());
        const [name, cap = '', order = '', remark = ''] = cols;
        const resolvedOrder = order !== '' ? order : String(nextOrder++);
        return {
          name,
          capacity: cap !== '' ? cap : defaultCap,
          order: resolvedOrder,
          remark
        };
      });

    setLog(`강의실 ${entries.length}건 일괄 입력 중...`);
    const res = await sendToActiveTab('FILL_CLASSROOMS', { entries });
    if (res?.ok) {
      const warn = res.warnings?.length ? `\n참고:\n${res.warnings.join('\n')}` : '';
      setLog(`강의실 ${res.count}건 입력 완료! 확인 후 직접 [저장] 버튼을 눌러주세요.${warn}`, 'ok');
    } else {
      setLog(res?.error || '강의실 일괄 입력 실패', 'err');
    }
  });

  // 화면 구조 자동 분석기
  let lastInspectData = null;
  let lastInspectMarkdown = '';

  function buildMarkdownSpec(data) {
    const lines = [];
    lines.push('## 4세대 나이스(NEIS) 화면 구조 자동 분석 결과');
    lines.push('');
    lines.push(`- **프레임워크**: eXBuilder6 (\`${data.meta?.runtimeVersion || 'cpr'}\`)`);
    lines.push(`- **iframe 존재 여부**: ${data.meta?.hasIframe ? '있음' : '없음 (top 단일 문서)'}`);
    if (data.meta?.openDialogs?.length) {
      lines.push(`- **열린 팝업**: ${data.meta.openDialogs.join(', ')}`);
    }
    lines.push(`- **분석된 앱 수**: ${data.apps.length}개`);
    lines.push('');

    data.apps.forEach((app, idx) => {
      const kind = app.stepLabel || (app.isPopup ? '팝업' : '화면');
      lines.push(`### ${idx + 1}. \`${app.appId}\` (${kind}, 컨트롤 ${app.controlCount}개)`);
      lines.push('');
      lines.push('| 컨트롤 ID | 타입 | 라벨/텍스트 | 상태 | 콤보박스 코드(샘플) |');
      lines.push('| :--- | :--- | :--- | :--- | :--- |');

      app.controls.forEach((c) => {
        const label = (c.fieldLabel || c.text || '-').replace(/\|/g, '/');
        const state = [
          c.visible ? '' : '숨김',
          c.enabled ? '' : '비활성',
          c.readOnly ? '읽기전용' : ''
        ]
          .filter(Boolean)
          .join(', ') || '활성';

        let codeInfo = '-';
        if (c.type === 'combobox') {
          if (c.itemsMasked) {
            codeInfo = `[개인정보 마스킹됨, ${c.itemCount}건]`;
          } else if (c.items?.length) {
            codeInfo = c.items
              .slice(0, 8)
              .map((it) => `\`${it.value}\`(${it.label})`)
              .join(', ')
              .replace(/\|/g, '/');
            if (c.itemCount > 8) codeInfo += ` 외 ${c.itemCount - 8}건`;
          }
        }
        lines.push(`| \`${c.id}\` | \`${c.type}\` | ${label} | ${state} | ${codeInfo} |`);
      });

      if (app.grids?.length) {
        lines.push('');
        lines.push('#### 그리드 컬럼 구조');
        app.grids.forEach((g) => {
          const cols = g.details
            .map((d, i) => {
              const hText = g.headers[i]?.text || `col${i}`;
              return `${hText}(\`${d.columnName || '-'}\`/${d.controlType})`;
            })
            .join(', ');
          lines.push(`- \`${g.id}\` (DataSet: \`${g.dataSetId || '-'}\`): ${cols || '컬럼 정보 없음'}`);
        });
      }

      if (app.dataSchemas?.length) {
        lines.push('');
        lines.push('#### 데이터셋/데이터맵 스키마 (컬럼명만 추출)');
        app.dataSchemas.forEach((ds) => {
          lines.push(`- \`${ds.id}\` (${ds.type}): ${ds.columns.map((col) => `\`${col}\``).join(', ')}`);
        });
      }

      lines.push('');
    });

    return lines.join('\n');
  }

  $('btnRunInspect').addEventListener('click', async () => {
    setLog('현재 나이스 화면 구조를 분석 중...');
    let res = await sendToActiveTab('INSPECT_SCREEN', {
      includeHidden: $('chkIncludeHidden').checked,
      maskPii: $('chkMaskPii').checked
    });
    // eXBuilder6(나이스)가 아니면 일반 분석기(에듀파인 넥사크로·HTML·iframe)로
    if (!res?.ok) {
      const g = await sendToActiveTab('INSPECT_GENERIC', { maskPii: $('chkMaskPii').checked });
      if (g?.ok) res = g;
    }

    if (!res?.ok) {
      setLog(res?.error || '화면 분석 실패', 'err');
      return;
    }

    lastInspectData = res;
    lastInspectMarkdown = res.generic ? genericMarkdown(res) : buildMarkdownSpec(res);
    $('inspectOutput').value = lastInspectMarkdown;
    $('btnCopyMd').disabled = false;
    $('btnCopyJson').disabled = false;
    $('btnDownloadMd').disabled = false;
    setLog(res.generic ? '분석 완료! 일반 화면 구조(틀·iframe·표·입력 칸)를 뽑았어요. 값은 담지 않았어요.' : `분석 완료! 앱 ${res.apps.length}개의 구조가 추출되었습니다.`, 'ok');
  });

  $('btnInspectEdcoh').addEventListener('click', async () => {
    setLog('편제 및 과목개설 관리 1~6단계를 순서대로 자동 순회하며 분석 중... (약 8초 소요)');
    const res = await sendToActiveTab('INSPECT_EDCOH_STEPS', {
      includeHidden: $('chkIncludeHidden').checked,
      maskPii: $('chkMaskPii').checked
    });

    if (!res?.ok) {
      setLog(res?.error || '1~6단계 순차 분석 실패', 'err');
      return;
    }

    lastInspectData = res;
    lastInspectMarkdown = buildMarkdownSpec(res);
    $('inspectOutput').value = lastInspectMarkdown;
    $('btnCopyMd').disabled = false;
    $('btnCopyJson').disabled = false;
    $('btnDownloadMd').disabled = false;
    setLog(`1~6단계 순차 분석 완료! 총 ${res.apps.length}개 단계 화면이 추출되었습니다.`, 'ok');
  });

  $('btnCopyMd').addEventListener('click', async () => {
    if (!lastInspectMarkdown) return;
    await navigator.clipboard.writeText(lastInspectMarkdown);
    setLog('AI 공유용 Markdown 명세가 클립보드에 복사되었습니다.', 'ok');
  });

  $('btnCopyJson').addEventListener('click', async () => {
    if (!lastInspectData) return;
    await navigator.clipboard.writeText(JSON.stringify(lastInspectData, null, 2));
    setLog('분석 JSON 데이터가 클립보드에 복사되었습니다.', 'ok');
  });

  $('btnDownloadMd').addEventListener('click', () => {
    if (!lastInspectMarkdown) return;
    const appTag = lastInspectData?.apps?.[0]?.appId?.split('/').pop() || 'neis-screen';
    const blob = new Blob([lastInspectMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${appTag}-spec.md`;
    a.click();
    URL.revokeObjectURL(url);
    setLog(`'${appTag}-spec.md' 파일이 저장되었습니다.`, 'ok');
  });

  async function runTemplateDownload(includeEdcohSteps) {
    const includeExcel = $('chkIncludeExcel').checked;
    setLog(
      includeEdcohSteps
        ? '편제 1~6단계를 순회하며 업로드 양식을 탐색·다운로드 중...'
        : '현재 화면의 업로드 양식을 탐색·다운로드 중...'
    );
    const res = await sendToActiveTab('DOWNLOAD_TEMPLATES', {
      includeEdcohSteps,
      includeExcel
    });
    if (!res?.ok) {
      setLog(res?.error || '양식 다운로드 실패', 'err');
      return;
    }
    const byHand = res.skipped?.length ? `[${[...new Set(res.skipped)].join('], [')}] 창은 확장이 열지 않아요. 직접 연 뒤 다시 누르면 그 안의 양식을 받아요.` : '';
    if (res.count === 0 && byHand) return setLog(byHand, 'err');
    if (res.count === 0) {
      setLog('다운로드 가능한 업로드 양식 버튼을 찾지 못했습니다. (엑셀내려받기 포함 옵션을 켜거나 대상 화면을 확인해 주세요)', 'err');
      return;
    }
    $('inspectOutput').value = `=== 다운로드 실행 목록 (${res.count}건) ===\n${res.downloadedLog.join('\n')}`;
    setLog(`총 ${res.count}건의 양식 다운로드를 실행했습니다! (최초 1회 "여러 파일 다운로드 허용"을 눌러주세요)`, 'ok');
  }

  $('btnDownloadTemplates').addEventListener('click', () => runTemplateDownload(false));
  $('btnDownloadEdcohTemplates').addEventListener('click', () => runTemplateDownload(true));

  await loadPresets();
  await refreshStatus();
  window.refreshLink?.();
});
