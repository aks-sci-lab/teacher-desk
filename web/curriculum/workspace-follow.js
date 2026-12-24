"use strict";
// 두 창을 함께 열었을 때 (2026-12-25). app.js 보다 먼저 로드하고, 전역 함수만 둔다.
// 다른 창이 자료를 저장하면(storage 알림) 이 창은 일단 저장을 막아 덮어쓰지 않게 한다. 그다음
// - 이 창에서 고친 것이 없으면: 새 자료를 스스로 다시 읽고 저장을 이어 간다. 보던 단계와 고른 학생은 그대로 둔다.
// - 이 창에서 고친 것이 있으면: 예전처럼 막은 채로 두고 [저장·복원 재시도]로 선생님이 고르게 한다.
// 팝업이 열려 있거나 칸에 글을 쓰는 중이거나 편성을 계산하는 중이면 끝날 때까지 기다렸다가 읽는다.

var WORKSPACE_FOLLOW = { revision: null, timer: null, typing: null, reading: false, early: 0 };
var WORKSPACE_FOLLOW_BLOCKED = "다른 창에서 자료가 변경되었습니다. 덮어쓰기를 막기 위해 자동 저장을 중지했습니다.";

// 이 창에 아직 저장하지 않은 변경이 없는지(저장을 막기 전에 부른다).
function workspaceFollowClean() {
  return workspaceStoreState.active && !statePersistenceBlocked && !workspaceSaveFailed
    && statePersistenceTimer === null && !workspaceStoreBusy();
}

function workspaceFollowBusy() {
  const typing = WORKSPACE_FOLLOW.typing;
  const running = (typeof CLASS_SECTIONS_VIEW !== "undefined" && CLASS_SECTIONS_VIEW.running)
    || (typeof HOMEROOM_VIEW !== "undefined" && HOMEROOM_VIEW.running) || (typeof TIMETABLE_RUN !== "undefined" && Boolean(TIMETABLE_RUN));
  return running || Boolean(typing?.isConnected && document.activeElement === typing) || document.visibilityState === "hidden" || Boolean(document.querySelector("dialog[open]"));
}

function workspaceFollowStored(newValue) {
  const rev = workspaceStoreParseRecord(newValue)?.workspaceStore?.rev;
  if (newValue === lastSavedWorkspace || (rev && rev === workspaceStoreState.rev)) return;
  const waiting = WORKSPACE_FOLLOW.revision !== null;
  if (!waiting && workspaceFollowClean() && workspaceStoreParseRecord(newValue)) WORKSPACE_FOLLOW.revision = stateRevision;
  // 불러오는 동안에는 [재시도]·[교체] 단추를 보이지 않는다(막기 전에 상태 글을 바꾸면 숨은 채로 남는다).
  if (!waiting && WORKSPACE_FOLLOW.revision !== null) updateWorkspaceSaveStatus("다른 창에서 고친 내용을 불러오는 중");
  statePersistenceBlocked = true;
  protectedStoredState = newValue;
  // 다른 창에서 전체 초기화처럼 기록이 사라진 때는 따라 읽지 않고 예전처럼 멈춘다.
  if (WORKSPACE_FOLLOW.revision === null || !workspaceStoreParseRecord(newValue)) { workspaceFollowStop(); return; }
  workspaceFollowSoon(300);
}

function workspaceFollowSoon(ms) {
  window.clearTimeout(WORKSPACE_FOLLOW.timer);
  WORKSPACE_FOLLOW.timer = window.setTimeout(workspaceFollowRead, ms);
}

// 스스로 다시 읽을 수 없으면 막은 채로 알린다.
function workspaceFollowStop(message = WORKSPACE_FOLLOW_BLOCKED) {
  window.clearTimeout(WORKSPACE_FOLLOW.timer);
  WORKSPACE_FOLLOW.timer = null;
  WORKSPACE_FOLLOW.revision = null;
  updateWorkspaceSaveStatus(message, true);
}

