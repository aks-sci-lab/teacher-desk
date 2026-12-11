"""구글 캘린더 올리기용 Apps Script 글 (선생님 구글 계정에 붙여 넣음). gcal.py 가 600줄을 넘지 않게 나눔."""

SCRIPT_VERSION = 1

SCRIPT = r"""// 업무 데스크 → 내 구글 캘린더 (이 스크립트는 선생님 구글 계정 안에서만 실행됩니다)
// 업무 데스크가 만든 비밀 키(DESK_KEY)가 맞는 요청만 받고, 업무 데스크가 만든 일정만 고치거나 지웁니다.
// 이 글을 다른 사람에게 보내지 마세요. 키를 새로 만들면 이 스크립트도 새로 붙여 넣고 '새 버전'으로 배포해야 합니다.
const DESK_KEY = '__KEY__';
const CALENDAR_ID = 'primary';   // 다른 캘린더에 넣으려면 그 캘린더의 '캘린더 ID'를 따옴표 안에 넣으세요
const TAG = 'teacher_desk';

function doPost(e) {
  let req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return out_({ ok: false, error: 'bad_json' }); }
  if (!req || req.key !== DESK_KEY) return out_({ ok: false, error: 'bad_key' });
  const cal = CALENDAR_ID === 'primary' ? CalendarApp.getDefaultCalendar() : CalendarApp.getCalendarById(CALENDAR_ID);
  if (!cal) return out_({ ok: false, error: 'no_calendar' });
  if (req.op === 'ping') return out_({ ok: true, calendar: cal.getName(), version: __VERSION__ });
  const results = (req.ops || []).slice(0, 50).map(function (op) {
    try { return run_(cal, op); } catch (err) { return { ref: op.ref, ok: false, error: String(err).slice(0, 200) }; }
  });
  return out_({ ok: true, results: results });
}

function doGet() { return out_({ ok: true, app: 'teacher-desk' }); }

function find_(cal, gid) {
  if (!gid) return null;
  const ev = cal.getEventById(gid);
  return ev && ev.getTag(TAG) ? ev : null;   // 업무 데스크가 만든 일정만
}

function day_(s) { const p = s.split('-'); return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2])); }

function run_(cal, op) {
  if (op.op === 'delete') {
    const old = find_(cal, op.gid);
    if (old) old.deleteEvent();
    return { ref: op.ref, ok: true };
  }
  if (op.op !== 'upsert') return { ref: op.ref, ok: false, error: 'bad_op' };
  let ev = find_(cal, op.gid);
  if (ev && ev.isAllDayEvent() !== !!op.allDay) { ev.deleteEvent(); ev = null; }
  if (op.allDay) {
    if (ev) ev.setAllDayDates(day_(op.start), day_(op.end));
    else ev = cal.createAllDayEvent(op.title, day_(op.start), day_(op.end));
  } else {
    if (ev) ev.setTime(new Date(op.start), new Date(op.end));
    else ev = cal.createEvent(op.title, new Date(op.start), new Date(op.end));
  }
  ev.setTitle(op.title);
  ev.setDescription(op.description || '');
  ev.setTag(TAG, String(op.ref));
  return { ref: op.ref, ok: true, gid: ev.getId() };
}

function out_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
"""


def script_text(key):
    return SCRIPT.replace("__KEY__", key).replace("__VERSION__", str(SCRIPT_VERSION))
