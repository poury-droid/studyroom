/* 귤귤 공부방 · 떠다니는 채팅창
 * 오른쪽 메뉴를 접거나 전체화면이면 영상만 보이고, 채팅은 '💬 채팅' 버튼으로 켜고 끄는 작은 창이 돼요.
 * 위쪽 '채팅' 줄을 끌면 옮겨지고, 투명도를 바꿀 수 있어요. 켜 둔 상태·자리·투명도는 이 기기에 기억해요.
 */
(() => {
  'use strict';
  const L = window.studyLayout;
  const $ = (id) => document.getElementById(id);
  const KEY = 'sr:chatpop';
  const EDGE = 8;           // 화면 끝에서 띄우는 거리
  const KEYBOARD_PX = 120;  // 화면이 이만큼 넘게 줄면 폰 자판이 올라온 것으로 봐요
  const DRAG_PX = 4;        // 이보다 적게 움직이면 옮긴 것이 아니에요
  const TIGHT_PX = 240;     // 높이가 이보다 낮으면 이모티콘 줄을 숨겨 대화가 보이게 해요
  const SNAP_GAP = 14;      // 사진 찍는 동안 뜨는 줄이 화면 아래에서 떨어진 거리
  const LEVELS = [{ name: '진하게', alpha: 1 }, { name: '반투명', alpha: 0.6 }, { name: '투명', alpha: 0.1 }];
  const FIRST = { open: false, level: 1, spot: { x: 0, y: 1 } }; // 처음에는 꺼져 있고, 켜면 왼쪽 아래에 나와요
  const box = $('chatBox'), head = box.querySelector('.chat-h'), bar = document.querySelector('.stage-bar');

  function load() {
    try {
      const v = JSON.parse(localStorage.getItem(KEY)) || {};
      const okSpot = !!v.spot && Number.isFinite(v.spot.x) && Number.isFinite(v.spot.y);
      return { open: v.open === true, level: LEVELS[v.level] ? v.level : FIRST.level, spot: okSpot ? v.spot : FIRST.spot };
    } catch (e) { return FIRST; }
  }
  let pref = load(), floating = false, news = 0, drag = null;
  function save(next) {
    pref = { ...pref, ...next };
    try { localStorage.setItem(KEY, JSON.stringify(pref)); } catch (e) { console.warn('chatbox: 기억하지 못했어요', e); }
    render();
  }

  // ---------- 자리 ----------
  // 폰 자판이 올라오면 보이는 만큼만 써서, 입력칸이 자판 뒤에 숨지 않게 해요.
  function area() {
    const v = window.visualViewport;
    const seen = v && v.scale === 1 ? { x: v.offsetLeft, y: v.offsetTop, w: v.width, h: v.height } : { x: 0, y: 0, w: innerWidth, h: innerHeight };
    const keyboard = innerHeight - seen.h > KEYBOARD_PX;
    const buttons = document.body.classList.contains('full') && !keyboard ? bar.offsetHeight + EDGE : 0; // 전체화면 버튼 줄과 사진 찍는 줄은 비켜요
    const snap = $('snapBar').offsetHeight && !keyboard ? $('snapBar').offsetHeight + SNAP_GAP : 0;
    const below = Math.max(buttons, snap);
    return { x: seen.x + EDGE, y: seen.y + EDGE, w: seen.w - EDGE * 2, h: seen.h - EDGE * 2 - below };
  }
  const size = () => ({ x: 0, y: 0, w: box.offsetWidth, h: box.offsetHeight });
  function moveTo(x, y) { box.style.left = x + 'px'; box.style.top = y + 'px'; }
  function place() {
    if (!floating || !pref.open || drag) return;
    const a = area(), log = $('chatLog'), atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < DRAG_PX;
    box.style.maxHeight = a.h + 'px'; box.classList.toggle('tight', a.h < TIGHT_PX); // 자리가 좁으면 대화 부분만 줄어서 입력칸은 늘 보여요
    if (atEnd) toLatest();
    const r = L.fromSpot(pref.spot, size(), a.w, a.h);
    moveTo(a.x + r.x, a.y + r.y);
  }

  // ---------- 보이기 ----------
  function render() {
    const level = LEVELS[pref.level], shown = floating && pref.open;
    if (shown) news = 0;
    box.classList.toggle('float', floating); box.classList.toggle('open', shown);
    box.style.setProperty('--alpha', floating ? level.alpha : 1);
    $('chatAlpha').textContent = level.name;
    $('chatAlpha').setAttribute('aria-label', '채팅창 투명도: ' + level.name + '. 누르면 바뀌어요');
    const word = document.createElement('span'); word.textContent = ' 채팅';
    $('viewChat').hidden = !floating;
    $('viewChat').replaceChildren('💬', word, news ? ' ' + news : '');
    $('viewChat').setAttribute('aria-pressed', String(shown));
    $('viewChat').setAttribute('aria-label', '채팅창 ' + (shown ? '숨기기' : '보기') + (news ? ', 새 채팅 ' + news + '개' : ''));
    $('viewChat').classList.toggle('news', news > 0);
    if (!floating) { box.style.left = box.style.top = box.style.maxHeight = ''; return; }
    place();
  }
  function unfold() { if (box.classList.contains('folded')) $('chatToggle').click(); } // 접어 둔 채팅이면 펴서 보여줘요
  function toLatest() { $('chatLog').scrollTop = $('chatLog').scrollHeight; }
  function show(open) {
    if (open) unfold();
    drag = null; save({ open });
    if (open) toLatest();
  }
  $('viewChat').addEventListener('click', () => show(!pref.open));
  $('chatHide').addEventListener('click', () => show(false));
  $('chatAlpha').addEventListener('click', () => save({ level: (pref.level + 1) % LEVELS.length }));

  // ---------- 끌어서 옮기기 ----------
  head.addEventListener('pointerdown', (e) => {
    if (!floating || e.button || !e.isPrimary || e.target.closest('button')) return;
    drag = { x: e.clientX - box.offsetLeft, y: e.clientY - box.offsetTop, fromX: e.clientX, fromY: e.clientY, moved: false }; head.setPointerCapture(e.pointerId);
  });
  head.addEventListener('pointermove', (e) => {
    if (!drag || (!drag.moved && Math.hypot(e.clientX - drag.fromX, e.clientY - drag.fromY) < DRAG_PX)) return;
    drag = { ...drag, moved: true };
    const a = area(), s = size(), keep = (v, room) => Math.max(0, Math.min(Math.max(0, room), v));
    moveTo(a.x + keep(e.clientX - drag.x - a.x, a.w - s.w), a.y + keep(e.clientY - drag.y - a.y, a.h - s.h));
  });
  function drop() {
    if (!drag) return;
    const { moved } = drag; drag = null;
    if (!moved) { place(); return; }
    const a = area();
    save({ spot: L.toSpot({ ...size(), x: box.offsetLeft - a.x, y: box.offsetTop - a.y }, a.w, a.h) });
  }
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => head.addEventListener(type, drop));

  const watcher = new ResizeObserver(place); // 대화가 늘어 창이 커지거나 사진 찍는 줄이 떠도 다시 자리를 잡아요
  watcher.observe(box); watcher.observe($('snapBar'));
  window.addEventListener('resize', place);
  if (window.visualViewport) { window.visualViewport.addEventListener('resize', place); window.visualViewport.addEventListener('scroll', place); }

  // ---------- 다른 파일이 쓰는 것 ----------
  function float(on) {
    if (floating === on) { place(); return; }
    floating = on; drag = null; news = 0;
    if (on && pref.open) unfold();
    render(); toLatest();
  }
  function notice() { if (floating && !pref.open) { news += 1; render(); } } // 채팅창을 숨긴 동안 온 새 채팅
  window.studyChat = { float, notice };
})();
