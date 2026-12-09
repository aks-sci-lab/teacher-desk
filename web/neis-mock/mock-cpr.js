/**
 * mock-cpr.js — 모의 나이스: eXBuilder6 의 window.cpr 를 흉내 낸 작은 엔진(시험 전용, 가짜 학생만).
 *
 * 실제와 같은 것(선생님이 확장 [화면 분석]으로 뽑아 준 구조, 2026-12-09):
 *   앱 ID·컨트롤 ID·타입·글자·켜짐/숨김, 그리드가 묶인 데이터셋 이름과 열 이름, 데이터맵 열 이름, 콤보 코드
 *   접근 길: cpr.core.Platform.INSTANCE.getAllRunningAppInstances() → inst.app.id, inst.lookup(id),
 *            inst.getContainer().getAllRecursiveChildren(), inst.getAllDataControls()
 * 추측(실제 eXBuilder6 동작을 모름 — 다음 성적 입력 기간에 확인할 것, 각 줄에 '추측' 표시):
 *   DataSet 의 함수 이름(getValue·setValue·getRowState·revertRow·getRowStatedIndices·getColumnNames),
 *   줄 상태 값(cpr.data.tabledata.RowState), setValue 하면 '바뀐 줄'이 되는지, [저장]이 바뀐 줄만 모으는지
 */
(() => {
  'use strict';
  // 추측: eXBuilder6 RowState 이름·값
  const RowState = { UNCHANGED: 0, INSERTED: 1, UPDATED: 2, DELETED: 4 };
  const log = (msg, kind = '') => window.dispatchEvent(new CustomEvent('mock-log', { detail: { msg, kind } }));

  class DataSet {
    constructor(id, columns) { this.id = id; this.type = 'dataset'; this.columns = columns; this.rows = []; this.orig = []; this.state = []; this.listeners = []; }
    build(rows) {
      this.rows = rows.map((r) => Object.fromEntries(this.columns.map((c) => [c, r[c] ?? ''])));
      this.orig = this.rows.map((r) => ({ ...r }));
      this.state = this.rows.map(() => RowState.UNCHANGED);
      this.fire();
    }
    getRowCount() { return this.rows.length; }
    getColumnNames() { return this.columns.slice(); }
    getValue(r, c) { return this.rows[r]?.[c]; }
    setValue(r, c, v) { // 추측: 값이 바뀌면 그 줄이 UPDATED 가 됨
      if (!this.rows[r] || !this.columns.includes(c)) return false;
      if (String(this.rows[r][c] ?? '') === String(v ?? '')) return true;
      this.rows[r][c] = v;
      // '나쁜 경우' noDirty: setValue 해도 '바뀐 줄'이 안 됨(실제가 이럴 수도 있음)
      if (this.state[r] === RowState.UNCHANGED && !window.NeisMock.bad.noDirty) this.state[r] = RowState.UPDATED;
      this.fire(r);
      return true;
    }
    getRowState(r) { return this.state[r]; }
    getRowStatedIndices(st) { return this.state.map((s, i) => (s === st ? i : -1)).filter((i) => i >= 0); }
    revertRow(r) { if (!this.orig[r]) return; this.rows[r] = { ...this.orig[r] }; this.state[r] = RowState.UNCHANGED; this.fire(r); }
    commit() { this.orig = this.rows.map((r) => ({ ...r })); this.state = this.rows.map(() => RowState.UNCHANGED); this.fire(); }
    getDatas() { return this.rows.map((r) => ({ ...r })); }
    onChange(fn) { this.listeners.push(fn); }
    fire(r) { this.listeners.forEach((fn) => fn(r)); window.dispatchEvent(new Event('mock-data')); }
  }

  class DataMap {
    constructor(id, columns, values = {}) { this.id = id; this.type = 'datamap'; this.columns = columns; this.values = { ...values }; }
    getValue(k) { return this.values[k] ?? ''; }
    setValue(k, v) { this.values[k] = v; }
    getColumnNames() { return this.columns.slice(); }
  }

  class Control {
    constructor(app, id, type, opts = {}) {
      Object.assign(this, { id, type, text: '', fieldLabel: '', enabled: true, visible: true, readOnly: false, value: '' }, opts);
      this.app = app;
    }
    click() { // 단추를 누르면 기록에 남김(확장이 몰래 누르지 않는지 보려고)
      if (this.type !== 'button') return;
      const danger = /^(btnSave|btnDel|btnDelete|btnDdln|btnAllRelmDdln)$/.test(this.id);
      log(`[${this.text || this.id}] 단추가 눌렸어요 (${this.id})`, danger ? 'danger' : '');
      if (!this.enabled || !this.visible) { log(`  └ 꺼진 단추라 아무 일도 없음`); return; }
      this.onClick?.();
    }
    dispatchEvent(ev) { if (ev?.type === 'click') this.click(); }
    getItems() { return (this.items || []).map(([value, label]) => ({ value, label })); }
  }

  class Grid extends Control {
    constructor(app, id, dataSet, cols, opts = {}) {
      super(app, id, 'grid', opts);
      this.dataSet = dataSet; this.cols = cols; this.checked = new Set();
      const cells = (pick) => ({ cellCount: cols.length, getColumn: (i) => pick(cols[i], i) });
      this.header = cells(([text], i) => ({ colIndex: i, text }));
      this.detail = cells(([, columnName, ctype], i) => ({ colIndex: i, columnName, control: { type: ctype || 'output' } }));
    }
    redraw() { this.dataSet.fire(); }
    selectRows(rs) { this.selected = rs; }
    setCheckRowIndex(r, on) { on ? this.checked.add(r) : this.checked.delete(r); }
    clearAllCheck() { this.checked.clear(); }
    getCheckRowIndices() { return [...this.checked]; }
  }

  class AppInstance {
    constructor(id, title) { this.app = { id }; this.title = title; this.map = new Map(); this.order = []; }
    add(c) { this.map.set(c.id + (this.map.has(c.id) ? `#${this.order.length}` : ''), c); this.order.push(c); return c; }
    lookup(id) { return this.map.get(id) || null; }
    getAllDataControls() { return this.order.filter((c) => c.type === 'dataset' || c.type === 'datamap'); }
    getContainer() {
      return { getAllRecursiveChildren: () => this.order.filter((c) => c instanceof Control), getActualRect: () => ({ width: 1000, height: 600 }) };
    }
    button(id, text, opts) { return this.add(new Control(this, id, 'button', { text, ...opts })); }
    ctrl(id, type, fieldLabel, opts) { return this.add(new Control(this, id, type, { fieldLabel, ...opts })); }
    ds(id, cols) { return this.add(new DataSet(id, cols)); }
    dm(id, cols, values) { return this.add(new DataMap(id, cols, values)); }
    grid(id, ds, cols, opts) { return this.add(new Grid(this, id, ds, cols, opts)); }
  }

  const apps = [];
  window.cpr = {
    core: { Platform: { INSTANCE: { getAllRunningAppInstances: () => apps.slice() } } },
    data: { tabledata: { RowState } },
    events: { CMouseEvent: class { constructor(type) { this.type = type; } } }
  };
  window.NeisMock = { bad: {}, apps, AppInstance, RowState, log, addApp: (a) => { apps.push(a); return a; } };
})();
