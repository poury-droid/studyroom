/* 시간표 + 일정 관리 + 공부 기록 + AI 일정 도우미
 * - 기본 계획: js/schedule-data.js 의 일일 계획을 생활 패턴 시간에 맞춰 시간표로 바꿔 보여줘요.
 * - 내가 고친 시간표(sr:blocks:<날짜>), 추가한 일정, 공부 기록은 이 기기 브라우저에 저장돼요.
 * - AI 도우미: 설정의 Claude API 키로 브라우저에서 바로 Claude를 불러요. 키는 이 기기에만 저장돼요.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const P = (s) => { const [a, b, c] = String(s).split('-').map(Number); return new Date(a, b - 1, c); };
  const addDays = (s, n) => { const d = P(s); d.setDate(d.getDate() + n); return ymd(d); };
  const DAY = ['일', '월', '화', '수', '목', '금', '토'];
  const md = (s) => { const d = P(s); return (d.getMonth() + 1) + '/' + d.getDate() + '(' + DAY[d.getDay()] + ')'; };
  const toMin = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || '')); return m ? (+m[1]) * 60 + (+m[2]) : NaN; };
  const hm = (m) => pad(Math.floor(m / 60) % 24) + ':' + pad(m % 60);
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const store = {
    get(k, def) { try { const v = localStorage.getItem('sr:' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem('sr:' + k, JSON.stringify(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem('sr:' + k); } catch (e) {} }
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const S = window.SCHEDULE || { events: [], daily: [] };
  const today = () => ymd(new Date());
  const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const uid = () => Math.random().toString(36).slice(2, 9);

  const DEFAULT_LIFE = '평일 08:30~17:30 인턴 근무(출근길 08:00~08:30, 점심 12:30~13:00에 단어). 저녁 7시 집 도착. 평일 19:00 스쿼트, 19:10~20:30 1부, 20:40~22:00 2부, 22:00~22:30 토익 30분, 23:30 전에 마무리. 토요일만 공부(09:00~11:00, 13:30~15:30)하고 일요일은 쉼. 교재: NCS 독끝 기본서, 해커스 봉투모의고사, 공기업 기출문제집(모의고사형), 토익 기출문제집 4, 해커스 노랭이 단어장.';

  // ---------- 기본 계획 → 시간표 ----------
  function basePlan(date) {
    const o = store.get('over:' + date, null); // 이전 버전에서 AI가 바꾼 계획
    const d = S.daily.find((x) => x.d === date);
    if (o && typeof o === 'object') return Object.assign({ voca: d ? d.voca : '' }, o);
    return d ? { type: d.type, a: d.a, b: d.b, toeic: d.toeic, extra: d.extra, voca: d.voca } : null;
  }
  const B = (start, end, task) => ({ id: uid(), start, end, task, done: false });
  function defaultBlocks(date) {
    const p = basePlan(date);
    const squat = B('19:00', '19:10', '스쿼트 15개 × 3세트');
    if (!p) return { type: '', blocks: [] };
    const out = [];
    if (p.type === 's') {
      if (p.voca) { out.push(B('08:00', '08:30', '출근길 노랭이 ' + p.voca)); out.push(B('12:30', '13:00', '점심 노랭이 ' + p.voca + ' 셀프 테스트')); }
      out.push(squat);
      if (p.a) out.push(B('19:10', '20:30', p.a));
      if (p.b) out.push(B('20:40', '22:00', p.b));
      if (p.toeic) out.push(B('22:00', '22:30', '토익: ' + p.toeic));
      if (p.extra) out.push(p.toeic ? B('22:30', '23:00', p.extra) : B('22:00', '22:30', p.extra));
    } else if (p.type === 'w') {
      if (p.a) out.push(B('09:00', '11:00', p.a.replace(/^오전:\s*/, '')));
      if (p.voca) out.push(B('11:00', '11:30', '노랭이 ' + p.voca));
      if (p.b) out.push(B('13:30', '15:30', p.b.replace(/^오후:\s*/, '')));
      out.push(squat);
    } else if (p.type === 'e') {
      if (p.a) out.push(B('09:00', '12:00', p.a));
      out.push(squat);
      if (p.b) out.push(B('20:00', '21:00', p.b));
    } else {
      out.push(squat);
      if (p.b) out.push(B('20:00', '20:10', p.b));
    }
    return { type: p.type, blocks: out };
  }
  function getDay(date) {
    const saved = store.get('blocks:' + date, null);
    if (saved && Array.isArray(saved.blocks)) return saved;
    return defaultBlocks(date);
  }
  function saveDay(date, day) {
    day.blocks.sort((x, y) => toMin(x.start) - toMin(y.start));
    store.set('blocks:' + date, { type: day.type || '', blocks: day.blocks, note: day.note || '' });
  }
  const typeName = { s: '평일', w: '공부하는 날', r: '쉬는 날', e: '시험' };

  // ---------- 시간표 화면 ----------
  let viewDate = today();
  let editing = null;
  function renderDay() {
    const t = today(), isToday = viewDate === t;
    const day = getDay(viewDate);
    $('dayLabel').textContent = md(viewDate) + (isToday ? ' 오늘' : '');
    $('dayNoteLine').textContent = [typeName[day.type] || '', day.note || ''].filter(Boolean).join(' · ');
    $('delayBox').hidden = !isToday;
    const ol = $('blocks'); ol.textContent = '';
    if (!day.blocks.length) ol.append(el('li', 'hint', '이날은 시간표가 없어요. "+ 시간 추가"나 AI 도우미로 만들어 보세요.'));
    const n = nowMin();
    day.blocks.forEach((b) => {
      const s = toMin(b.start), e = toMin(b.end);
      const cur = isToday && n >= s && n < e, past = isToday && n >= e;
      const li = el('li', 'blk' + (cur ? ' now' : '') + (past && !b.done ? ' late' : '') + (b.done ? ' done' : ''));
      const time = el('div', 'bt-time num', b.start); time.append(el('small', null, b.end));
      const body = el('div', 'bt-body'); body.append(el('div', 'bt-task', b.task));
      if (cur) {
        const bar = el('div', 'bt-prog'); const i = el('i'); i.style.width = Math.round((n - s) / Math.max(1, e - s) * 100) + '%'; bar.append(i);
        body.append(el('small', 'bt-now', '지금 · ' + (e - n) + '분 남음'), bar);
      } else if (past && !b.done) body.append(el('small', 'bt-late', '아직 못 했어요'));
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!b.done; cb.setAttribute('aria-label', b.task + ' 완료');
      cb.addEventListener('change', () => { const d2 = getDay(viewDate); const x = d2.blocks.find((y) => y.id === b.id); if (x) { x.done = cb.checked; saveDay(viewDate, d2); } renderDay(); renderLog(); });
      const ed = el('button', 'del', '✎'); ed.type = 'button'; ed.setAttribute('aria-label', '고치기');
      ed.addEventListener('click', () => openForm(b));
      li.append(time, body, cb, ed); ol.append(li);
    });
    syncStatus();
  }
  // 지금 시간 블록을 타이머의 '지금 하는 공부'에 자동으로 넣어요(비어 있거나 자동으로 넣은 값일 때만).
  let autoStatus = '';
  function syncStatus() {
    if (viewDate !== today()) return;
    const n = nowMin(); const cur = getDay(today()).blocks.find((b) => n >= toMin(b.start) && n < toMin(b.end));
    const inp = $('statusIn'); if (!inp) return;
    if (cur && (!inp.value || inp.value === autoStatus) && inp.value !== cur.task.slice(0, 30)) { autoStatus = cur.task.slice(0, 30); inp.value = autoStatus; inp.dispatchEvent(new Event('input')); }
  }
  function openForm(b) {
    editing = b ? b.id : null;
    $('bId').value = editing || '';
    const r = Math.ceil(nowMin() / 10) * 10;
    $('bStart').value = b ? b.start : hm(Math.min(r, 23 * 60));
    $('bEnd').value = b ? b.end : hm(Math.min(r + 60, 23 * 60 + 59));
    $('bTask').value = b ? b.task : '';
    $('bDel').hidden = !b; $('blkForm').hidden = false; $('bTask').focus();
  }
  $('addBlkBtn').addEventListener('click', () => openForm(null));
  $('bCancel').addEventListener('click', () => { $('blkForm').hidden = true; });
  $('bDel').addEventListener('click', () => {
    const d = getDay(viewDate); d.blocks = d.blocks.filter((x) => x.id !== editing); saveDay(viewDate, d);
    $('blkForm').hidden = true; renderDay();
  });
  $('blkForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const s = $('bStart').value, en = $('bEnd').value, task = str($('bTask').value, 60);
    if (!task || !(toMin(en) > toMin(s))) { $('aiMsg').textContent = task ? '끝나는 시간이 시작보다 늦어야 해요.' : '할 일을 적어 주세요.'; return; }
    const d = getDay(viewDate);
    const x = editing && d.blocks.find((y) => y.id === editing);
    if (x) Object.assign(x, { start: s, end: en, task }); else d.blocks.push(B(s, en, task));
    saveDay(viewDate, d); $('blkForm').hidden = true; renderDay();
  });
  $('dayPrev').addEventListener('click', () => { viewDate = addDays(viewDate, -1); $('blkForm').hidden = true; renderDay(); });
  $('dayNext').addEventListener('click', () => { viewDate = addDays(viewDate, 1); $('blkForm').hidden = true; renderDay(); });
  $('dayLabel').addEventListener('click', () => { viewDate = today(); renderDay(); });
  $('resetDay').addEventListener('click', () => { store.del('blocks:' + viewDate); store.del('over:' + viewDate); renderDay(); });
  // 밀렸어요: 지금 이후 아직 안 끝낸 블록을 통째로 미뤄요.
  document.querySelectorAll('[data-delay]').forEach((btn) => btn.addEventListener('click', () => {
    const mins = +btn.dataset.delay, n = nowMin(), d = getDay(today());
    let moved = 0, over = false;
    d.blocks.forEach((b) => {
      if (b.done || toMin(b.end) <= n) return;
      const s = toMin(b.start) + mins, e = toMin(b.end) + mins;
      if (e > 23 * 60 + 59) over = true;
      b.start = hm(Math.min(s, 23 * 60 + 50)); b.end = hm(Math.min(e, 23 * 60 + 59)); moved++;
    });
    saveDay(today(), d); renderDay();
    $('aiMsg').textContent = moved ? (mins + '분씩 미뤘어요.' + (over ? ' 자정을 넘는 일이 생겨서, AI에게 "오늘 남은 시간 다시"를 부탁해 보세요.' : '')) : '미룰 일정이 없어요.';
  }));

  // ---------- 시간 안 정한 할 일 ----------
  function renderTodos() {
    const list = store.get('todos', []);
    const ul = $('todos'); ul.textContent = '';
    list.forEach((t, i) => {
      const li = el('li'); const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!t.done;
      const tx = el('div', 'tx', t.text); const del = el('button', 'del', '×'); del.setAttribute('aria-label', '삭제'); del.type = 'button';
      li.classList.toggle('done', !!t.done);
      cb.addEventListener('change', () => { list[i].done = cb.checked; store.set('todos', list); renderTodos(); });
      del.addEventListener('click', () => { list.splice(i, 1); store.set('todos', list); renderTodos(); });
      li.append(cb, tx, del); ul.append(li);
    });
  }
  $('todoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const v = str($('todoIn').value, 60); if (!v) return;
    const list = store.get('todos', []); list.push({ text: v, done: false }); store.set('todos', list);
    $('todoIn').value = ''; renderTodos();
  });

  // ---------- 내 일정 ----------
  function allEvents() {
    const hidden = store.get('hiddenEv', []);
    const base = S.events.map((e) => Object.assign({ id: 'b:' + e.d + ':' + e.w }, e));
    const mine = store.get('events', []).map((e) => Object.assign({ mine: true }, e));
    return base.concat(mine).filter((e) => !hidden.includes(e.id)).sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  }
  function upcomingEvents(days) {
    const t = today(), until = addDays(t, days);
    return allEvents().filter((e) => (e.e || e.d) >= t && e.d <= until);
  }
  function addEvent(d, w, o, time) {
    const list = store.get('events', []);
    list.push({ id: 'm:' + Date.now().toString(36) + uid(), d, w: str(w, 60), o: str(o, 60), time: str(time, 5), k: 'go' });
    store.set('events', list);
  }
  function renderUpcoming() {
    const list = upcomingEvents(400).slice(0, 8);
    const ul = $('upcoming'); ul.textContent = '';
    if (!list.length) { ul.append(el('li', 'hint', '남은 일정이 없어요.')); return; }
    const t0 = P(today());
    list.forEach((e) => {
      const n = Math.round((P(e.d) - t0) / 864e5);
      const li = el('li');
      const dd = el('div', 'dd num' + (n <= 3 ? ' soon' : ''), n <= 0 ? (e.e ? '진행 중' : 'D-DAY') : 'D-' + n);
      const tx = el('div', null, e.w); tx.append(el('small', null, (e.o ? e.o + ' · ' : '') + md(e.d) + (e.time ? ' ' + e.time : '')));
      const del = el('button', 'del', '×'); del.type = 'button'; del.setAttribute('aria-label', e.mine ? '삭제' : '숨기기');
      del.addEventListener('click', () => {
        if (e.mine) store.set('events', store.get('events', []).filter((x) => x.id !== e.id));
        else { const h = store.get('hiddenEv', []); h.push(e.id); store.set('hiddenEv', h); }
        renderUpcoming();
      });
      li.append(dd, tx, del); ul.append(li);
    });
  }
  $('evForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const d = $('evD').value, w = str($('evW').value, 60);
    if (!d || !w) return;
    addEvent(d, w, $('evO').value, ''); e.target.reset(); renderUpcoming();
  });

  // ---------- 공부 기록 ----------
  let logDirty = false;
  window.addEventListener('study-focus', (e) => {
    const sec = +(e.detail && e.detail.sec) || 0; if (sec <= 0 || sec > 120) return;
    const subj = str(e.detail.subject, 30) || '기타';
    const k = 'log:' + today(); const log = store.get(k, {});
    log[subj] = (log[subj] || 0) + sec; store.set(k, log); logDirty = true;
  });
  function todayStats() {
    const key = today(), log = store.get('log:' + key, {});
    return { log, total: Object.values(log).reduce((a, b) => a + b, 0), pomos: store.get('pomo:' + key, 0) || 0, blocks: getDay(key).blocks };
  }
  function renderLog() {
    const st = todayStats();
    const m = Math.round(st.total / 60);
    const done = st.blocks.filter((x) => x.done).length;
    $('logSummary').textContent = '집중 ' + (m >= 60 ? Math.floor(m / 60) + '시간 ' + (m % 60) + '분' : m + '분') + ' · 뽀모도로 ' + st.pomos + '회 · 시간표 ' + done + '/' + st.blocks.length + ' 완료';
    const ul = $('logBars'); ul.textContent = '';
    const entries = Object.entries(st.log).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const max = entries.length ? entries[0][1] : 1;
    if (!entries.length) ul.append(el('li', 'hint', '타이머를 켜면 지금 시간표의 과목으로 시간이 쌓여요.'));
    entries.forEach(([k, v]) => {
      const li = el('li'); li.append(el('span', 'bk', k));
      const bar = el('span', 'bt'); const fill = el('i'); fill.style.width = Math.max(4, Math.round(v / max * 100)) + '%'; bar.append(fill);
      li.append(bar, el('span', 'bv num', Math.round(v / 60) + '분')); ul.append(li);
    });
    logDirty = false;
  }
  $('dayNote').value = store.get('note:' + today(), '');
  $('dayNote').addEventListener('input', () => store.set('note:' + today(), str($('dayNote').value, 120)));

  // ---------- 설정 ----------
  const dlg = $('settings');
  $('openSettings').addEventListener('click', () => {
    $('sTitle').value = (window.studyRoom && window.studyRoom.title()) || '';
    $('sKey').value = store.get('apiKey', '');
    $('sModel').value = store.get('model', 'claude-sonnet-5-5');
    $('sLife').value = store.get('life', DEFAULT_LIFE);
    $('usageLine').textContent = usageText();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  });
  $('setForm').addEventListener('submit', (e) => {
    if (!(e.submitter && e.submitter.value === 'save')) return;
    store.set('apiKey', str($('sKey').value, 300));
    store.set('model', $('sModel').value);
    store.set('life', str($('sLife').value, 800) || DEFAULT_LIFE);
    const t = str($('sTitle').value, 30);
    if (t && window.studyRoom && t !== window.studyRoom.title()) window.dispatchEvent(new CustomEvent('room-title-change', { detail: t }));
  });

  // ---------- 사용료 계산 (2026년 12월 기준 정가, 달러/100만 토큰) ----------
  const PRICE = { 'claude-sonnet-5-5': [2, 10], 'claude-haiku-5-5': [0.1, 0.5], 'claude-opus-5-5': [4, 20] };
  function addUsage(model, u) {
    if (!u) return 0;
    const pr = PRICE[model] || PRICE['claude-sonnet-5-5'];
    const usd = ((+u.input_tokens || 0) * pr[0] + (+u.output_tokens || 0) * pr[1]) / 1e6;
    const k = 'usage:' + today().slice(0, 7); const cur = store.get(k, { calls: 0, usd: 0 });
    cur.calls++; cur.usd += usd; store.set(k, cur);
    return usd;
  }
  function usageText() {
    const cur = store.get('usage:' + today().slice(0, 7), { calls: 0, usd: 0 });
    return '이번 달 AI 사용: ' + cur.calls + '번 · 약 $' + cur.usd.toFixed(2) + ' (약 ' + Math.round(cur.usd * 1450).toLocaleString() + '원, 추정치)';
  }

  // ---------- AI 일정 도우미 ----------
  let draft = null;
  function buildPrompt(request) {
    const t = today(), st = todayStats();
    const days = [];
    for (let i = 0; i <= 7; i++) {
      const d = addDays(t, i), day = getDay(d);
      days.push({ date: d, weekday: DAY[P(d).getDay()], type: day.type || '', blocks: day.blocks.map((b) => ({ start: b.start, end: b.end, task: b.task, done: !!b.done })) });
    }
    const ctx = {
      now: t + ' ' + hm(nowMin()) + ' (' + DAY[P(t).getDay()] + ')',
      life_pattern: store.get('life', DEFAULT_LIFE),
      today_study_minutes_by_subject: Object.fromEntries(Object.entries(st.log).map(([k, v]) => [k, Math.round(v / 60)])),
      today_total_minutes: Math.round(st.total / 60), today_pomodoros: st.pomos,
      today_note: store.get('note:' + t, ''),
      untimed_todos: store.get('todos', []).filter((x) => !x.done).map((x) => x.text),
      events_next_60_days: upcomingEvents(60).map((e) => ({ date: e.d, end: e.e || undefined, time: e.time || undefined, what: e.w, org: e.o || undefined })),
      timetable_today_to_7_days: days
    };
    return '사용자 요청: ' + request + '\n\n현재 상황(JSON):\n' + JSON.stringify(ctx) + `

규칙:
- 요청에 맞게 필요한 날짜의 시간표만 다시 짜. 바꿀 필요 없는 날은 넣지 마.
- 오늘을 고칠 땐 지금 시각 이전 블록은 그대로 두고, 지금 이후 블록만 넣어.
- 생활 패턴을 지켜: 평일 근무 시간(08:30~17:30)에는 공부 블록을 넣지 말고, 23:30 이후로 넘기지 마. 일요일은 쉬는 날이야(요청하면 예외).
- 밀리거나 못 한 일(done:false)은 중요도와 시험 날짜를 따져 뒤로 나눠 넣어. 하루에 몰아넣지 마.
- 새 일정(면접, 시험, 약속 등)이 생기면 new_events에 넣고, 그 시간과 이동 시간을 피해서 시간표를 짜.
- 시험·마감·면접 날짜는 절대 옮기지 마. 시험 전날은 가볍게.
- 블록 하나는 10~150분, 할 일은 교재 이름을 넣어 40자 이내 한국어로 구체적으로. 스쿼트 19:00~19:10은 매일 유지.
- 반드시 아래 JSON만 출력해. 설명 문장이나 코드블록 표시 없이.
{"reply":"무엇을 어떻게 바꿨는지 2~3문장","days":[{"date":"YYYY-MM-DD","type":"s|w|r|e","note":"이날 바뀐 이유 20자 이내","blocks":[{"start":"HH:MM","end":"HH:MM","task":""}]}],"new_events":[{"date":"YYYY-MM-DD","time":"HH:MM","what":"","org":""}]}`;
  }
  function parseDraft(text) {
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('형식');
    const j = JSON.parse(text.slice(a, b + 1));
    const t = today(), max = addDays(t, 30), isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    const days = (Array.isArray(j.days) ? j.days : []).filter((d) => d && isDate(d.date) && d.date >= t && d.date <= max).slice(0, 14).map((d) => ({
      date: d.date, type: ['s', 'w', 'r', 'e'].includes(d.type) ? d.type : '', note: str(d.note, 40),
      blocks: (Array.isArray(d.blocks) ? d.blocks : []).map((x) => ({ start: str(x && x.start, 5), end: str(x && x.end, 5), task: str(x && x.task, 60) }))
        .filter((x) => x.task && toMin(x.end) > toMin(x.start) && toMin(x.start) >= 0 && toMin(x.end) <= 24 * 60).slice(0, 24)
    }));
    const evs = (Array.isArray(j.new_events) ? j.new_events : []).filter((e) => e && isDate(e.date) && str(e.what, 60)).slice(0, 10)
      .map((e) => ({ date: e.date, time: /^\d{2}:\d{2}$/.test(e.time || '') ? e.time : '', what: str(e.what, 60), org: str(e.org, 60) }));
    if (!days.length && !evs.length) throw new Error('형식');
    return { reply: str(j.reply, 500), days, evs };
  }
  function renderDraft() {
    const box = $('aiResult'); box.textContent = '';
    if (!draft) { box.hidden = true; return; }
    box.append(el('p', 'ai-sum', draft.reply || '시간표를 다시 짰어요.'));
    if (draft.evs.length) {
      const ev = el('div', 'ai-ev'); ev.append(el('b', null, '새 일정'));
      draft.evs.forEach((e) => ev.append(el('span', null, md(e.date) + (e.time ? ' ' + e.time : '') + ' · ' + e.what + (e.org ? ' (' + e.org + ')' : ''))));
      box.append(ev);
    }
    const ul = el('ul', 'ai-days');
    draft.days.forEach((d) => {
      const li = el('li'); li.append(el('b', 'num', md(d.date) + (d.type ? ' · ' + typeName[d.type] : '') + (d.note ? ' · ' + d.note : '')));
      d.blocks.forEach((x) => li.append(el('span', null, x.start + '~' + x.end + '  ' + x.task)));
      if (!d.blocks.length) li.append(el('span', null, '(시간표 비움)'));
      ul.append(li);
    });
    box.append(ul);
    const row = el('div', 'ai-btns');
    const ok = el('button', 'btn primary', '이대로 바꾸기'); ok.type = 'button';
    const no = el('button', 'btn', '취소'); no.type = 'button';
    ok.addEventListener('click', applyDraft);
    no.addEventListener('click', () => { draft = null; renderDraft(); $('aiMsg').textContent = ''; });
    row.append(ok, no); box.append(row); box.hidden = false;
  }
  function applyDraft() {
    const t = today(), n = nowMin();
    const backup = { days: {}, events: store.get('events', []) };
    draft.days.forEach((d) => {
      backup.days[d.date] = store.get('blocks:' + d.date, null);
      const old = getDay(d.date);
      let blocks = d.blocks.map((x) => B(x.start, x.end, x.task));
      if (d.date === t) { // 오늘은 이미 지난 블록을 지켜요
        const kept = old.blocks.filter((b) => toMin(b.end) <= n);
        blocks = kept.concat(blocks.filter((b) => toMin(b.end) > n));
      }
      saveDay(d.date, { type: d.type || old.type, note: d.note, blocks });
    });
    draft.evs.forEach((e) => addEvent(e.date, e.what, e.org, e.time));
    store.set('aiBackup', backup);
    draft = null; renderDraft(); renderDay(); renderUpcoming(); renderLog();
    $('aiMsg').textContent = '시간표를 바꿨어요. '; showUndo();
  }
  function showUndo() {
    const bk = store.get('aiBackup', null); if (!bk) return;
    const b = el('button', 'chip', '방금 바꾼 것 되돌리기'); b.type = 'button';
    b.addEventListener('click', () => {
      Object.entries(bk.days || {}).forEach(([d, v]) => { if (v) store.set('blocks:' + d, v); else store.del('blocks:' + d); });
      store.set('events', Array.isArray(bk.events) ? bk.events : []); store.del('aiBackup');
      renderDay(); renderUpcoming(); $('aiMsg').textContent = '되돌렸어요.';
    });
    $('aiMsg').append(b);
  }
  async function askAI(request) {
    const key = store.get('apiKey', '');
    if (!key) { $('aiMsg').textContent = '먼저 설정에서 Claude API 키를 넣어 주세요.'; $('openSettings').click(); return; }
    const btn = $('aiBtn'); btn.disabled = true; btn.textContent = '귤귤이가 시간표 짜는 중…'; $('aiMsg').textContent = '';
    try {
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({
          model: store.get('model', 'claude-sonnet-5-5'), max_tokens: 6000,
          system: '너는 한국 공기업 행정직 취업 준비생의 일정·공부 계획 비서야. 생활 패턴과 시험 일정을 지키면서 현실적인 시간 단위 계획을 짜고, 요청한 JSON 형식만 출력해.',
          messages: [{ role: 'user', content: buildPrompt(request) }]
        })
      });
      if (!res.ok) {
        const m = { 401: 'API 키가 맞지 않아요. 설정에서 다시 확인해 주세요.', 403: '이 API 키로는 사용할 수 없어요.', 429: '요청이 많아요. 잠시 뒤 다시 보내 주세요.', 529: 'Claude가 바빠요. 잠시 뒤 다시 보내 주세요.' };
        throw new Error(m[res.status] || ('요청 실패 (' + res.status + ')'));
      }
      const data = await res.json();
      const usd = addUsage(store.get('model', 'claude-sonnet-5-5'), data.usage);
      const text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
      try { draft = parseDraft(text); } catch (e) { throw new Error('AI 답을 시간표로 읽지 못했어요. 한 번 더 보내 주세요.'); }
      renderDraft(); $('aiMsg').textContent = '미리보기를 확인하고 마음에 들면 "이대로 바꾸기"를 눌러요. (이번 요청 약 ' + Math.max(1, Math.round(usd * 1450)) + '원)';
    } catch (e) {
      $('aiMsg').textContent = e && e.message && !/fetch/i.test(e.message) ? e.message : '인터넷 연결을 확인해 주세요.';
    } finally { btn.disabled = false; btn.textContent = 'AI에게 보내기'; }
  }
  $('aiForm').addEventListener('submit', (e) => { e.preventDefault(); const q = str($('aiIn').value, 400); if (!q) { $('aiIn').focus(); return; } askAI(q); });
  $('aiPresets').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (!b) return; $('aiIn').value = b.dataset.q; askAI(b.dataset.q); });

  // ---------- 시작 ----------
  renderDay(); renderTodos(); renderUpcoming(); renderLog();
  if (store.get('aiBackup', null)) showUndo();
  let dayNow = today();
  setInterval(() => {
    if (today() !== dayNow) { if (viewDate === dayNow) viewDate = today(); dayNow = today(); $('dayNote').value = store.get('note:' + dayNow, ''); renderUpcoming(); }
    if ($('blkForm').hidden) renderDay();
    if (logDirty) renderLog();
  }, 30000);
})();

// 앱 설치(홈 화면에 추가)용 서비스 워커
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
