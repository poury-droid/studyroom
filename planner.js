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
  // 기본 일정은 암호화된 파일(schedule-data.enc.js)로만 공개돼요. 설정에서 계획 비밀번호로 한 번 열면 이 기기(와 내 계정)에 저장돼요.
  const EMPTY = { events: [], daily: [] };
  let RAW = (() => { try { const v = JSON.parse(localStorage.getItem('sr:baseData') || 'null'); return v && Array.isArray(v.daily) ? v : (window.SCHEDULE || EMPTY); } catch (e) { return window.SCHEDULE || EMPTY; } })();
  const locked = () => !!window.SCHEDULE_ENC && !(RAW.daily && RAW.daily.length);
  async function unlockPlan(pass) {
    const E = window.SCHEDULE_ENC; if (!E) return false;
    const u8 = (b) => Uint8Array.from(atob(b), (ch) => ch.charCodeAt(0));
    try {
      const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pass), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: u8(E.salt), iterations: E.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
      const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: u8(E.iv) }, key, u8(E.data));
      const data = JSON.parse(new TextDecoder().decode(pt));
      if (!data || !Array.isArray(data.daily)) return false;
      RAW = data; localStorage.setItem('sr:baseData', JSON.stringify(data)); store.set('useBase', true); return true;
    } catch (e) { return false; }
  }
  // 기본 일정은 계획 비밀번호로 연 사람만 써요. 다른 사람은 빈 계획에서 시작해서 자기 계획을 만들어요.
  // 기본 일정(schedule-data.js)이 새 버전이면, 오늘부터의 날짜 중 새로 시간을 정해 둔 날은 예전에 저장한 시간표를 새 계획으로 바꿔요.
  function applyDataVersion() {
    const v = RAW.version || ''; if (!v || store.get('dataVer', '') === v) return;
    const t0 = (() => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); })();
    if (useBase()) (RAW.daily || []).forEach((d) => { if (d.d >= t0 && Array.isArray(d.blocks)) { store.del('blocks:' + d.d); store.del('restBak:' + d.d); } });
    store.set('dataVer', v);
  }
  function useBase() { return !!store.get('useBase', false); }
  const S = { get daily() { return useBase() ? (RAW.daily || []) : []; }, get events() { return useBase() ? (RAW.events || []) : []; } };
  const today = () => ymd(new Date());
  const str = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  const uid = () => Math.random().toString(36).slice(2, 9);

  const lifeDefault = () => (useBase() && RAW.life ? RAW.life : '');
  const myLife = () => store.get('life', '') || lifeDefault();

  // ---------- 기본 계획 → 시간표 ----------
  function basePlan(date) {
    const o = store.get('over:' + date, null); // 이전 버전에서 AI가 바꾼 계획
    const d = S.daily.find((x) => x.d === date);
    if (o && typeof o === 'object') return Object.assign({ voca: d ? d.voca : '' }, o);
    return d ? { type: d.type, a: d.a, b: d.b, toeic: d.toeic, extra: d.extra, voca: d.voca } : null;
  }
  const B = (start, end, task, x) => Object.assign({ id: uid(), start, end, task, done: false, goal: 0, unit: '쪽', range: '', book: '', amount: 0 }, x || {});
  const UNITS = ['쪽', '문제', '회', 'Day', '강', '세트'];
  const num = (v, max) => { const n = Math.floor(+v); return Number.isFinite(n) && n > 0 ? Math.min(n, max || 9999) : 0; };

  // ---------- 교재 진도 ----------
  const books = () => store.get('books', []);
  const saveBooks = (b) => store.set('books', b);
  function bookName(id) { const b = books().find((x) => x.id === id); return b ? b.name : ''; }
  function moveBook(id, delta) {
    if (!id || !delta) return;
    const list = books(); const b = list.find((x) => x.id === id); if (!b) return;
    b.cur = Math.max(0, Math.min(b.total, (b.cur || 0) + delta)); saveBooks(list); renderBooks();
  }
  function renderBooks() {
    const ul = $('books'); if (!ul) return; ul.textContent = '';
    const list = books();
    if (!list.length) ul.append(el('li', 'hint', '교재를 추가하면 쪽수 진도가 쌓여요. 시간표에서 기록한 쪽수가 자동으로 더해져요.'));
    list.forEach((b) => {
      const li = el('li');
      const top = el('div', 'bk-top'); top.append(el('b', null, b.name));
      const cur = el('input'); cur.type = 'number'; cur.min = '0'; cur.max = String(b.total); cur.value = String(b.cur || 0); cur.className = 'bk-cur'; cur.setAttribute('aria-label', b.name + ' 지금 쪽');
      cur.addEventListener('change', () => { const l = books(); const x = l.find((y) => y.id === b.id); if (x) { x.cur = Math.max(0, Math.min(x.total, Math.floor(+cur.value) || 0)); saveBooks(l); renderBooks(); } });
      const tot = el('span', 'num', '/ ' + b.total + '쪽');
      const del = el('button', 'del', '×'); del.type = 'button'; del.setAttribute('aria-label', '삭제');
      del.addEventListener('click', () => { saveBooks(books().filter((y) => y.id !== b.id)); renderBooks(); fillBookSelect(); });
      top.append(cur, tot, del);
      const pct = Math.round((b.cur || 0) / b.total * 100);
      const bar = el('div', 'bt-prog big'); const i = el('i'); i.style.width = pct + '%'; bar.append(i);
      li.append(top, bar, el('small', null, pct + '% · 남은 ' + Math.max(0, b.total - (b.cur || 0)) + '쪽'));
      ul.append(li);
    });
  }
  function fillBookSelect() {
    const sel = $('bBook'); if (!sel) return; const v = sel.value; sel.textContent = '';
    const o0 = el('option', null, '없음'); o0.value = ''; sel.append(o0);
    books().forEach((b) => { const o = el('option', null, b.name); o.value = b.id; sel.append(o); });
    sel.value = v;
  }
  $('bookForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = str($('bkName').value, 40), total = num($('bkTotal').value, 99999);
    if (!name || !total) return;
    const list = books(); list.push({ id: 'k' + uid(), name, total, cur: Math.min(total, Math.floor(+$('bkCur').value) || 0) }); saveBooks(list);
    e.target.reset(); renderBooks(); fillBookSelect();
  });
  function defaultBlocks(date) {
    const r = defaultBlocks0(date); r.blocks.forEach((b, i) => { b.id = 'd' + date.replace(/-/g, '') + '_' + i; }); return r;
  }
  function defaultBlocks0(date) {
    const raw = S.daily.find((x) => x.d === date);
    if (raw && Array.isArray(raw.blocks) && !store.get('over:' + date, null)) { // 시간을 직접 정해 둔 날
      return { type: raw.type, blocks: raw.blocks.filter((b) => Array.isArray(b) && b.length >= 3).map((b) => B(String(b[0]), String(b[1]), String(b[2]).slice(0, 60), b[3] && typeof b[3] === 'object' ? { goal: num(b[3].goal), unit: UNITS.includes(b[3].unit) ? b[3].unit : '문제' } : undefined)) };
    }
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
  const amtMode = () => store.get('amtMode', true) !== false; // 시간보다 '한 양'으로 하루를 봐요
  function renderDay() {
    const t = today(), isToday = viewDate === t;
    const day = getDay(viewDate);
    const AM = amtMode();
    $('modeBtn').textContent = AM ? '⏰ 시간표로 보기' : '📋 공부한 양으로 보기';
    $('addBlkBtn').textContent = AM ? '+ 할 일 추가' : '+ 시간 추가';
    const work = day.blocks.filter((b) => !isRoutine(b));
    const doneN = work.filter((b) => b.done).length;
    $('amtSummary').hidden = !AM || !work.length;
    $('amtSummary').textContent = '오늘 할 양 ' + doneN + ' / ' + work.length + ' 끝' + (work.length && doneN === work.length ? ' 🎉 다 했어요!' : '');
    $('dayLabel').textContent = md(viewDate) + (isToday ? ' 오늘' : '');
    $('dayNoteLine').textContent = [typeName[day.type] || '', day.note || ''].filter(Boolean).join(' · ');
    $('delayBox').hidden = !isToday || AM;
    const restBak = store.get('restBak:' + viewDate, null);
    $('restBtn').hidden = !isToday;
    if (!$('restBtn').dataset.armed) $('restBtn').textContent = restBak ? '쉬기 취소' : '오늘은 쉬기';
    const ol = $('blocks'); ol.textContent = '';
    if (!day.blocks.length) ol.append(el('li', 'hint', useBase() ? '이날은 시간표가 없어요. "+ 시간 추가"나 AI 도우미로 만들어 보세요.' : '아직 내 시간표가 없어요. "+ 시간 추가"로 직접 넣거나, AI 도우미의 "이번 주 시간표 새로 짜기"를 눌러 보세요.'));
    const n = nowMin();
    day.blocks.forEach((b, idx) => {
      const s = toMin(b.start), e = toMin(b.end);
      const cur = !AM && isToday && n >= s && n < e, past = AM ? viewDate < t : (isToday && n >= e);
      const li = el('li', 'blk' + (cur ? ' now' : '') + (past && !b.done ? ' late' : '') + (b.done ? ' done' : ''));
      const time = AM ? el('div', 'bt-time num', String(idx + 1)) : el('div', 'bt-time num', b.start); if (!AM) time.append(el('small', null, b.end));
      const body = el('div', 'bt-body'); body.append(el('div', 'bt-task', b.task));
      if (cur) {
        const bar = el('div', 'bt-prog'); const i = el('i'); i.style.width = Math.round((n - s) / Math.max(1, e - s) * 100) + '%'; bar.append(i);
        body.append(el('small', 'bt-now', '지금 · ' + (e - n) + '분 남음'), bar);
      } else if (past && !b.done && !b.carried) body.append(el('small', 'bt-late', '아직 못 했어요'));
      if (b.range || b.book) body.append(el('small', 'bt-meta', [bookName(b.book), b.range].filter(Boolean).join(' · ')));
      if (b.from) body.append(el('small', 'bt-meta', md(b.from) + '에서 밀려 온 일'));
      if (b.carried && !b.done) { li.classList.add('moved'); body.append(el('small', 'bt-meta', '→ ' + (b.carried === 'memo' ? '할 일 메모' : md(b.carried)) + '로 옮김')); }
      if (b.goal) {
        const row = el('div', 'amt');
        const inp = el('input'); inp.type = 'number'; inp.min = '0'; inp.max = '9999'; inp.inputMode = 'numeric'; inp.value = b.amount ? String(b.amount) : ''; inp.placeholder = '0';
        inp.setAttribute('aria-label', b.task + ' 한 분량');
        inp.addEventListener('change', () => {
          const d2 = getDay(viewDate); const x = d2.blocks.find((y) => y.id === b.id); if (!x) return;
          const v = Math.max(0, Math.min(9999, Math.floor(+inp.value) || 0));
          if (x.book && x.unit === '쪽') moveBook(x.book, v - (x.amount || 0));
          const before = x.amount || 0; x.amount = v; if (x.goal && v >= x.goal) x.done = true;
          if (v > before) window.dispatchEvent(new CustomEvent('amount-add', { detail: { id: viewDate + ':' + x.id, n: v - before, unit: x.unit, task: x.task } }));
          saveDay(viewDate, d2); renderDay(); renderLog();
        });
        const pct = Math.min(100, Math.round((b.amount || 0) / b.goal * 100));
        const bar = el('span', 'amt-bar'); const fi = el('i'); fi.style.width = pct + '%'; bar.append(fi);
        row.append(el('span', null, '한 만큼'), inp, el('span', 'num', '/ ' + b.goal + b.unit), bar);
        if (AM) [1, 5].forEach((k) => { const pb = el('button', 'chip', '+' + k); pb.type = 'button'; pb.addEventListener('click', () => { inp.value = String((Math.floor(+inp.value) || 0) + k); inp.dispatchEvent(new Event('change')); }); row.append(pb); });
        body.append(row);
      }
      const cb = el('input'); cb.type = 'checkbox'; cb.checked = !!b.done; cb.setAttribute('aria-label', b.task + ' 완료');
      cb.addEventListener('change', () => { const d2 = getDay(viewDate); const x = d2.blocks.find((y) => y.id === b.id); if (x) { x.done = cb.checked; saveDay(viewDate, d2); if (x.done) window.dispatchEvent(new CustomEvent('block-done', { detail: { id: viewDate + ':' + x.id } })); } renderDay(); renderLog(); });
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
    const n = nowMin(); const bl = getDay(today()).blocks; const cur = amtMode() ? bl.find((b) => !b.done && !isRoutine(b) && !b.carried) : bl.find((b) => n >= toMin(b.start) && n < toMin(b.end));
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
    fillBookSelect();
    $('bGoal').value = b && b.goal ? String(b.goal) : '';
    $('bUnit').value = b && UNITS.includes(b.unit) ? b.unit : '쪽';
    $('bBook').value = b && b.book ? b.book : '';
    $('bRange').value = b ? (b.range || '') : '';
    if (amtMode() && !b) { // 양 모드: 시간은 맨 뒤에 알아서 붙여요
      const last = getDay(viewDate).blocks.reduce((m, x) => Math.max(m, toMin(x.end) || 0), 0);
      const st = Math.min(Math.max(last, 19 * 60 + 10), 23 * 60); $('bStart').value = hm(st); $('bEnd').value = hm(Math.min(st + 50, 23 * 60 + 59));
    }
    $('bTimes').hidden = amtMode();
    $('bDel').hidden = !b; $('blkForm').hidden = false; $('bTask').focus();
  }
  $('addBlkBtn').addEventListener('click', () => openForm(null));
  // 게임 모드에서 오늘의 10문제를 다 풀면 시간표의 '오늘의 10문제'도 채워요
  window.addEventListener('quiz-done', (e) => {
    const t = today(); const d = getDay(t); const x = d.blocks.find((b) => /오늘의 10문제/.test(b.task) && !b.done);
    if (!x) return; x.amount = Math.max(x.amount || 0, (e.detail && e.detail.n) || 10); x.done = true; saveDay(t, d); renderDay(); renderLog();
  });
  $('modeBtn').addEventListener('click', () => { store.set('amtMode', !amtMode()); renderDay(); });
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
    const extra = { goal: num($('bGoal').value), unit: UNITS.includes($('bUnit').value) ? $('bUnit').value : '쪽', book: $('bBook').value || '', range: str($('bRange').value, 40) };
    if (x) Object.assign(x, { start: s, end: en, task }, extra); else d.blocks.push(B(s, en, task, extra));
    saveDay(viewDate, d); $('blkForm').hidden = true; renderDay();
  });
  $('dayPrev').addEventListener('click', () => { viewDate = addDays(viewDate, -1); $('blkForm').hidden = true; renderDay(); });
  $('dayNext').addEventListener('click', () => { viewDate = addDays(viewDate, 1); $('blkForm').hidden = true; renderDay(); });
  $('dayLabel').addEventListener('click', () => { viewDate = today(); renderDay(); });
  $('resetDay').addEventListener('click', () => { store.del('blocks:' + viewDate); store.del('over:' + viewDate); renderDay(); });

  // ---------- 밀린 일 자동 분배 ----------
  // 공부할 수 있는 시간대(하루 중 분). 평일 저녁 19:10~23:00, 토요일 09~12시·13~18시. 일요일·쉬는 날·시험일은 비워 둬요.
  const WINDOWS = { 0: [], 1: [[1150, 1380]], 2: [[1150, 1380]], 3: [[1150, 1380]], 4: [[1150, 1380]], 5: [[1150, 1380]], 6: [[540, 720], [780, 1080]] };
  const isRoutine = (b) => /스쿼트|노랭이|출근길|점심/.test(b.task); // 매일 하는 습관은 옮기지 않아요
  // 못 한 일은 먼저 '쉬는 날'(일요일·쉬는 날)의 10~12시, 14~17시에 몰아서 해요.
  // 시험 전날, 노는 날로 정해 둔 날(catchup:false)은 비워 둬요.
  const CATCH = [[600, 720], [840, 1020]];
  function isCatchDay(date) {
    const raw = (S.daily || []).find((x) => x.d === date);
    if (raw && raw.catchup === false) return false;
    if (getDay(addDays(date, 1)).type === 'e') return false;
    const day = getDay(date);
    return day.type === 'r' || (P(date).getDay() === 0 && day.type !== 'e');
  }
  function freeGaps(date, fromMin, mode) {
    const day = getDay(date);
    if (mode === 'rest') {
      if (!isCatchDay(date)) return [];
      const busy = day.blocks.map((b) => [toMin(b.start), toMin(b.end)]).sort((a, b) => a[0] - b[0]);
      const gaps = [];
      CATCH.forEach(([ws, we]) => {
        let s = Math.max(ws, fromMin || 0);
        busy.forEach(([bs, be]) => { if (be <= s || bs >= we) return; if (bs > s) gaps.push([s, Math.min(bs, we)]); s = Math.max(s, be); });
        if (we > s) gaps.push([s, we]);
      });
      return gaps.filter(([a, b]) => b - a >= 20);
    }
    if (day.type === 'r' || day.type === 'e') return [];
    const busy = day.blocks.map((b) => [toMin(b.start), toMin(b.end)]).sort((a, b) => a[0] - b[0]);
    const gaps = [];
    (WINDOWS[P(date).getDay()] || []).forEach(([ws, we]) => {
      let s = Math.max(ws, fromMin || 0);
      busy.forEach(([bs, be]) => { if (be <= s || bs >= we) return; if (bs > s) gaps.push([s, Math.min(bs, we)]); s = Math.max(s, be); });
      if (we > s) gaps.push([s, we]);
    });
    return gaps.filter(([a, b]) => b - a >= 20);
  }
  // 블록 하나를 startDate부터 빈 시간에 넣어요. 길면 나눠서 넣고, 2주 안에 자리가 없으면 할 일 메모로 보내요.
  function placeBlock(b, startDate, origin) {
    const left = b.goal ? Math.max(0, b.goal - (b.amount || 0)) : 0;
    let dur = Math.max(30, toMin(b.end) - toMin(b.start));
    if (b.goal && b.amount) dur = Math.max(30, Math.round(dur * left / b.goal));
    const base = b.task.replace(/^↪\s*/, '').replace(/\s*\(이어서\)$/, '');
    const where = []; let first = true;
    for (const mode of ['rest', 'normal']) for (let i = 0; i < 14 && dur > 0; i++) { // 쉬는 날 먼저, 자리가 없으면 평일 빈 시간
      const date = addDays(startDate, i);
      const from = date === today() ? Math.ceil((nowMin() + 5) / 10) * 10 : 0;
      for (const [gs, ge] of freeGaps(date, from, mode)) {
        if (dur <= 0) break;
        const len = Math.min(dur, ge - gs);
        const day = getDay(date);
        day.blocks.push(B(hm(gs), hm(gs + len), ('↪ ' + base + (first ? '' : ' (이어서)')).slice(0, 60),
          { goal: first ? left : 0, unit: b.unit, range: b.range, book: b.book, from: origin }));
        saveDay(date, day); where.push(date); dur -= len; first = false;
        if (dur < 15) dur = 0; // 15분도 안 남으면 따로 쪼개지 않아요
      }
    }
    if (dur > 0) {
      const todos = store.get('todos', []);
      todos.push({ text: ('[밀림 ' + md(origin) + '] ' + base + (left ? ' (' + left + b.unit + ' 남음)' : '')).slice(0, 80), done: false });
      store.set('todos', todos); where.push('memo');
    }
    return where;
  }
  function carryList(list, origin, startDate) {
    const day = getDay(origin), dates = new Set();
    list.forEach((b) => {
      const where = placeBlock(b, startDate, origin);
      const x = day.blocks.find((y) => y.id === b.id); if (x) x.carried = where[0] || 'memo';
      where.forEach((w) => dates.add(w));
    });
    saveDay(origin, day);
    return [...dates];
  }
  const whereText = (ds) => ds.map((d) => d === 'memo' ? '할 일 메모' : (d === today() ? '오늘' : md(d))).join(', ');
  // 앱을 열 때 하루 한 번, 지난 7일 중 기록이 있는 날의 못 끝낸 일을 오늘부터 빈 시간에 넣어요.
  function autoCarry() {
    const t = today();
    if (store.get('carryChecked', '') === t) return '';
    let n = 0; const dates = new Set();
    for (let i = 7; i >= 1; i--) {
      const d = addDays(t, -i);
      if (!store.get('blocks:' + d, null)) continue; // 앱을 쓰기 전 날짜는 건드리지 않아요
      if (RAW.carryFrom && d < RAW.carryFrom) continue; // 계획을 새로 짠 날 이전의 밀린 일은 새 계획에 이미 들어 있어요
      const due = getDay(d).blocks.filter((b) => !b.done && !b.carried && !isRoutine(b));
      if (!due.length) continue;
      carryList(due, d, t).forEach((x) => dates.add(x)); n += due.length;
    }
    store.set('carryChecked', t);
    return n ? '지난 날 못 끝낸 ' + n + '개를 ' + whereText([...dates]) + '(쉬는 날 먼저)에 넣어 뒀어요. 시간표에 ↪ 표시로 보여요.' : '';
  }
  $('carryBtn').addEventListener('click', () => {
    const t = today(), n = nowMin();
    const due = getDay(t).blocks.filter((b) => !b.done && !b.carried && !isRoutine(b) && (amtMode() || toMin(b.end) <= n));
    if (!due.length) { $('aiMsg').textContent = '지금까지 못 한 일이 없어요. 잘하고 있어요! 🍊'; return; }
    const ds = carryList(due, t, t);
    renderDay(); renderTodos();
    $('aiMsg').textContent = '못 한 ' + due.length + '개를 ' + whereText(ds) + '에 옮겼어요. 쉬는 날 오전·오후에 먼저 넣어요.';
  });

  // 오늘은 쉬기: 못 끝낸 일을 내일부터 빈 시간에 나눠 넣고, 오늘은 쉬는 날로 바꿔요. 다시 누르면 되돌려요.
  $('restBtn').addEventListener('click', () => {
    const t = today(), bk = store.get('restBak:' + t, null);
    if (bk) {
      store.set('blocks:' + t, bk.day); store.set('todos', bk.todos); store.del('restBak:' + t);
      Object.entries(bk.others || {}).forEach(([d, v]) => { if (v) store.set('blocks:' + d, v); else store.del('blocks:' + d); });
      renderDay(); renderTodos(); renderLog(); $('aiMsg').textContent = '쉬기를 취소하고 원래 시간표로 돌렸어요.'; return;
    }
    const btn = $('restBtn');
    if (!btn.dataset.armed) { // 실수로 누르지 않게 한 번 더 확인해요
      btn.dataset.armed = '1'; btn.textContent = '정말 쉴까요? 한 번 더 누르기';
      setTimeout(() => { delete btn.dataset.armed; renderDay(); }, 4000); return;
    }
    delete btn.dataset.armed;
    const d = getDay(t);
    const backup = { day: JSON.parse(JSON.stringify(d)), todos: store.get('todos', []) };
    const keep = d.blocks.filter((b) => b.done || /스쿼트/.test(b.task));
    const moved = d.blocks.filter((b) => !b.done && !/스쿼트/.test(b.task) && !/출근길|점심/.test(b.task));
    backup.others = {};
    for (let i = 1; i <= 14; i++) { const dd = addDays(t, i); backup.others[dd] = store.get('blocks:' + dd, null); }
    saveDay(t, { type: 'r', note: '오늘은 쉬어요 🍊', blocks: keep });
    const dates = new Set();
    moved.forEach((b) => placeBlock(b, addDays(t, 1), t).forEach((x) => dates.add(x)));
    store.set('restBak:' + t, backup);
    renderDay(); renderTodos(); renderLog();
    $('aiMsg').textContent = moved.length ? '오늘은 푹 쉬어요! 못 한 ' + moved.length + '개는 ' + whereText([...dates]) + ' 빈 시간에 나눠 넣었어요.' : '오늘은 푹 쉬어요!';
  });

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
    const al = $('amtList'); al.textContent = '';
    st.blocks.filter((b) => b.goal || b.amount).forEach((b) => {
      const li = el('li'); li.append(el('span', 'bk', b.task), el('span', 'num' + (b.amount >= b.goal && b.goal ? ' ok' : ''), (b.amount || 0) + ' / ' + (b.goal || '-') + b.unit)); al.append(li);
    });
    logDirty = false;
  }
  $('dayNote').value = store.get('note:' + today(), '');
  $('dayNote').addEventListener('input', () => store.set('note:' + today(), str($('dayNote').value, 120)));

  // ---------- 설정 ----------
  const dlg = $('settings');
  $('openSettings').addEventListener('click', () => {
    $('sTitle').value = (window.studyRoom && window.studyRoom.title()) || '';
    $('sKey').value = keyGet('apiKey');
    $('sGemKey').value = keyGet('gemKey');
    $('sApprove').checked = store.get('approveJoin', true);
    $('sPin').value = ''; $('sPin').placeholder = window.studyLock && window.studyLock.hasPin() ? '설정됨 · 바꾸려면 새 PIN, 끄려면 0 입력' : '예: 2580 (비우면 잠금 없음)';
    $('lockPlanBtn').textContent = '이 기기에서 내 계획 지우기 (다시 열려면 비밀번호)';
    $('sRemember').checked = store.get('rememberKeys', true);
    $('sProvider').value = provider();
    showProviderBox();
    $('sModel').value = store.get('model', 'claude-sonnet-5-5');
    $('sLife').value = myLife();
    $('sBase').checked = useBase();
    $('sBaseRow').hidden = !(RAW.daily && RAW.daily.length); $('sPlanMsg').textContent = '';
    $('usageLine').textContent = usageText();
    if (dlg.showModal) dlg.showModal(); else dlg.setAttribute('open', '');
  });
  $('setForm').addEventListener('submit', (e) => {
    if (!(e.submitter && e.submitter.value === 'save')) return;
    store.set('approveJoin', $('sApprove').checked);
    const pin = $('sPin').value.trim();
    if (pin && window.studyLock) { if (pin === '0') window.studyLock.setPin(''); else window.studyLock.setPin(pin).then((ok) => { if (!ok) $('aiMsg').textContent = 'PIN은 숫자 4~8자리로 정해 주세요.'; else $('aiMsg').textContent = '앱 잠금 PIN을 정했어요. 다음에 앱을 열 때부터 물어봐요.'; }); }
    store.set('rememberKeys', $('sRemember').checked);
    keySet('apiKey', str($('sKey').value, 300));
    keySet('gemKey', str($('sGemKey').value, 200));
    store.set('provider', $('sProvider').value);
    store.set('model', $('sModel').value);
    store.set('useBase', $('sBase').checked);
    store.set('life', str($('sLife').value, 800));
    renderAll();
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

  // ---------- API 키 보관: '기억하기'를 끄면 창을 닫을 때 지워지는 곳(sessionStorage)에만 둬요 ----------
  function keyGet(k) {
    const v = store.get(k, ''); if (v) return v;
    try { return JSON.parse(sessionStorage.getItem('sr:' + k) || '""') || ''; } catch (e) { return ''; }
  }
  function keySet(k, v) {
    if (store.get('rememberKeys', true)) { store.set(k, v); try { sessionStorage.removeItem('sr:' + k); } catch (e) {} }
    else { store.del(k); try { if (v) sessionStorage.setItem('sr:' + k, JSON.stringify(v)); else sessionStorage.removeItem('sr:' + k); } catch (e) {} }
  }

  // ---------- AI 제공자 (Gemini 무료 등급 / Claude) ----------
  const provider = () => store.get('provider', '') || (keyGet('apiKey') && !keyGet('gemKey') ? 'claude' : 'gemini');
  function showProviderBox() { const g = $('sProvider').value === 'gemini'; $('gemBox').hidden = !g; $('claudeBox').hidden = g; }
  $('sProvider').addEventListener('change', showProviderBox);
  // Gemini 모델 이름은 자주 바뀌어서, 내 키로 쓸 수 있는 모델 목록에서 최신 Flash 모델을 골라요.
  async function pickGeminiModel(key) {
    const cached = store.get('gemModel', ''); if (cached) return cached;
    let pick = 'gemini-flash-latest';
    try {
      const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': key } });
      if (r.ok) {
        const j = await r.json();
        const ver = (n) => { const m = /gemini-(\d+(?:\.\d+)?)/.exec(n); return m ? parseFloat(m[1]) : 0; };
        const cands = (j.models || []).map((m) => ({ id: String(m.name || '').replace(/^models\//, ''), ok: (m.supportedGenerationMethods || []).includes('generateContent') }))
          .filter((m) => m.ok && /^gemini-[\d.]+-flash/.test(m.id) && !/image|tts|audio|live|embed|thinking|exp/.test(m.id));
        cands.sort((a, b) => (ver(b.id) - ver(a.id)) || ((/lite/.test(a.id) ? 1 : 0) - (/lite/.test(b.id) ? 1 : 0)) || ((/preview/.test(a.id) ? 1 : 0) - (/preview/.test(b.id) ? 1 : 0)));
        if (cands.length) pick = cands[0].id;
      }
    } catch (e) {}
    store.set('gemModel', pick);
    return pick;
  }
  const SYSTEM = '너는 한국 취업·시험 준비생의 일정·공부 계획 비서야. 생활 패턴과 시험 일정을 지키면서 현실적인 시간 단위 계획을 짜고, 요청한 JSON 형식만 출력해.';
  async function callGemini(key, prompt, sys) {
    const model = await pickGeminiModel(key);
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: sys || SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 8192, temperature: sys ? 0.7 : 0.4 } })
    });
    if (!res.ok) {
      if (res.status === 404) store.del('gemModel'); // 모델이 없어졌으면 다음에 다시 골라요
      const m = { 400: 'Gemini API 키를 확인해 주세요.', 403: 'Gemini API 키를 확인해 주세요.', 404: 'Gemini 모델을 새로 고를게요. 한 번 더 보내 주세요.', 429: 'Gemini 무료 사용 한도를 넘었어요. 잠시 뒤나 내일 다시 써 주세요.', 503: 'Gemini가 바빠요. 잠시 뒤 다시 보내 주세요.' };
      throw new Error(m[res.status] || ('요청 실패 (' + res.status + ')'));
    }
    const data = await res.json();
    return ((data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || []).map((x) => x.text || '').join('\n');
  }

  // 게임 모드 퀴즈 등에서 쓰는 공용 AI 호출 (JSON 답을 돌려줘요)
  window.studyAI = {
    hasKey: () => !!(provider() === 'gemini' ? keyGet('gemKey') : keyGet('apiKey')),
    async ask(prompt, sys) {
      const prov = provider(); const key = prov === 'gemini' ? keyGet('gemKey') : keyGet('apiKey');
      if (!key) throw new Error('설정에서 AI 키(Gemini 무료)를 넣으면 문제를 만들어 줘요.');
      if (prov === 'gemini') return callGemini(key, prompt, sys);
      const res = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
        body: JSON.stringify({ model: store.get('model', 'claude-sonnet-5-5'), max_tokens: 4000, system: sys, messages: [{ role: 'user', content: prompt }] })
      });
      if (!res.ok) throw new Error(res.status === 401 ? 'API 키가 맞지 않아요.' : res.status === 429 ? '요청이 많아요. 잠시 뒤 다시 해 주세요.' : '요청 실패 (' + res.status + ')');
      const data = await res.json(); addUsage(store.get('model', 'claude-sonnet-5-5'), data.usage);
      return (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    }
  };

  // ---------- AI 일정 도우미 ----------
  let draft = null;
  function buildPrompt(request) {
    const t = today(), st = todayStats();
    const days = [];
    for (let i = 0; i <= 7; i++) {
      const d = addDays(t, i), day = getDay(d);
      days.push({ date: d, weekday: DAY[P(d).getDay()], type: day.type || '', blocks: day.blocks.map((b) => Object.assign({ start: b.start, end: b.end, task: b.task, done: !!b.done }, b.goal ? { goal: b.goal, unit: b.unit, amount_done: b.amount || 0 } : {}, b.book ? { book: bookName(b.book) } : {}, b.range ? { range: b.range } : {})) });
    }
    const ctx = {
      now: t + ' ' + hm(nowMin()) + ' (' + DAY[P(t).getDay()] + ')',
      life_pattern: myLife(),
      today_study_minutes_by_subject: Object.fromEntries(Object.entries(st.log).map(([k, v]) => [k, Math.round(v / 60)])),
      today_total_minutes: Math.round(st.total / 60), today_pomodoros: st.pomos,
      today_note: store.get('note:' + t, ''),
      books_progress: books().map((b) => ({ book: b.name, current_page: b.cur || 0, total_pages: b.total })),
      untimed_todos: store.get('todos', []).filter((x) => !x.done).map((x) => x.text),
      events_next_60_days: upcomingEvents(60).map((e) => ({ date: e.d, end: e.e || undefined, time: e.time || undefined, what: e.w, org: e.o || undefined })),
      timetable_today_to_7_days: days
    };
    return '사용자 요청: ' + request + '\n\n현재 상황(JSON):\n' + JSON.stringify(ctx) + `

규칙:
- 요청에 맞게 필요한 날짜의 시간표만 다시 짜. 바꿀 필요 없는 날은 넣지 마.
- 오늘을 고칠 땐 지금 시각 이전 블록은 그대로 두고, 지금 이후 블록만 넣어.
- 생활 패턴을 지켜: 생활 패턴에 적힌 일·수업 시간에는 공부 블록을 넣지 말고, 잠자는 시간을 침범하지 마(따로 없으면 23:30 전에 마무리). 생활 패턴에 적힌 쉬는 날은 쉬게 해(요청하면 예외).
- 밀리거나 못 한 일(done:false)은 중요도와 시험 날짜를 따져 뒤로 나눠 넣어. 하루에 몰아넣지 마.
- 새 일정(면접, 시험, 약속 등)이 생기면 new_events에 넣고, 그 시간과 이동 시간을 피해서 시간표를 짜.
- 시험·마감·면접 날짜는 절대 옮기지 마. 시험 전날은 가볍게.
- 블록 하나는 10~150분, 할 일은 교재나 과목 이름을 넣어 40자 이내 한국어로 구체적으로. 생활 패턴에 매일 하는 운동·습관이 있으면 매일 유지.
- 시간표가 비어 있으면 생활 패턴과 일정만 보고 처음부터 짜.
- 공부 블록에는 가능하면 goal(숫자)과 unit(쪽|문제|회|Day|강|세트)을 넣어 분량을 정해. 교재 진도(books_progress)가 있으면 book에 교재 이름을, range에 'p.시작~끝'을 넣어.
- 분량은 오늘 실제로 한 양(amount_done)과 걸린 시간을 보고 속도를 계산해서 현실적으로 정해. 목표보다 덜 했으면 남은 분량을 뒤로 넘겨.
- 반드시 아래 JSON만 출력해. 설명 문장이나 코드블록 표시 없이.
{"reply":"무엇을 어떻게 바꿨는지 2~3문장","days":[{"date":"YYYY-MM-DD","type":"s|w|r|e","note":"이날 바뀐 이유 20자 이내","blocks":[{"start":"HH:MM","end":"HH:MM","task":"","goal":0,"unit":"쪽","book":"","range":""}]}],"new_events":[{"date":"YYYY-MM-DD","time":"HH:MM","what":"","org":""}]}`;
  }
  function parseDraft(text) {
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('형식');
    const j = JSON.parse(text.slice(a, b + 1));
    const t = today(), max = addDays(t, 30), isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    const days = (Array.isArray(j.days) ? j.days : []).filter((d) => d && isDate(d.date) && d.date >= t && d.date <= max).slice(0, 14).map((d) => ({
      date: d.date, type: ['s', 'w', 'r', 'e'].includes(d.type) ? d.type : '', note: str(d.note, 40),
      blocks: (Array.isArray(d.blocks) ? d.blocks : []).map((x) => ({ start: str(x && x.start, 5), end: str(x && x.end, 5), task: str(x && x.task, 60), goal: num(x && x.goal), unit: UNITS.includes(x && x.unit) ? x.unit : '쪽', book: str(x && x.book, 40), range: str(x && x.range, 40) }))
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
      d.blocks.forEach((x) => li.append(el('span', null, x.start + '~' + x.end + '  ' + x.task + (x.goal ? ' (' + x.goal + x.unit + (x.range ? ', ' + x.range : '') + ')' : ''))));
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
      const bookId = (nm) => { const b = books().find((k) => k.name === nm); return b ? b.id : ''; };
      let blocks = d.blocks.map((x) => B(x.start, x.end, x.task, { goal: x.goal, unit: x.unit, range: x.range, book: bookId(x.book) }));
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
    const prov = provider();
    const key = prov === 'gemini' ? keyGet('gemKey') : keyGet('apiKey');
    if (!key) { $('aiMsg').textContent = prov === 'gemini' ? '먼저 설정에서 Gemini API 키를 넣어 주세요(무료로 받을 수 있어요).' : '먼저 설정에서 Claude API 키를 넣어 주세요.'; $('openSettings').click(); return; }
    if (!myLife()) { $('aiMsg').textContent = '먼저 설정의 "내 생활 패턴"에 공부할 수 있는 시간, 일하는 시간, 쉬는 날, 준비하는 시험을 적어 주세요.'; $('openSettings').click(); return; }
    const btn = $('aiBtn'); btn.disabled = true; btn.textContent = '귤귤이가 시간표 짜는 중…'; $('aiMsg').textContent = '';
    try {
      let text = '', cost = '';
      if (prov === 'gemini') {
        text = await callGemini(key, buildPrompt(request)); cost = 'Gemini 무료 등급';
      } else {
        const res = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
          body: JSON.stringify({ model: store.get('model', 'claude-sonnet-5-5'), max_tokens: 6000, system: SYSTEM, messages: [{ role: 'user', content: buildPrompt(request) }] })
        });
        if (!res.ok) {
          const m = { 401: 'API 키가 맞지 않아요. 설정에서 다시 확인해 주세요.', 403: '이 API 키로는 사용할 수 없어요.', 429: '요청이 많아요. 잠시 뒤 다시 보내 주세요.', 529: 'Claude가 바빠요. 잠시 뒤 다시 보내 주세요.' };
          throw new Error(m[res.status] || ('요청 실패 (' + res.status + ')'));
        }
        const data = await res.json();
        const usd = addUsage(store.get('model', 'claude-sonnet-5-5'), data.usage);
        text = (data.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
        cost = '이번 요청 약 ' + Math.max(1, Math.round(usd * 1450)) + '원';
      }
      try { draft = parseDraft(text); } catch (e) { throw new Error('AI 답을 시간표로 읽지 못했어요. 한 번 더 보내 주세요.'); }
      renderDraft(); $('aiMsg').textContent = '미리보기를 확인하고 마음에 들면 "이대로 바꾸기"를 눌러요. (' + cost + ')';
    } catch (e) {
      $('aiMsg').textContent = e && e.message && !/fetch/i.test(e.message) ? e.message : '인터넷 연결을 확인해 주세요.';
    } finally { btn.disabled = false; btn.textContent = 'AI에게 보내기'; }
  }
  $('aiForm').addEventListener('submit', (e) => { e.preventDefault(); const q = str($('aiIn').value, 400); if (!q) { $('aiIn').focus(); return; } askAI(q); });
  $('aiPresets').addEventListener('click', (e) => { const b = e.target.closest('[data-q]'); if (!b) return; $('aiIn').value = b.dataset.q; askAI(b.dataset.q); });

  // ---------- 내 계획 잠금 해제 ----------
  function showUnlock() {
    const E = window.SCHEDULE_ENC; const stale = useBase() && E && E.ver && RAW.version && RAW.version < E.ver;
    $('unlockBox').hidden = !(useBase() && (locked() || stale));
    if (stale) $('unlockBox').querySelector('p').textContent = '🍊 새 계획이 올라왔어요. 계획 비밀번호를 한 번 더 넣으면 바뀌어요.';
  }
  $('unlockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = $('unlockIn').value; if (!pw) return;
    $('unlockMsg').textContent = '여는 중…';
    if (await unlockPlan(pw)) { $('unlockIn').value = ''; $('unlockMsg').textContent = ''; store.del('dataVer'); applyDataVersion(); renderAll(); $('aiMsg').textContent = '내 계획을 열었어요. 이 기기에서는 다음부터 비밀번호 없이 보여요. 🍊'; }
    else $('unlockMsg').textContent = '비밀번호가 맞지 않아요.';
  });
  $('sPlanBtn').addEventListener('click', async () => {
    const pw = $('sPlanPw').value; if (!pw) return;
    $('sPlanMsg').textContent = '여는 중…';
    if (await unlockPlan(pw)) { $('sPlanPw').value = ''; $('sPlanMsg').textContent = '내 계획을 불러왔어요 🍊'; $('sBase').checked = true; store.del('dataVer'); applyDataVersion(); renderAll(); }
    else $('sPlanMsg').textContent = '비밀번호가 맞지 않아요.';
  });
  $('lockPlanBtn').addEventListener('click', () => {
    localStorage.removeItem('sr:baseData'); RAW = window.SCHEDULE || EMPTY; store.set('useBase', false); renderAll();
    $('lockPlanBtn').textContent = '이 기기에서 지웠어요';
  });

  // ---------- 시작 ----------
  function renderAll() {
    renderDay(); renderTodos(); renderUpcoming(); renderLog(); renderBooks(); fillBookSelect(); showUnlock();
    const link = $('baseLink'); if (link) link.hidden = !useBase();
  }
  window.addEventListener('room-joined', () => { viewDate = today(); applyDataVersion(); const m = autoCarry(); renderAll(); if (m) $('aiMsg').textContent = m; });
  window.addEventListener('data-synced', () => {
    try { const v = JSON.parse(localStorage.getItem('sr:baseData') || 'null'); if (v && Array.isArray(v.daily)) RAW = v; } catch (e) {} $('dayNote').value = store.get('note:' + today(), ''); if ($('blkForm').hidden) renderAll(); });
  renderAll();
  if (store.get('aiBackup', null)) showUndo();
  let dayNow = today();
  setInterval(() => {
    if (today() !== dayNow) { if (viewDate === dayNow) viewDate = today(); dayNow = today(); const m = autoCarry(); if (m) $('aiMsg').textContent = m; $('dayNote').value = store.get('note:' + dayNow, ''); renderUpcoming(); }
    if ($('blkForm').hidden && !$('blocks').contains(document.activeElement)) renderDay();
    if (logDirty) renderLog();
  }, 30000);
})();

// 앱 설치(홈 화면에 추가)용 서비스 워커
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => { navigator.serviceWorker.register('sw.js').catch(() => {}); });
}
