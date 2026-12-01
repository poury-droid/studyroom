/* 명지의 공부방
 * - 화상: PeerJS(WebRTC). 서버 없이 PeerJS 무료 중계 서버로 서로를 찾고, 영상은 참가자끼리 직접 주고받아요(메시 방식, 4~6명 권장).
 * - 처음 들어온 사람이 방장(host). 다른 사람은 방장에게 붙고, 방장이 참가자 목록과 공부 상태를 모두에게 전달해요.
 * - 타이머·할 일·집중 시간은 각자 브라우저(localStorage)에 저장돼요.
 */
(() => {
  'use strict';

  // ---------- 공통 ----------
  const $ = (id) => document.getElementById(id);
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const DAY = ['일', '월', '화', '수', '목', '금', '토'];
  const store = {
    get(k, def) { try { const v = localStorage.getItem('sr:' + k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set(k, v) { try { localStorage.setItem('sr:' + k, JSON.stringify(v)); } catch (e) {} }
  };
  const fmt = (sec) => {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? h + ':' + pad(m) + ':' + pad(s) : pad(m) + ':' + pad(s);
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // ---------- 입장 ----------
  const params = new URLSearchParams(location.search);
  $('jName').value = store.get('name', '');
  $('jRoom').value = (params.get('room') || store.get('room', '') || '').slice(0, 24);

  let me = { name: '', room: '' };
  let camOn = false, hasCam = false;
  let roomTitle = '명지의 공부방';
  function applyTitle(t) {
    t = String(t || '').trim().slice(0, 30) || '명지의 공부방';
    roomTitle = t; $('roomTitle').textContent = t;
    if (me.room) store.set('title:' + me.room, t);
  }
  window.studyRoom = { isHost: () => isHost, title: () => roomTitle, joined: () => !!peer };
  let localStream = null;
  let peer = null, isHost = false, hostId = '';
  const conns = {};      // 방장: 참가자별 데이터 연결 / 참가자: 방장 연결 하나
  const calls = {};      // 영상 연결
  let members = {};      // peerId -> {name, status, timer, cam}
  let hostConn = null;

  $('joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('jName').value.trim().slice(0, 20);
    const room = $('jRoom').value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24);
    if (!name || !room) { $('jMsg').textContent = '이름과 방 코드(영문·숫자)를 적어 주세요.'; return; }
    if (typeof Peer === 'undefined') { $('jMsg').textContent = '화상 연결 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.'; return; }
    me = { name, room };
    store.set('name', name); store.set('room', room);
    applyTitle($('jTitle').value.trim() || store.get('title:' + room, '') || '명지의 공부방');
    $('jMsg').textContent = '카메라 준비 중…';
    localStream = await getStream($('jCam').checked);
    $('join').hidden = true; $('room').hidden = false;
    history.replaceState(null, '', location.pathname + '?room=' + encodeURIComponent(room));
    $('roomInfo').textContent = '방 코드 ' + room + ' · 연결 중…';
    addTile('me', name, localStream, true);
    startPeer();
  });

  async function getStream(withCam) {
    let stream = null;
    if (withCam && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 }, audio: true });
      } catch (e) {
        try { stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480 } }); } catch (e2) { stream = null; }
      }
    }
    if (!stream) { stream = blankStream(); camOn = false; hasCam = false; } else { hasCam = stream.getVideoTracks().length > 0; camOn = hasCam; }
    $('camBtn').textContent = camOn ? '카메라 끄기' : '카메라 켜기';
    stream.getAudioTracks().forEach((t) => { t.enabled = false; }); // 마이크는 꺼진 채로 시작
    return stream;
  }
  function blankStream() {
    const c = document.createElement('canvas'); c.width = 320; c.height = 240;
    const g = c.getContext('2d'); g.fillStyle = '#0b0e14'; g.fillRect(0, 0, 320, 240);
    const s = c.captureStream ? c.captureStream(1) : new MediaStream();
    return s;
  }

  // ---------- 화상 타일 ----------
  const tiles = {}; // key -> {box, video, nm, st, tm, noCam}
  function addTile(key, name, stream, isMe) {
    let t = tiles[key];
    if (!t) {
      const box = el('div', 'tile' + (isMe ? ' me' : ''));
      const video = el('video'); video.autoplay = true; video.playsInline = true; video.muted = !!isMe;
      const noCam = el('div', 'noCam'); noCam.hidden = true;
      const cap = el('div', 'cap');
      const left = el('div'); const nm = el('div', 'nm'); const st = el('div', 'st');
      left.append(nm, st);
      const tm = el('div', 'tm num');
      cap.append(left, tm);
      box.append(video, noCam, cap);
      $('grid').append(box);
      t = tiles[key] = { box, video, nm, st, tm, noCam };
    }
    if (stream && t.video.srcObject !== stream) { t.video.srcObject = stream; t.video.play().catch(() => {}); }
    t.nm.textContent = name + (isMe ? ' (나)' : '');
    t.noCam.textContent = (name || '?').slice(0, 1);
    return t;
  }
  function removeTile(key) { const t = tiles[key]; if (t) { t.box.remove(); delete tiles[key]; } }

  // ---------- PeerJS 연결 ----------
  function startPeer() {
    hostId = 'mj-studyroom-' + me.room;
    const p = new Peer(hostId, { debug: 1 });
    p.on('open', () => { peer = p; isHost = true; onPeerReady(); });
    p.on('error', (err) => {
      if (err.type === 'unavailable-id') { p.destroy(); startGuest(); }
      else showNet(err);
    });
  }
  function startGuest() {
    const p = new Peer({ debug: 1 });
    p.on('open', () => {
      peer = p; isHost = false; onPeerReady();
      hostConn = p.connect(hostId, { reliable: true, metadata: { name: me.name } });
      hostConn.on('open', () => { hostConn.send({ t: 'hello', info: myInfo() }); });
      hostConn.on('data', onGuestData);
      hostConn.on('close', () => { $('netMsg').textContent = '방장이 나가서 방이 닫혔어요. 새로고침하면 새 방장으로 다시 열 수 있어요.'; });
    });
    p.on('error', showNet);
  }
  function onPeerReady() {
    $('roomInfo').textContent = '방 코드 ' + me.room + (isHost ? ' · 내가 방장' : ' · 참가 중');
    members[peer.id] = myInfo();
    peer.on('call', (call) => {
      call.answer(localStream);
      wireCall(call);
    });
    if (isHost) {
      peer.on('connection', (conn) => {
        conns[conn.peer] = conn;
        conn.on('data', (msg) => onHostData(conn, msg));
        conn.on('close', () => { const nm = members[conn.peer] && members[conn.peer].name; delete conns[conn.peer]; delete members[conn.peer]; dropPeer(conn.peer); broadcast(); if (nm) sysChat(nm + '님이 나갔어요'); });
      });
    }
    peer.on('disconnected', () => { $('netMsg').textContent = '중계 서버와 연결이 잠깐 끊겼어요. 다시 연결하는 중…'; try { peer.reconnect(); } catch (e) {} });
    renderMembers();
    if (nowMusic) $('shareMusic').disabled = false;
  }
  function wireCall(call) {
    calls[call.peer] = call;
    call.on('stream', (s) => {
      const m = members[call.peer] || {};
      addTile(call.peer, m.name || '참가자', s, false);
      renderMembers();
    });
    call.on('close', () => dropPeer(call.peer));
    call.on('error', () => dropPeer(call.peer));
  }
  function dropPeer(id) { if (calls[id]) { try { calls[id].close(); } catch (e) {} delete calls[id]; } removeTile(id); }

  // 방장
  function onHostData(conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'chat') {
      const out = Object.assign(cleanChat(msg), { t: 'chat', from: conn.peer, sys: false });
      Object.values(conns).forEach((c) => { if (c.open && c !== conn) c.send(out); });
      addChat(out); return;
    }
    if (msg.t === 'music') {
      const out = { t: 'music', url: String(msg.url || '').slice(0, 300), by: String(msg.by || '').slice(0, 20) };
      Object.values(conns).forEach((c) => { if (c.open && c !== conn) c.send(out); });
      showShared(out); return;
    }
    if (msg.t === 'hello' || msg.t === 'status') {
      members[conn.peer] = cleanInfo(msg.info);
      if (msg.t === 'hello') { conn.send({ t: 'welcome', members, host: peer.id, title: roomTitle, chat: chatHist.slice(-30) }); sysChat(members[conn.peer].name + '님이 들어왔어요'); }
      broadcast();
    }
  }
  function broadcast() {
    members[peer.id] = myInfo();
    Object.values(conns).forEach((c) => { if (c.open) c.send({ t: 'members', members, title: roomTitle }); });
    renderMembers();
  }
  // 참가자
  function onGuestData(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (typeof msg.title === 'string') applyTitle(msg.title);
    if (msg.t === 'chat') { addChat(msg); return; }
    if (msg.t === 'welcome') {
      if (Array.isArray(msg.chat)) msg.chat.slice(-30).forEach((x) => addChat(x, true));
      setMembers(msg.members);
      // 새로 들어온 사람이 기존 참가자 모두에게 영상 연결을 걸어요.
      Object.keys(members).forEach((id) => {
        if (id !== peer.id && !calls[id]) wireCall(peer.call(id, localStream));
      });
    }
    if (msg.t === 'members') setMembers(msg.members);
    if (msg.t === 'music') showShared(msg);
  }
  function setMembers(m) {
    const next = {};
    if (m && typeof m === 'object') Object.keys(m).forEach((id) => { next[String(id).slice(0, 80)] = cleanInfo(m[id]); });
    Object.keys(tiles).forEach((k) => { if (k !== 'me' && !next[k]) dropPeer(k); });
    members = next;
    renderMembers();
  }
  function cleanInfo(i) {
    i = i && typeof i === 'object' ? i : {};
    const t = i.timer && typeof i.timer === 'object' ? i.timer : {};
    return {
      name: String(i.name || '참가자').slice(0, 20),
      status: String(i.status || '').slice(0, 30),
      cam: i.cam !== false,
      timer: { mode: t.mode === 'watch' ? 'watch' : 'pomo', phase: t.phase === 'break' ? 'break' : 'focus', running: !!t.running, endAt: +t.endAt || 0, remain: +t.remain || 0, startAt: +t.startAt || 0, acc: +t.acc || 0 }
    };
  }
  function sendStatus() {
    if (!peer) return;
    if (isHost) broadcast();
    else if (hostConn && hostConn.open) hostConn.send({ t: 'status', info: myInfo() });
  }
  function showNet(err) {
    const map = { network: '인터넷 연결을 확인해 주세요.', 'peer-unavailable': '방에 들어가지 못했어요. 방 코드를 확인해 주세요.', 'browser-incompatible': '이 브라우저는 화상 연결을 지원하지 않아요. 크롬이나 사파리 최신 버전을 써 주세요.', 'server-error': '중계 서버에 문제가 있어요. 잠시 뒤 다시 들어와 주세요.' };
    $('netMsg').textContent = map[err && err.type] || '연결 중 문제가 생겼어요. 새로고침해 주세요.';
  }

  // 참가자 타일 갱신 (1초마다 남은 시간 계산)
  function renderMembers() {
    if (!peer) return;
    const all = Object.assign({}, members, { [peer.id]: myInfo() });
    Object.keys(all).forEach((id) => {
      const key = id === peer.id ? 'me' : id;
      const t = tiles[key];
      if (!t) return;
      const m = all[id];
      t.nm.textContent = m.name + (key === 'me' ? ' (나)' : '');
      t.noCam.textContent = m.name.slice(0, 1);
      t.noCam.hidden = m.cam;
      t.st.textContent = m.status || (m.timer.running ? (m.timer.phase === 'break' ? '쉬는 중' : '집중 중') : '대기 중');
      let sec = 0;
      if (m.timer.mode === 'watch') sec = m.timer.acc + (m.timer.running ? (Date.now() - m.timer.startAt) / 1000 : 0);
      else sec = m.timer.running ? (m.timer.endAt - Date.now()) / 1000 : m.timer.remain;
      t.tm.textContent = fmt(sec);
      t.box.classList.toggle('focus', m.timer.running && m.timer.phase === 'focus');
      t.box.classList.toggle('rest', m.timer.running && m.timer.phase === 'break');
    });
    const n = Object.keys(tiles).length;
    $('grid').dataset.n = String(Math.min(n, 3));
    if (peer) $('roomInfo').textContent = '방 코드 ' + me.room + (isHost ? ' · 내가 방장' : ' · 참가 중') + ' · ' + n + '명';
  }


  // ---------- 채팅·이모티콘 ----------
  const chatHist = [];
  const EMOJI = ['👍', '🔥', '💪', '👏', '☕', '😴', '🍊', '❤️'];
  function cleanChat(m) {
    m = m && typeof m === 'object' ? m : {};
    const text = String(m.text || '').slice(0, 200);
    return { from: String(m.from || '').slice(0, 80), name: String(m.name || '').slice(0, 20), text, react: !!m.react && EMOJI.includes(text), sys: !!m.sys, at: +m.at || Date.now() };
  }
  function addChat(m, quiet) {
    m = cleanChat(m); if (!m.text) return;
    chatHist.push(m); if (chatHist.length > 100) chatHist.shift();
    const li = el('li', m.sys ? 'sys' : (m.from && peer && m.from === peer.id ? 'mine' : ''));
    if (m.sys) li.textContent = m.text;
    else {
      const d = new Date(m.at);
      li.append(el('b', null, m.name), el('span', m.react ? 'big' : null, m.text), el('small', null, pad(d.getHours()) + ':' + pad(d.getMinutes())));
    }
    const ul = $('chatLog'); ul.append(li);
    while (ul.children.length > 100) ul.firstChild.remove();
    ul.scrollTop = ul.scrollHeight;
    if (m.react && !quiet) floatEmoji(m.from, m.text);
  }
  function floatEmoji(from, emoji) {
    const t = tiles[peer && from === peer.id ? 'me' : from]; if (!t) return;
    const f = el('span', 'float', emoji); f.style.left = (20 + Math.random() * 60) + '%';
    t.box.append(f); setTimeout(() => f.remove(), 2600);
  }
  function sendChat(text, react) {
    if (!peer) { $('netMsg').textContent = '연결된 다음에 보낼 수 있어요.'; return; }
    const m = { t: 'chat', from: peer.id, name: me.name, text: String(text).slice(0, 200), react: !!react, at: Date.now() };
    addChat(m);
    if (isHost) Object.values(conns).forEach((c) => { if (c.open) c.send(m); });
    else if (hostConn && hostConn.open) hostConn.send(m);
  }
  function sysChat(text) { // 방장이 입장·퇴장 알림을 모두에게 보내요
    const m = { t: 'chat', sys: true, text, at: Date.now() };
    addChat(m); Object.values(conns).forEach((c) => { if (c.open) c.send(m); });
  }
  $('chatForm').addEventListener('submit', (e) => { e.preventDefault(); const v = $('chatIn').value.trim(); if (!v) return; sendChat(v, false); $('chatIn').value = ''; });
  $('emojis').addEventListener('click', (e) => { const b = e.target.closest('.emo'); if (b) sendChat(b.textContent, true); });

  // ---------- 카메라·마이크·나가기 ----------
  let micOn = false;
  $('camBtn').addEventListener('click', () => {
    if (!hasCam) { $('netMsg').textContent = '카메라가 꺼진 채로 들어왔어요. 카메라를 쓰려면 나가기 후 "카메라 켜고 들어가기"를 체크하고, 브라우저의 카메라 권한을 허용해 주세요.'; return; }
    const vt = localStream.getVideoTracks()[0];
    camOn = !camOn;
    if (vt) vt.enabled = camOn;
    $('camBtn').textContent = camOn ? '카메라 끄기' : '카메라 켜기';
    sendStatus(); renderMembers();
  });
  $('micBtn').addEventListener('click', () => {
    const at = localStream && localStream.getAudioTracks()[0];
    if (!at) { $('netMsg').textContent = '마이크 권한이 없어요.'; return; }
    micOn = !micOn; at.enabled = micOn;
    $('micBtn').textContent = micOn ? '마이크 끄기' : '마이크 켜기';
  });
  $('leaveBtn').addEventListener('click', () => {
    try { if (peer) peer.destroy(); } catch (e) {}
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    location.href = location.pathname + '?room=' + encodeURIComponent(me.room);
  });
  $('copyLink').addEventListener('click', async () => {
    const url = location.origin + location.pathname + '?room=' + encodeURIComponent(me.room);
    try { await navigator.clipboard.writeText(url); $('copyLink').textContent = '복사했어요!'; }
    catch (e) { $('netMsg').textContent = '초대 링크: ' + url; }
    setTimeout(() => { $('copyLink').textContent = '초대 링크 복사'; }, 1800);
  });

  // ---------- 타이머 ----------
  const T = store.get('timer', null) || {};
  const tm = {
    mode: T.mode === 'watch' ? 'watch' : 'pomo',
    focusMin: T.focusMin || 25, breakMin: T.breakMin || 5,
    phase: 'focus', running: false, endAt: 0, remain: (T.focusMin || 25) * 60,
    startAt: 0, acc: 0
  };
  const todayKey = () => ymd(new Date());
  let lastTick = Date.now();

  function myInfo() {
    return { name: me.name, status: $('statusIn').value.trim().slice(0, 30), cam: camOn,
      timer: { mode: tm.mode, phase: tm.phase, running: tm.running, endAt: tm.endAt, remain: tm.remain, startAt: tm.startAt, acc: tm.acc } };
  }
  function saveTimerPrefs() { store.set('timer', { mode: tm.mode, focusMin: tm.focusMin, breakMin: tm.breakMin }); }
  function addFocus(sec) {
    const k = 'focus:' + todayKey();
    store.set(k, (store.get(k, 0) || 0) + sec);
    window.dispatchEvent(new CustomEvent('study-focus', { detail: { sec, subject: $('statusIn').value.trim().slice(0, 30) || '기타' } }));
  }
  function renderTotals() {
    const sec = store.get('focus:' + todayKey(), 0) || 0;
    const m = Math.floor(sec / 60);
    $('total').textContent = m >= 60 ? Math.floor(m / 60) + '시간 ' + (m % 60) + '분' : m + '분';
    $('pomoCount').textContent = store.get('pomo:' + todayKey(), 0) || 0;
  }
  function currentSec() {
    if (tm.mode === 'watch') return tm.acc + (tm.running ? (Date.now() - tm.startAt) / 1000 : 0);
    return tm.running ? Math.max(0, (tm.endAt - Date.now()) / 1000) : tm.remain;
  }
  function renderTimer() {
    const s = currentSec();
    $('clock').textContent = fmt(tm.mode === 'pomo' ? Math.ceil(s) : Math.floor(s));
    $('phase').textContent = tm.mode === 'watch' ? '스톱워치' : (tm.phase === 'focus' ? '집중' : '휴식');
    $('phase').classList.toggle('rest', tm.mode === 'pomo' && tm.phase === 'break');
    $('startBtn').textContent = tm.running ? '일시정지' : (currentSec() > 0 && (tm.acc || tm.remain !== tm.focusMin * 60) ? '계속' : '시작');
    $('presets').hidden = tm.mode === 'watch';
    $('skipBtn').hidden = tm.mode === 'watch';
    document.body.classList.toggle('focusing', tm.running && (tm.mode === 'watch' || tm.phase === 'focus'));
    document.body.classList.toggle('resting', tm.mode === 'pomo' && tm.phase === 'break');
    document.title = (tm.running ? $('clock').textContent + ' · ' : '') + roomTitle;
  }
  function setMode(mode) {
    if (tm.running) toggle();
    tm.mode = mode;
    document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    reset(); saveTimerPrefs();
  }
  function toggle() {
    unlockAudio();
    if (tm.mode === 'watch') {
      if (tm.running) { tm.acc += (Date.now() - tm.startAt) / 1000; tm.running = false; }
      else { tm.startAt = Date.now(); tm.running = true; }
    } else {
      if (tm.running) { tm.remain = Math.max(0, (tm.endAt - Date.now()) / 1000); tm.running = false; }
      else { tm.endAt = Date.now() + tm.remain * 1000; tm.running = true; }
    }
    lastTick = Date.now();
    renderTimer(); sendStatus();
  }
  function reset() {
    tm.running = false; tm.phase = 'focus'; tm.remain = tm.focusMin * 60; tm.acc = 0; tm.startAt = 0; tm.endAt = 0;
    renderTimer(); sendStatus();
  }
  function nextPhase(auto) {
    if (tm.phase === 'focus') {
      if (auto) { const k = 'pomo:' + todayKey(); store.set(k, (store.get(k, 0) || 0) + 1); }
      const n = store.get('pomo:' + todayKey(), 0) || 0;
      tm.phase = 'break';
      const breakMin = n > 0 && n % 4 === 0 ? tm.breakMin * 3 : tm.breakMin; // 4번째마다 긴 휴식
      tm.remain = breakMin * 60;
      tm.endAt = Date.now() + tm.remain * 1000; tm.running = true; // 휴식은 자동 시작
      notify('집중 끝! 귤귤이랑 ' + breakMin + '분 쉬어요.');
    } else {
      tm.phase = 'focus'; tm.remain = tm.focusMin * 60; tm.running = false;
      notify('휴식 끝! 시작 버튼을 눌러 다시 집중해요.');
    }
    renderTotals(); renderTimer(); sendStatus();
  }

  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $('presets').addEventListener('click', (e) => {
    const b = e.target.closest('.chip'); if (!b) return;
    tm.focusMin = +b.dataset.f; tm.breakMin = +b.dataset.b;
    document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', c === b));
    reset(); saveTimerPrefs();
  });
  $('startBtn').addEventListener('click', toggle);
  $('resetBtn').addEventListener('click', reset);
  $('skipBtn').addEventListener('click', () => nextPhase(false));
  let stTimer = 0;
  $('statusIn').addEventListener('input', () => { clearTimeout(stTimer); stTimer = setTimeout(sendStatus, 600); });
  document.querySelectorAll('.chip').forEach((c) => c.classList.toggle('on', +c.dataset.f === tm.focusMin));
  if (tm.mode === 'watch') document.querySelectorAll('.tab').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === 'watch')));

  setInterval(() => {
    const now = Date.now();
    if (tm.running && (tm.mode === 'watch' || tm.phase === 'focus')) addFocus((now - lastTick) / 1000);
    lastTick = now;
    if (tm.running && tm.mode === 'pomo' && tm.endAt <= now) nextPhase(true);
    renderTimer(); renderMembers();
    if (now % 15000 < 1000) renderTotals();
  }, 1000);

  // 알림음 + 브라우저 알림
  let actx = null;
  function unlockAudio() {
    try { if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch (e) {}
    if ('Notification' in window && Notification.permission === 'default') { try { Notification.requestPermission(); } catch (e) {} }
  }
  function beep() {
    if (!actx) return;
    [0, 0.35, 0.7].forEach((d) => {
      const o = actx.createOscillator(), g = actx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime + d; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.3, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.25);
      o.start(t); o.stop(t + 0.3);
    });
  }
  function notify(text) {
    beep();
    try { if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification(roomTitle + ' 🍊', { body: text }); } catch (e) {}
  }


  // ---------- 음악 (유튜브·스포티파이 임베드) ----------
  // 링크에서 영상/플리 id만 뽑아서 우리가 만든 임베드 주소로만 재생해요(다른 사이트 주소는 열지 않음).
  function parseMusic(url) {
    url = String(url || '').trim();
    let u; try { u = new URL(url); } catch (e) { return null; }
    const host = u.hostname.replace(/^www\.|^m\.|^music\./, '');
    const ok = (x) => /^[A-Za-z0-9_-]{5,64}$/.test(x || '');
    if (host === 'youtube.com' || host === 'youtu.be') {
      const list = u.searchParams.get('list');
      let v = host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
      if (!v && u.pathname.startsWith('/live/')) v = u.pathname.split('/')[2];
      if (!v && u.pathname.startsWith('/shorts/')) v = u.pathname.split('/')[2];
      if (ok(v)) return { kind: 'yt', src: 'https://www.youtube.com/embed/' + v + '?autoplay=1' + (ok(list) ? '&list=' + list : ''), url };
      if (ok(list)) return { kind: 'yt', src: 'https://www.youtube.com/embed/videoseries?autoplay=1&list=' + list, url };
    }
    if (host === 'open.spotify.com') {
      const m = u.pathname.match(/\/(playlist|album|track|show|episode)\/([A-Za-z0-9]{10,40})/);
      if (m) return { kind: 'sp', src: 'https://open.spotify.com/embed/' + m[1] + '/' + m[2], url };
    }
    return null;
  }
  let nowMusic = null;
  function playMusic(url, quiet) {
    const m = parseMusic(url);
    if (!m) { $('musicMsg').textContent = '유튜브나 스포티파이 링크만 재생할 수 있어요.'; return; }
    const box = $('player'); box.textContent = '';
    const f = document.createElement('iframe');
    f.src = m.src; f.allow = 'autoplay; encrypted-media; clipboard-write; picture-in-picture';
    f.loading = 'lazy'; f.title = '음악 플레이어';
    f.style.height = m.kind === 'sp' ? '152px' : '200px';
    box.append(f); box.hidden = false;
    nowMusic = m; store.set('music', url);
    $('stopMusic').hidden = false; $('shareMusic').disabled = !peer;
    $('musicMsg').textContent = quiet ? '' : (m.kind === 'sp' ? '스포티파이에 로그인돼 있으면 전체 곡이 재생돼요.' : '재생이 안 되면 플레이어의 재생 버튼을 한 번 눌러 주세요.');
  }
  $('musicForm').addEventListener('submit', (e) => { e.preventDefault(); playMusic($('musicIn').value); });
  $('lofiBtn').addEventListener('click', () => { $('musicIn').value = 'https://www.youtube.com/watch?v=jfKfPfyJRdk'; playMusic($('musicIn').value); });
  $('stopMusic').addEventListener('click', () => { $('player').textContent = ''; $('player').hidden = true; $('stopMusic').hidden = true; nowMusic = null; $('shareMusic').disabled = true; $('musicMsg').textContent = ''; });
  $('shareMusic').addEventListener('click', () => {
    if (!nowMusic || !peer) return;
    const msg = { t: 'music', url: nowMusic.url, by: me.name };
    if (isHost) Object.values(conns).forEach((c) => { if (c.open) c.send(msg); });
    else if (hostConn && hostConn.open) hostConn.send(msg);
    $('musicMsg').textContent = '방 사람들에게 공유했어요.';
  });
  function showShared(msg) {
    const m = parseMusic(msg && msg.url); if (!m) return;
    const box = $('sharedMusic'); box.textContent = '';
    const tx = el('span', null, String(msg.by || '누군가').slice(0, 20) + '님이 음악을 공유했어요');
    const b = el('button', 'chip on', '같이 듣기'); b.type = 'button';
    b.addEventListener('click', () => { $('musicIn').value = m.url; playMusic(m.url); box.hidden = true; });
    box.append(tx, b); box.hidden = false;
  }
  if (store.get('music', '')) $('musicIn').value = store.get('music', '');

  window.addEventListener('room-title-change', (e) => {
    if (peer && !isHost) { $('netMsg').textContent = '공부방 이름은 방장만 바꿀 수 있어요.'; return; }
    applyTitle(e.detail);
    if (peer && isHost) broadcast();
  });
  renderTimer(); renderTotals();
  let dayNow = todayKey();
  setInterval(() => { if (todayKey() !== dayNow) { dayNow = todayKey(); renderTotals(); } }, 60000);
})();