// 기다리는 동안 이 창에서 무엇을 고쳤으면 그 내용을 지우지 않게 멈춘다. 선생님이 단추로 먼저 풀었으면 할 일이 없다.
function workspaceFollowStillClean() {
  if (WORKSPACE_FOLLOW.revision === null) return false;
  if (!statePersistenceBlocked) { WORKSPACE_FOLLOW.revision = null; return false; }
  if (stateRevision !== WORKSPACE_FOLLOW.revision) { workspaceFollowStop(); return false; }
  return true;
}

async function workspaceFollowRead() {
  if (WORKSPACE_FOLLOW.reading || !workspaceFollowStillClean()) return;
  if (workspaceFollowBusy()) { workspaceFollowSoon(1000); return; }
  WORKSPACE_FOLLOW.reading = true;
  let loaded = null;
  let reason = "";
  try { loaded = await workspaceStoreRead(); } catch (error) { reason = error?.message || String(error); }
  WORKSPACE_FOLLOW.reading = false;
  if (!workspaceFollowStillClean()) return;
  if (!loaded) { workspaceFollowStop(reason ? `저장 원본 읽기 실패: ${reason}` : undefined); return; }
  if (workspaceFollowBusy()) { workspaceFollowSoon(1000); return; }
  // 다른 창은 큰 자료를 먼저 쓰고 작은 기록을 나중에 쓴다. 그 사이에 읽었으면 기록이 올 때까지 잠깐 기다린다
  // (여기서 기록을 대신 쓰면 저쪽 창이 '다른 창이 고침'으로 보고 멈춘다). 기록이 끝내 안 오면(그 창이 닫힘) 읽은 자료를 쓴다.
  if (workspaceStoreParseRecord(readWorkspaceRecord())?.workspaceStore?.rev !== loaded.rev && WORKSPACE_FOLLOW.early < 5) {
    WORKSPACE_FOLLOW.early += 1;
    workspaceFollowSoon(300);
    return;
  }
  WORKSPACE_FOLLOW.early = 0;
  WORKSPACE_FOLLOW.revision = null;
  const apply = () => applyStoredWorkspace({ ...loaded, raw: workspaceFollowKeepPlace(loaded.raw) });
  const done = typeof preserveViewDuring === "function" ? preserveViewDuring(document.body, apply) : apply();
  if (!done) return;
  // 보던 자리만 다른 것은 저장하지 않는다(저장하면 저쪽 창이 또 다시 읽어 두 창이 서로를 계속 깨운다). 지금 모습을 '저장한 것'으로 본다.
  stateViewOnlyDirty = false;
  workspaceStoreState.lastCore = workspaceStoreSplit(workspacePayload(), new Map(), stateJsonReplacer).core;
  updateWorkspaceSaveStatus("이 브라우저에 저장 완료");
  if (typeof showAppToast === "function") showAppToast("다른 창에서 고친 내용으로 맞췄습니다.");
}

// 새 자료에 이 창이 보던 자리(단계·학년 탭·고른 학생·접어 둔 것)를 얹는다. 자료는 바꾸지 않는다.
function workspaceFollowKeepPlace(raw) {
  const saved = JSON.parse(raw);
  for (const key of ["workflowStep", "applicationMenuGrade", "curriculumTopCollapsed", "curriculumShowMarks"]) saved[key] = state[key];
  const students = saved.rounds?.[saved.currentRound]?.students || saved.students || [];
  if (students.some((student) => student?.id === state.selectedId)) saved.selectedId = state.selectedId;
  return JSON.stringify(saved);
}

if (typeof document !== "undefined" && document.addEventListener) {
  // 쓰는 중인 글: input 뒤 change 가 아직 안 온 칸(화면에서 사라지면 끝난 것으로 본다).
  document.addEventListener("input", (event) => { WORKSPACE_FOLLOW.typing = event.target; }, true);
  document.addEventListener("change", () => { WORKSPACE_FOLLOW.typing = null; }, true);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && WORKSPACE_FOLLOW.revision !== null) workspaceFollowSoon(0); });
}
