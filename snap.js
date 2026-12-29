// 귤귤 공부방 · 사진 찍기
// '찍기'를 누르면 모두의 화면에 카운트다운이 먼저 보이고, 그다음부터는 누를 때마다 바로 한 장씩 찍혀요.
// 한 사람 화면 한 컷을 받은 영상 크기 그대로 저장해요. 사진은 찍은 사람 기기에만 있고 어디에도 올리지 않아요.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const COUNT_SEC = 3;
  const IDLE_MS = 20000;        // 이만큼 안 찍으면 촬영이 저절로 끝나요
  const MAX_MS = 120000;        // 한 번 시작하면 길어도 2분. 찍던 사람의 브라우저가 갑자기 꺼져도 알림이 남지 않아요
  const JPEG_QUALITY = 0.95;
  const SAVE_GAP_MS = 300;      // 여러 장을 한꺼번에 내려받으면 브라우저가 빠뜨릴 수 있어 조금씩 띄워요
  const URL_KEEP_MS = 60000;    // 닫은 직후에도 내려받기가 끝날 수 있게 잠깐 남겨 둬요
  const RW = { mode: 'readwrite' };
  const canPickFolder = typeof window.showDirectoryPicker === 'function'; // 크롬·엣지만 돼요

  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pad = (n, width) => String(n).padStart(width || 2, '0');
  const say = (text) => { $('netMsg').textContent = text; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function button(cls, text, onClick) { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', onClick); return b; }

  // ---------- 저장 방법 ----------
  // collect: 모아서 한 번에 / download: 찍을 때마다 내려받기 / folder: 찍을 때마다 내가 고른 폴더에
  // 폴더는 localStorage에 넣을 수 없어서 이 기기의 IndexedDB에 기억해요.
  let pref = { mode: 'collect', dir: null };
  function db(access, work) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open('studyroom-snap', 1);
      open.onupgradeneeded = () => open.result.createObjectStore('pref');
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction('pref', access); const req = work(tx.objectStore('pref'));
        tx.oncomplete = () => { open.result.close(); resolve(req.result); };
        tx.onabort = () => { open.result.close(); reject(tx.error); };
      };
    });
  }
  function renderPref() {
    document.querySelectorAll('#snapSet [data-mode]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === pref.mode)));
    $('snapSetMsg').textContent = {
      collect: '\'끝내기\'를 누르면 찍은 사진을 한 번에 저장해요.',
      download: '누를 때마다 브라우저의 다운로드 폴더에 저장돼요.',
      folder: pref.dir ? '누를 때마다 \'' + pref.dir.name + '\' 폴더에 저장돼요. 다시 누르면 폴더를 바꿔요.' : ''
    }[pref.mode] + (canPickFolder ? '' : ' 폴더 지정은 크롬·엣지에서 돼요.');
  }
  function setPref(next) {
    pref = next; renderPref();
    db('readwrite', (s) => s.put(next, 'pref')).catch((e) => console.warn('snap: 저장 방법을 기억하지 못했어요', e));
  }
  async function pickFolder(msg) {
    try { return await window.showDirectoryPicker({ id: 'studyroom-photo', mode: 'readwrite', startIn: 'pictures' }); }
    catch (e) {
      if (e.name !== 'AbortError') { console.error('snap: 폴더 고르기', e); msg.textContent = '폴더를 열지 못했어요. 다른 폴더를 골라 주세요.'; }
      return null;
    }
  }
  async function ready() { // 다시 접속하면 브라우저가 폴더를 써도 되는지 한 번 더 물어볼 수 있어요
    if (pref.mode !== 'folder') return;
    try { if (await pref.dir.queryPermission(RW) !== 'granted') await pref.dir.requestPermission(RW); }
    catch (e) { console.warn('snap: 폴더 허락', e); } // 허락하지 않으면 저장에 실패하고, 그 사진은 모아 둬요
  }

  // ---------- 저장 ----------
  function download(file) {
    const a = el('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), URL_KEEP_MS);
  }
  async function writeFile(dir, file) {
    const out = await (await dir.getFileHandle(file.name, { create: true })).createWritable();
    await out.write(file); await out.close();
  }
  async function autoSave(file) { // 바로 저장했으면 true, 모아 둬야 하면 false
    if (pref.mode === 'download') { download(file); return true; }
    if (pref.mode !== 'folder') return false;
    try { await writeFile(pref.dir, file); return true; }
    catch (e) { console.error('snap: 폴더에 저장', e); failedDir = pref.dir.name; return false; }
  }

  // ---------- 찍기 ----------
  const sessions = new Map(); // 찍는 사람 ID → 진행 중인 촬영
  let mine = null;            // 그중 내가 찍는 촬영
  let photos = [];            // 아직 저장하지 않고 모아 둔 사진
  let taken = 0, jobs = [], idle = 0;
  let failedDir = '';         // 자동 저장에 실패한 폴더 이름

  // 파일 이름에 쓸 수 없는 글자는 바꿔요.
  const safeName = (s) => s.replace(/[\\/:*?"<>|~\p{C}]/gu, '_').replace(/^[.\s]+|[.\s]+$/g, '') || '친구';
  const fileName = (who, d) => safeName(who) + '-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-'
    + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '-' + pad(d.getMilliseconds(), 3) + '.jpg';
  function grab(video) { // 누른 순간의 화면을 자르거나 꾸미지 않고 영상 크기 그대로. 화면을 돌려 두었으면 보이는 방향으로
    const w = video.videoWidth, h = video.videoHeight, turn = +video.dataset.turn || 0, sideways = turn % 180 !== 0;
    const canvas = el('canvas'); canvas.width = sideways ? h : w; canvas.height = sideways ? w : h;
    const g = canvas.getContext('2d');
    g.translate(canvas.width / 2, canvas.height / 2); g.rotate(turn * Math.PI / 180); g.drawImage(video, -w / 2, -h / 2);
    return canvas;
  }
  const toBlob = (canvas) => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('빈 사진'))), 'image/jpeg', JPEG_QUALITY));
  async function keep(canvas, name) {
    try {
      const file = new File([await toBlob(canvas)], name, { type: 'image/jpeg' });
      if (!await autoSave(file)) photos = [...photos, file];
    } catch (e) { taken -= 1; console.error('snap: 사진 만들기', e); say('사진 한 장을 만들지 못했어요. 다시 찍어 주세요.'); }
    if (mine) render(mine);
  }
  function shoot() {
    const video = mine && mine.live && mine.info.getVideo();
    if (!video || !video.videoWidth) return;
    jobs = [...jobs, keep(grab(video), fileName(mine.info.who, new Date()))];
    taken += 1; render(mine); waitIdle();
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) video.animate([{ opacity: 0.2 }, { opacity: 1 }], 180);
  }
  function waitIdle() { clearTimeout(idle); idle = setTimeout(() => finish(), IDLE_MS); }

  function label({ info, live }) {
    if (!info.getVideo) return '📸 ' + info.by + '님이 ' + (info.isMe ? '나를' : info.who + '님을') + (live ? ' 찍는 중' : ' 찍어요!');
    const whom = '📸 ' + (info.isMe ? '내 화면' : info.who + '님');
    if (!live) return whom + '을 찍어요!';
    if (failedDir) return whom + ' · 폴더에 저장하지 못해 모아 둬요';
    return whom + { collect: '', download: ' · 바로 내려받아요', folder: ' · 📁 ' + (pref.dir || {}).name }[pref.mode];
  }
  function render(s) {
    s.text.textContent = label(s);
    s.num.textContent = !s.live ? s.left : s.info.getVideo ? taken + '장' : '';
    if (s.shutter) s.shutter.hidden = !s.live;
  }
  // 창이 떠 있으면 그 바깥은 눌리지 않아요. 찍히는 사람이 언제든 빠질 수 있게 알림을 맨 위 창 안으로 옮겨요.
  function placeBar() {
    const home = $('snapBox').open ? $('snapBox') : document.querySelector('dialog[open]') || document.body;
    if ($('snapBar').parentNode !== home) home.append($('snapBar'));
  }
  document.addEventListener('close', placeBar, true);
  function begin(info) {
    drop(info.from);
    const s = { info, live: false, left: COUNT_SEC, timer: 0, limit: setTimeout(() => end(info.from), MAX_MS), row: el('div', 'snap-row'), text: el('b'), num: el('span', 'num'), shutter: null };
    s.row.append(s.text, s.num);
    if (info.getVideo) {
      s.shutter = button('btn primary', '찰칵', shoot); mine = s; failedDir = '';
      s.row.append(s.shutter, button('btn', '끝내기', () => finish()));
    } else if (info.isMe) s.row.append(button('chip', '카메라 끄고 빠지기', info.leave));
    sessions.set(info.from, s); $('snapBar').append(s.row); $('snapBar').hidden = false; placeBar();
    const tick = () => {
      if (s.left === 0) { s.live = true; render(s); if (s === mine) { waitIdle(); shoot(); } return; }
      render(s); s.left -= 1; s.timer = setTimeout(tick, 1000);
    };
    tick();
  }
  function drop(from) {
    const s = sessions.get(from); if (!s) return;
    clearTimeout(s.timer); clearTimeout(s.limit); s.row.remove(); sessions.delete(from);
    if (s === mine) { mine = null; clearTimeout(idle); }
    $('snapBar').hidden = !sessions.size;
  }
  async function finish(why, quiet) { // 내 촬영을 끝내고, 모아 둔 사진이 있으면 보여줘요
    if (!mine) return;
    const { info } = mine, work = jobs; jobs = [];
    drop(info.from); info.stop();
    if (why) say(why);
    await Promise.all(work);
    const n = taken; taken = 0;
    if (photos.length) { show(); return; }
    if (n && !quiet) say((why ? why + ' ' : '') + (pref.mode === 'folder' ? '📁 \'' + pref.dir.name + '\' 폴더에 사진 ' + n + '장을 저장했어요.' : '사진 ' + n + '장을 내려받았어요.'));
  }
  function end(from) { if (mine && mine.info.from === from) finish(); else drop(from); }

  // ---------- 모아 둔 사진 ----------
  let saved = new Set(); // 한 번이라도 저장한 사진
  let sent = false;      // 한꺼번에 내려받기를 눌렀는지. 브라우저가 일부를 막았는지는 알 수 없어서 저장한 것으로 치지 않아요
  let closing = false;   // 내가 닫기로 한 것인지
  const unsaved = () => photos.filter((f) => !saved.has(f)).length;
  function thumb(file, i) {
    const b = button('snap-thumb', null, () => { download(file); saved = new Set([...saved, file]); });
    b.setAttribute('aria-label', (i + 1) + '번째 사진 저장');
    const img = el('img'); img.src = URL.createObjectURL(file); img.alt = ''; b.append(img);
    return b;
  }
  function show() {
    const many = photos.length > 1, share = !!(navigator.canShare && navigator.canShare({ files: photos }));
    clearThumbs(); $('snapList').append(...photos.map(thumb)); $('snapList').classList.toggle('many', many);
    $('snapFolder').hidden = $('snapAutoRow').hidden = !canPickFolder; $('snapShare').hidden = !share;
    $('snapFolder').textContent = '📁 폴더에 ' + (many ? '모두 ' : '') + '저장 (' + photos.length + '장)';
    $('snapSave').classList.toggle('primary', !canPickFolder);
    $('snapHint').textContent = (many ? '한 장만 저장하려면 그 사진을 눌러요. ' : '') + '사진은 어디에도 올라가지 않아요.'
      + (canPickFolder ? ' 다운로드·바탕화면·문서 폴더 자체는 브라우저가 막으니, 그 안에 새 폴더를 만들어 골라요.' : share ? ' \'공유\'를 누르면 사진첩에 저장할 수 있어요.' : '');
    $('snapMsg').textContent = failedDir ? '\'' + failedDir + '\' 폴더에 저장하지 못한 사진이에요. 폴더를 다시 고르거나 내려받아 주세요.' : '';
    if (!$('snapBox').open) $('snapBox').showModal();
    placeBar();
  }
  function clearThumbs() {
    $('snapList').querySelectorAll('img').forEach((i) => URL.revokeObjectURL(i.src)); $('snapList').textContent = '';
  }
  function close() { closing = true; $('snapBox').close(); }
  function askClose() {
    if (!unsaved() || confirm(sent ? '내려받은 사진이 모두 저장됐나요? 닫으면 이 창의 사진은 사라져요.' : '저장하지 않은 사진 ' + unsaved() + '장이 사라져요. 닫을까요?')) close();
  }

  $('snapFolder').addEventListener('click', async () => {
    const dir = await pickFolder($('snapMsg')); if (!dir) return;
    try { await Promise.all(photos.map((f) => writeFile(dir, f))); }
    catch (e) { console.error('snap: 폴더에 저장', e); $('snapMsg').textContent = '이 폴더에 저장하지 못했어요. 다른 폴더를 고르거나 내려받아 주세요.'; return; }
    say('📁 \'' + dir.name + '\' 폴더에 사진 ' + photos.length + '장을 저장했어요.');
    if ($('snapAuto').checked) setPref({ mode: 'folder', dir });
    close();
  });
  $('snapSave').addEventListener('click', async () => {
    const list = photos;
    if (list.length === 1) { download(list[0]); saved = new Set(list); $('snapMsg').textContent = '내려받았어요.'; return; }
    sent = true; $('snapMsg').textContent = list.length + '장을 내려받는 중…';
    for (const f of list) { download(f); await wait(SAVE_GAP_MS); }
    if (photos !== list) return; // 내려받는 사이 창을 닫았어요
    $('snapClose').dataset.sure = '1'; $('snapClose').textContent = '다 저장됐어요, 닫기';
    $('snapMsg').textContent = '내려받았어요. ' + list.length + '장이 다 들어왔는지 확인해 주세요. 일부만 저장됐다면 브라우저에서 여러 파일 받기를 허용하고 다시 눌러요.';
  });
  $('snapShare').addEventListener('click', async () => {
    try { await navigator.share({ files: photos }); saved = new Set(photos); }
    catch (e) { if (e.name !== 'AbortError') { console.error('snap: 공유', e); $('snapMsg').textContent = '공유하지 못했어요. 내려받기를 눌러 주세요.'; } }
  });
  $('snapClose').addEventListener('click', () => { if ($('snapClose').dataset.sure) close(); else askClose(); });
  $('snapBox').addEventListener('cancel', (e) => { e.preventDefault(); askClose(); });
  $('snapBox').addEventListener('close', () => {
    if (!closing && unsaved()) { $('snapBox').showModal(); placeBar(); return; } // Esc를 거듭 누르면 브라우저가 묻지 않고 닫기도 해요
    closing = sent = false; delete $('snapClose').dataset.sure; $('snapClose').textContent = '닫기'; clearThumbs(); photos = []; saved = new Set();
  });
  window.addEventListener('beforeunload', (e) => { if (unsaved()) { e.preventDefault(); e.returnValue = true; } }); // 저장 안 한 사진이 있으면 나가기 전에 물어봐요

  // ---------- 설정 ----------
  document.querySelectorAll('#snapSet [data-mode]').forEach((b) => b.addEventListener('click', async () => {
    if (b.dataset.mode !== 'folder') { setPref({ mode: b.dataset.mode, dir: null }); return; }
    const dir = await pickFolder($('snapSetMsg')); if (dir) setPref({ mode: 'folder', dir });
  }));
  document.querySelector('#snapSet [data-mode="folder"]').hidden = $('snapSetFolder').hidden = !canPickFolder;
  renderPref();
  db('readonly', (s) => s.get('pref')).then((p) => { if (p && (p.mode !== 'folder' || (p.dir && canPickFolder))) { pref = p; renderPref(); } })
    .catch((e) => console.warn('snap: 저장 방법을 불러오지 못했어요', e));

  window.studySnap = {
    begin, end, ready,
    press: (id) => { if (!mine || mine.info.id !== id) return false; shoot(); return true; }, // 이미 찍는 중이면 한 장 더
    check: () => { if (sessions.size) placeBar(); if (mine && !mine.info.getVideo()) finish(mine.info.who + '님 화면이 꺼져서 촬영을 끝냈어요.'); },
    endAll: () => { finish('', true); [...sessions.keys()].forEach(drop); } // 방이 닫혔을 때
  };
})();
