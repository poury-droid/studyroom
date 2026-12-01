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
  if (params.get('room')) history.replaceState(null, '', location.pathname); // 초대 링크로 들어와도 주소창에서 방 코드를 지워요
  $('jRoomShow').addEventListener('click', () => {
    const show = $('jRoom').type === 'password';
    $('jRoom').type = show ? 'text' : 'password';
    $('jRoomShow').textContent = show ? '숨기기' : '보기';
  });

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
    window.dispatchEvent(new CustomEvent('room-joined', { detail: { name } }));
    $('jMsg').textContent = '카메라 준비 중…';
    localStream = await getStream($('jCam').checked);
    $('join').hidden = true; $('room').hidden = false;
    history.replaceState(null, '', location.pathname);
    $('roomInfo').textContent = '연결 중…';
    addTile('me', name, localStream, true);
    startPeer();
  });

  // 화질: 가능하면 1280×720, 초당 24장. 노트·책 글씨가 잘 보이도록 선명도 우선.
  const VIDEO_HQ = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } };
  function tuneSenders(pc) {
    if (!pc || !pc.getSenders) return;
    pc.getSenders().forEach((s) => {
      if (!s.track || s.track.kind !== 'video' || !s.getParameters) return;
      const p = s.getParameters(); if (!p.encodings || !p.encodings.length) p.encodings = [{}];
      const isScreen = typeof screenTrack !== 'undefined' && screenTrack && s.track === screenTrack;
      p.encodings[0].maxBitrate = isScreen ? 2500000 : 1500000;
      p.degradationPreference = 'maintain-resolution';
      s.setParameters(p).catch(() => {});
    });
  }
  async function getStream(withCam) {
    let stream = null;
    if (withCam && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: VIDEO_HQ, audio: { echoCancellation: true, noiseSuppression: true } });
      } catch (e) {
        try { stream = await navigator.mediaDevices.getUserMedia({ video: VIDEO_HQ }); } catch (e2) { try { stream = await navigator.mediaDevices.getUserMedia({ video: true }); } catch (e3) { stream = null; } }
      }
    }
    if (!stream) { stream = blankStream(); camOn = false; hasCam = false; } else { hasCam = stream.getVideoTracks().length > 0; camOn = hasCam; }
    $('camBtn').textContent = camOn ? '카메라 끄기' : '카메라 켜기';
    stream.getAudioTracks().forEach((t) => { t.enabled = false; }); // 마이크는 꺼진 채로 시작
    stream.getVideoTracks().forEach((t) => { try { t.contentHint = 'detail'; } catch (e) {} });
    return stream;
  }
  function blankStream() {
    const c = document.createElement('canvas'); c.width = 320; c.height = 240;
    const g = c.getContext('2d'); g.fillStyle = '#0b0e14'; g.fillRect(0, 0, 320, 240);
    const s = c.captureStream ? c.captureStream(1) : new MediaStream();
    return s;
  }


  // ---------- 캐릭터 (귤귤이와 친구들, 직접 그린 오리지널) ----------
  const AVATARS = {
    gyul: { name: '귤귤이', body: '<circle cx="60" cy="64" r="40" fill="#ff9f5a"/><ellipse cx="46" cy="46" rx="10" ry="6" fill="#fff" opacity=".45"/><path d="M60 22c4-10 14-13 22-10-3 9-12 13-22 10z" fill="#8fd6bd" stroke="#5fb79a" stroke-width="2"/><path d="M58 26c0-6 1-10 3-13" stroke="#8a6a4c" stroke-width="3" fill="none" stroke-linecap="round"/>' },
    berry: { name: '딸기딸', body: '<path d="M60 104C34 92 20 70 22 52c2-14 16-20 38-20s36 6 38 20c2 18-12 40-38 52z" fill="#ff7a8a"/><g fill="#ffe08a"><circle cx="40" cy="58" r="2"/><circle cx="80" cy="58" r="2"/><circle cx="50" cy="88" r="2"/><circle cx="70" cy="88" r="2"/><circle cx="34" cy="72" r="2"/><circle cx="86" cy="72" r="2"/></g><path d="M38 34l10-12 12 10 12-10 10 12-22 6z" fill="#8fd6bd" stroke="#5fb79a" stroke-width="2" stroke-linejoin="round"/>' },
    peach: { name: '복숭숭', body: '<path d="M60 104c-24 0-40-16-40-38 0-20 16-36 34-36 3 0 5 2 6 4 1-2 3-4 6-4 18 0 34 16 34 36 0 22-16 38-40 38z" fill="#ffc2a8"/><path d="M60 36c-6 14-6 30 0 44" stroke="#f3a088" stroke-width="2.5" fill="none" stroke-linecap="round"/><ellipse cx="42" cy="50" rx="8" ry="5" fill="#fff" opacity=".5"/><path d="M62 30c8-10 20-10 26-4-8 8-18 8-26 4z" fill="#8fd6bd" stroke="#5fb79a" stroke-width="2"/>' },
    cloud: { name: '뭉게', body: '<path d="M30 96c-14 0-22-10-22-22s10-22 22-20c2-16 14-26 30-26s28 10 30 26c12-2 22 8 22 20s-8 22-22 22z" fill="#fff" stroke="#bfe0f2" stroke-width="3"/><circle cx="96" cy="30" r="6" fill="#ffe08a"/>' }
  };
  const AVATAR_KEYS = Object.keys(AVATARS);
  function avatarSVG(k, cls) {
    const a = AVATARS[k] || AVATARS.gyul;
    const face = '<g class="m-open"><circle cx="46" cy="66" r="4.5" fill="#5a4332"/><circle cx="74" cy="66" r="4.5" fill="#5a4332"/></g><g class="m-closed"><path d="M41 67q5 4 10 0M69 67q5 4 10 0" stroke="#5a4332" stroke-width="3" fill="none" stroke-linecap="round"/></g><path d="M54 76q6 6 12 0" stroke="#5a4332" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="37" cy="76" r="5" fill="#ffb3b8" opacity=".85"/><circle cx="83" cy="76" r="5" fill="#ffb3b8" opacity=".85"/>';
    return '<svg class="' + (cls || 'av') + '" viewBox="0 0 120 120" aria-hidden="true">' + a.body + face + '</svg>';
  }
  let myAvatar = AVATAR_KEYS.includes(store.get('avatar', '')) ? store.get('avatar', '') : 'gyul';
  (function buildPicker() {
    const box = $('avatarPick');
    AVATAR_KEYS.forEach((k) => {
      const b = el('button', 'av-btn'); b.type = 'button'; b.setAttribute('role', 'radio'); b.dataset.k = k;
      b.innerHTML = avatarSVG(k); b.append(el('span', null, AVATARS[k].name));
      b.setAttribute('aria-checked', String(k === myAvatar));
      b.addEventListener('click', () => {
        myAvatar = k; store.set('avatar', k);
        box.querySelectorAll('.av-btn').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.k === k)));
      });
      box.append(b);
    });
  })();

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
    if (isMe && t.av !== myAvatar) { t.noCam.innerHTML = avatarSVG(myAvatar); t.av = myAvatar; }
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
    $('roomInfo').textContent = isHost ? '내가 방장' : '참가 중';
    members[peer.id] = myInfo();
    peer.on('call', (call) => {
      call.answer(outStream());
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
    const tune = () => tuneSenders(call.peerConnection);
    setTimeout(tune, 1500); setTimeout(tune, 5000);
    call.on('stream', (s) => {
      tune();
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
        if (id !== peer.id && !calls[id]) wireCall(peer.call(id, outStream()));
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
      avatar: AVATAR_KEYS.includes(i.avatar) ? i.avatar : 'gyul',
      sharing: !!i.sharing,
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
      if (t.av !== m.avatar) { t.noCam.innerHTML = avatarSVG(m.avatar); t.av = m.avatar; }
      t.noCam.hidden = m.cam;
      t.box.classList.toggle('sharing', !!m.sharing);
      if (m.sharing) t.st.textContent = '화면 공유 중' + (m.status ? ' · ' + m.status : '');
      t.st.textContent = m.status || (m.timer.running ? (m.timer.phase === 'break' ? '쉬는 중' : '집중 중') : '대기 중');
      let sec = 0;
      if (m.timer.mode === 'watch') sec = m.timer.acc + (m.timer.running ? (Date.now() - m.timer.startAt) / 1000 : 0);
      else sec = m.timer.running ? (m.timer.endAt - Date.now()) / 1000 : m.timer.remain;
      t.tm.textContent = fmt(sec);
      if (m.sharing) t.st.textContent = '화면 공유 중' + (m.status ? ' · ' + m.status : '');
      t.box.classList.toggle('focus', m.timer.running && m.timer.phase === 'focus');
      t.box.classList.toggle('rest', m.timer.running && m.timer.phase === 'break');
      t.noCam.classList.toggle('sleep', m.timer.phase === 'break');
    });
    const n = Object.keys(tiles).length;
    $('grid').dataset.n = String(Math.min(n, 3));
    if (peer) $('roomInfo').textContent = (isHost ? '내가 방장' : '참가 중') + ' · ' + n + '명';
  }



  // ---------- 화면 공유 (PC 브라우저) ----------
  let screenTrack = null;
  function outStream() {
    if (!screenTrack) return localStream;
    return new MediaStream([screenTrack].concat(localStream ? localStream.getAudioTracks() : []));
  }
  function sendVideoTrack(track) {
    Object.values(calls).forEach((c) => {
      const pc = c.peerConnection; if (!pc) return;
      pc.getSenders().filter((s) => s.track && s.track.kind === 'video').forEach((s) => { s.replaceTrack(track).then(() => tuneSenders(pc)).catch(() => {}); });
    });
  }
  async function startShare() {
    try {
      const ds = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15 }, width: { ideal: 1920 } }, audio: false });
      screenTrack = ds.getVideoTracks()[0];
      if (!screenTrack) return;
      try { screenTrack.contentHint = 'text'; } catch (e) {}
      screenTrack.addEventListener('ended', stopShare);
      sendVideoTrack(screenTrack);
      const t = tiles.me; if (t) { t.video.srcObject = new MediaStream([screenTrack]); t.box.classList.add('sharing'); }
      $('shareBtn').textContent = '공유 끝내기'; $('shareBtn').classList.add('primary');
      sendStatus(); renderMembers();
    } catch (e) { $('netMsg').textContent = '화면 공유를 시작하지 못했어요. 공유할 화면을 고르고 "공유"를 눌러 주세요.'; }
  }
  function stopShare() {
    if (!screenTrack) return;
    try { screenTrack.stop(); } catch (e) {}
    screenTrack = null;
    const cam = localStream && localStream.getVideoTracks()[0];
    if (cam) sendVideoTrack(cam);
    const t = tiles.me; if (t) { t.video.srcObject = localStream; t.box.classList.remove('sharing'); t.video.play().catch(() => {}); }
    $('shareBtn').textContent = '화면 공유'; $('shareBtn').classList.remove('primary');
    sendStatus(); renderMembers();
  }
  if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) $('shareBtn').hidden = false; // 휴대폰 브라우저는 지원하지 않아 버튼을 숨겨요
  $('shareBtn').addEventListener('click', () => { if (screenTrack) stopShare(); else startShare(); });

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
    location.href = location.pathname;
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
    return { name: me.name, status: $('statusIn').value.trim().slice(0, 30), cam: camOn || !!screenTrack, sharing: !!screenTrack, avatar: myAvatar,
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
