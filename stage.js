/* 귤귤 공부방 · 화면 배치
 * 나란히: 모두를 자르지 않고 가장 크게. PC에서는 끌어다 놓으면 자리가 바뀌어요.
 * 크게 보기: 한 사람을 크게, 나머지는 작은 팝업으로. 팝업을 누르면 서로 바뀌고, 끌면 원하는 곳으로 옮겨져요.
 * 전체화면: 영상만 화면 가득. 휴대폰은 처음부터 '전체화면 + 크게 보기'로 열려요.
 * 자리 계산은 layout.js에 있어요.
 */
(() => {
  'use strict';
  const L = window.studyLayout;
  const $ = (id) => document.getElementById(id);
  const DEFAULT_AR = 4 / 3, MIN_AR = 0.4, MAX_AR = 2.6;
  const BELOW = 84;           // 영상 아래 버튼·안내 줄이 같이 보이게 남겨 두는 높이
  const MIN_PART = 0.7;       // 위쪽 메뉴가 길어도 화면 높이의 이만큼은 써요
  const MIN_HEIGHT = 260;
  const DRAG_PX = 6;          // 이보다 적게 움직이면 그냥 누른 것으로 봐요
  const oneColumn = matchMedia('(max-width:900px)');
  const touch = matchMedia('(pointer:coarse)');
  const layoutBox = document.querySelector('.layout'), videos = document.querySelector('.videos');

  const store = {
    get(k, def) { try { const v = localStorage.getItem('sr:' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem('sr:' + k, JSON.stringify(v)); } catch (e) { console.warn('stage: 기억하지 못했어요', e); } }
  };
  const okSpot = (s) => !!s && Number.isFinite(s.x) && Number.isFinite(s.y);
  const savedSpots = store.get('pip', []);

  let tiles = new Map();      // key → { box, video, wide, turn }
  let order = [];             // 놓는 순서
  let view = 'grid', full = false;
  let folded = store.get('fold', false) === true; // 오른쪽 메뉴를 접었는지
  let mainKey = '';           // 크게 볼 사람
  let spots = Array.isArray(savedSpots) ? savedSpots.map((s) => (okSpot(s) ? s : null)) : []; // 팝업별로 옮겨 둔 자리
  let drag = null;
  let seen = { width: 0, height: 0 }; // 마지막으로 잰 화면 크기

  // ---------- 자리 계산에 넣을 값 ----------
  const sideways = (t) => t.turn % 180 !== 0;
  function ratio(t) {
    const { videoWidth: w, videoHeight: h } = t.video;
    const ar = w && h ? (sideways(t) ? h / w : w / h) : DEFAULT_AR;
    return Math.max(MIN_AR, Math.min(MAX_AR, ar));
  }
  // 폰은 스크롤할 때 주소창이 접히면서 높이가 계속 바뀌어요. 그때마다 영상이 들썩이지 않게 폭이 바뀔 때만 다시 재요.
  function screenHeight() {
    if (!touch.matches || seen.width !== innerWidth) seen = { width: innerWidth, height: innerHeight };
    return seen.height;
  }
  function stageHeight() {
    const tall = screenHeight(), top = $('grid').getBoundingClientRect().top + scrollY;
    return Math.max(MIN_HEIGHT, tall * MIN_PART, tall - top - BELOW);
  }
  // 크게 볼 사람. 정하지 않았거나 나갔으면 화면을 공유하는 사람, 그다음 상대방을 크게 봐요.
  function bigKey() {
    if (tiles.has(mainKey)) return mainKey;
    const others = order.filter((k) => k !== 'me');
    return others.find((k) => tiles.get(k).wide) || others[0] || 'me';
  }
  // 전체화면에서는 높이를 다 써서 가운데에 놓고, 팝업도 화면 어디로든 옮길 수 있게 해요.
  function plan(W, H) {
    const middle = (p) => { const height = full ? Math.max(H, p.height) : p.height; return { height, down: (r) => ({ ...r, y: r.y + (height - p.height) / 2 }) }; };
    if (view === 'grid') {
      const p = L.grid(order.map((k) => ({ ar: ratio(tiles.get(k)), wide: tiles.get(k).wide })), W, H), { height, down } = middle(p);
      return { ...p, height, rects: p.rects.map(down) };
    }
    const big = bigKey(), small = order.filter((k) => k !== big);
    const p = L.focus(ratio(tiles.get(big)), small.map((k) => ratio(tiles.get(k))), W, H), { height, down } = middle(p);
    const pips = L.apart(p.pips.map((r, i) => (spots[i] ? L.fromSpot(spots[i], r, W, height) : down(r))), p.pips.map((_, i) => !!spots[i]), W, height - p.cap); // 비킬 때는 큰 화면의 이름표도 가리지 않게
    return { ...p, height, rects: order.map((k) => (k === big ? down(p.main) : pips[small.indexOf(k)])) };
  }

  // ---------- 화면에 놓기 ----------
  const HINT = { grid: '눌러서 크게 보기', main: '누르면 나란히 보기', mini: '누르면 크게 보고, 끌면 옮겨져요' };
  function place(key, rect, cap) {
    const { box } = tiles.get(key);
    const role = view === 'grid' ? 'grid' : key === bigKey() ? 'main' : 'mini';
    box.classList.toggle('main', role === 'main'); box.classList.toggle('mini', role === 'mini');
    box.classList.toggle('tall', role !== 'mini' && cap === L.CAP_TALL);
    box.title = tiles.size > 1 ? HINT[role] : '';
    Object.assign(box.style, { left: rect.x + 'px', top: rect.y + 'px', width: rect.w + 'px', height: rect.h + 'px' });
    box.style.setProperty('--cap', (role === 'mini' ? L.CAP_MINI : cap) + 'px');
  }
  function arrange() {
    const width = layoutBox.clientWidth;
    if (!width || !order.length || drag) return;
    const sideOpen = !oneColumn.matches && !folded;
    const W = full ? $('grid').clientWidth : width - (sideOpen ? L.SIDE + L.SIDE_GAP : 0), H = full ? $('grid').clientHeight : stageHeight();
    const videoOnly = full || (folded && !oneColumn.matches); // 채팅은 켜고 끄는 작은 창으로(chatbox.js)
    const extra = videoOnly ? { chat: 0, twoSide: false } : L.spare(W, plan(W, H).used, sideOpen);
    const p = plan(W - (extra.chat ? extra.chat + L.CHAT_GAP : 0) - (extra.twoSide ? L.SIDE + L.SIDE_GAP : 0), H);
    layoutBox.classList.toggle('two-side', extra.twoSide);
    layoutBox.classList.toggle('no-side', !oneColumn.matches && folded);
    videos.classList.toggle('chat-side', extra.chat > 0);
    window.studyChat.float(videoOnly);
    videos.style.setProperty('--chat', extra.chat + 'px');
    videos.style.setProperty('--stage', p.height + 'px');
    order.forEach((k, i) => place(k, p.rects[i], p.cap));
    $('grid').classList.toggle('solo', tiles.size < 2);
    [$('viewGrid'), $('viewFocus'), $('viewSwap')].forEach((b) => { b.hidden = tiles.size < 2; });
    $('viewFold').hidden = full || oneColumn.matches;
    label();
    $('viewGrid').setAttribute('aria-pressed', String(view === 'grid'));
    $('viewFocus').setAttribute('aria-pressed', String(view === 'focus'));
  }

  // ---------- 보기 바꾸기 ----------
  function setView(next) { view = next; store.set('view', next); arrange(); }
  const swap = (list, a, b) => list.map((k) => (k === a ? b : k === b ? a : k));
  function pick(key) {
    if (tiles.size < 2) return;
    const big = bigKey();
    if (view === 'focus' && key === big) { setView('grid'); return; }
    if (view === 'focus') order = swap(order, big, key); // 크게 보던 사람이 누른 팝업 자리로 들어가요
    mainKey = key; setView('focus');
  }
  $('viewGrid').addEventListener('click', () => setView('grid'));
  $('viewFocus').addEventListener('click', () => setView('focus'));
  $('viewSwap').addEventListener('click', () => {
    if (view === 'focus') { pick(order.find((k) => k !== bigKey())); return; }
    order = [...order.slice(1), order[0]]; arrange();
  });

  $('viewFold').addEventListener('click', () => { folded = !folded; news = 0; store.set('fold', folded); arrange(); });

  // ---------- 숨긴 메뉴에 새 소식 ----------
  let news = 0;
  function label() {
    const count = news ? ' · ' + news : '';
    $('viewFull').textContent = full ? (news ? '메뉴' + count : '☰ 메뉴') : '⛶ 전체화면'; // 숫자가 붙어도 버튼이 한 줄에 들어가게
    $('viewFull').setAttribute('aria-label', full ? '전체화면 끝내고 메뉴 보기' + (news ? ', 새 소식 ' + news + '개' : '') : '전체화면');
    $('viewFold').textContent = folded ? '메뉴 펼치기' + count : '메뉴 접기';
    $('viewFull').classList.toggle('news', full && news > 0); $('viewFold').classList.toggle('news', folded && news > 0);
  }
  function notice() { if (full || (folded && !oneColumn.matches)) { news += 1; label(); } } // 음악 같이 듣기 알림은 메뉴 안에 떠요

  // ---------- 전체화면 ----------
  // 아이폰 사파리처럼 브라우저 전체화면이 없는 곳에서도, 페이지 안에서는 영상만 화면 가득 보여요.
  function setFull(on) {
    full = on; document.body.classList.toggle('full', on);
    news = 0; label();
    const root = document.documentElement;
    if (on && root.requestFullscreen) root.requestFullscreen({ navigationUI: 'hide' }).catch((e) => console.info('stage: 주소창은 그대로 둬요', e.message));
    if (!on && document.fullscreenElement) document.exitFullscreen().catch((e) => console.warn('stage: 전체화면 끝내기', e));
    arrange();
  }
  $('viewFull').addEventListener('click', () => setFull(!full));
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && full) setFull(false); }); // 뒤로 가기나 Esc로 끝낸 경우
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && full && !document.querySelector('dialog[open]')) setFull(false); });
  function start(phone) { // 방에 들어올 때 한 번
    view = store.get('view', phone ? 'focus' : 'grid') === 'focus' ? 'focus' : 'grid';
    if (phone) setFull(true); else arrange();
  }

  // ---------- 끌어서 옮기기 ----------
  function keyAt(x, y, except) {
    return order.find((k) => {
      const r = tiles.get(k).box.getBoundingClientRect();
      return k !== except && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
  }
  function dragStart(key, e) {
    const { box } = tiles.get(key), mini = box.classList.contains('mini');
    if (e.button || !e.isPrimary || tiles.size < 2 || e.target.closest('button')) return;
    if (!mini && (view === 'focus' || e.pointerType !== 'mouse')) return; // 폰에서 영상 위를 밀면 화면이 스크롤돼야 해요
    drag = { key, mini, x: e.clientX, y: e.clientY, left: parseFloat(box.style.left), top: parseFloat(box.style.top), moved: false };
    box.setPointerCapture(e.pointerId);
  }
  function dragMove(key, e) {
    if (!drag || drag.key !== key) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    const { box } = tiles.get(key), area = $('grid');
    drag = { ...drag, moved: true }; box.classList.add('dragging');
    const stay = (v, room) => (drag.mini ? Math.max(0, Math.min(room, v)) : v);
    box.style.left = stay(drag.left + dx, area.clientWidth - box.offsetWidth) + 'px';
    box.style.top = stay(drag.top + dy, area.clientHeight - box.offsetHeight) + 'px';
  }
  function dragEnd(key, e) {
    if (!drag || drag.key !== key) return;
    const { mini, moved } = drag, { box } = tiles.get(key), area = $('grid');
    drag = null; box.classList.remove('dragging');
    if (!moved) { arrange(); return; }
    if (e.type === 'pointerup') {
      box.dataset.dragged = '1'; setTimeout(() => { delete box.dataset.dragged; }, 0); // 놓을 때 생기는 '누름'은 무시해요
      if (mini) {
        const i = order.filter((k) => k !== bigKey()).indexOf(key);
        const spot = L.toSpot({ x: box.offsetLeft, y: box.offsetTop, w: box.offsetWidth, h: box.offsetHeight }, area.clientWidth, area.clientHeight);
        spots = Array.from({ length: Math.max(spots.length, i + 1) }, (_, k) => (k === i ? spot : spots[k] || null));
        store.set('pip', spots);
      } else {
        const over = keyAt(e.clientX, e.clientY, key);
        if (over) order = swap(order, key, over);
      }
    }
    arrange();
  }

  // ---------- app.js가 쓰는 것 ----------
  function add(key, { box, video }) {
    tiles = new Map([...tiles, [key, { box, video, wide: false, turn: 0 }]]); order = [...order, key];
    box.addEventListener('click', () => { if (!box.dataset.dragged) pick(key); });
    box.addEventListener('pointerdown', (e) => dragStart(key, e));
    box.addEventListener('pointermove', (e) => dragMove(key, e));
    box.addEventListener('pointerup', (e) => dragEnd(key, e));
    box.addEventListener('pointercancel', (e) => dragEnd(key, e));
    video.addEventListener('loadedmetadata', arrange);
    video.addEventListener('resize', arrange); // 상대가 폰을 돌리면 영상 비율이 바뀌어요
    arrange();
  }
  function remove(key) {
    if (!tiles.has(key)) return;
    if (drag && drag.key === key) drag = null;
    tiles = new Map([...tiles].filter(([k]) => k !== key)); order = order.filter((k) => k !== key);
    arrange();
  }
  // wide: 화면 공유 중 / turn: 시계 방향으로 돌린 각도(0·90·180·270)
  function set(key, { wide, turn }) {
    const t = tiles.get(key);
    if (!t || (t.wide === wide && t.turn === turn)) return;
    tiles = new Map([...tiles, [key, { ...t, wide, turn }]]);
    t.box.classList.toggle('sharing', wide);
    t.video.dataset.turn = String(turn); // 사진 찍기(snap.js)도 이 값을 보고 보이는 방향대로 저장해요
    arrange();
  }

  const watcher = new ResizeObserver(arrange); watcher.observe(layoutBox); watcher.observe($('grid'));
  window.addEventListener('resize', arrange);
  window.studyStage = { start, add, remove, set, notice };
})();
