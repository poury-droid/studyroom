/* 귤귤 공부방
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
  $('jName').value = ''; // 이름은 자동으로 채우지 않아요
  $('jRoom').value = ''; // 링크로 들어와도 방 코드는 직접 입력해요
  $('jFacing').value = store.get('facing', 'user') === 'environment' ? 'environment' : 'user';
  if (params.get('room')) history.replaceState(null, '', location.pathname); // 초대 링크로 들어와도 주소창에서 방 코드를 지워요
  $('jRoomShow').addEventListener('click', () => {
    const show = $('jRoom').type === 'password';
    $('jRoom').type = show ? 'text' : 'password';
    $('jRoomShow').textContent = show ? '숨기기' : '보기';
  });

  let me = { name: '', room: '' };
  let camOn = false, hasCam = false;
  let facing = store.get('facing', 'user') === 'environment' ? 'environment' : 'user';
  let roomTitle = '귤귤 공부방';
  function applyTitle(t) {
    t = String(t || '').trim().slice(0, 30) || '귤귤 공부방';
    roomTitle = t; $('roomTitle').textContent = t;
    if (me.room) { store.set('title:' + me.room, t); const l = (store.get('rooms', []) || []); const r = l.find((x) => x.code === me.room); if (r && r.title !== t) { r.title = t; store.set('rooms', l); } }
  }
  window.studyRoom = { isHost: () => isHost, title: () => roomTitle, joined: () => !!peer };
  let localStream = null;
  let peer = null, isHost = false, hostId = '';
  // 연결 ID를 이름표로 쓰는 객체는 Object.create(null)로 만들어요. {}는 constructor·toString 같은 이름이 처음부터 들어 있어요.
  const conns = Object.create(null);      // 방장: 참가자별 데이터 연결 / 참가자: 방장 연결 하나
  const calls = Object.create(null);      // 영상 연결
  let members = Object.create(null);      // peerId -> {name, status, timer, cam}
  let hostConn = null, ended = false;
  const HELLO_WAIT_MS = 15000;   // 연결하고 이 시간 안에 인사(hello)가 없으면 끊어요
  const VIDEO_WAIT_MS = 8000;    // 이 시간이 지나도 영상이 안 오면 '영상 없이 연결됨'으로 보여요
  const UNKNOWN_HOST_NAME = '(이름 모름)';
  // 중계 서버가 자동으로 만들어 주는 연결 ID 모양(UUID)만 참가자로 받아요.
  const okPeerId = (id) => typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);

  $('joinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = $('jName').value.trim().slice(0, 20);
    const room = $('jRoom').value.trim().toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24);
    if (!name) { $('jMsg').textContent = '먼저 이름을 적어 주세요.'; $('jName').focus(); return; }
    if (!room) { $('jMsg').textContent = '목록에서 방을 고르거나, 내 공부방을 만들어 주세요.'; return; }
    if (room.length < 6) { $('jMsg').textContent = '방 코드는 남이 맞히기 어렵게 영문·숫자 6자 이상으로 정해 주세요. (예: 영문과 숫자를 섞어서)'; return; }
    if (typeof Peer === 'undefined') { $('jMsg').textContent = '화상 연결 도구를 불러오지 못했어요. 인터넷 연결을 확인하고 새로고침해 주세요.'; return; }
    me = { name, room };
    unlockAudio();
    saveRoom(room, $('jTitle').value.trim() || (getRooms().find((x) => x.code === room) || {}).title || '', joinMine, !joinFromList); joinMine = false; joinFromList = false;
    store.set('name', name); store.set('room', room);
    applyTitle($('jTitle').value.trim() || store.get('title:' + room, '') || '귤귤 공부방');
    window.dispatchEvent(new CustomEvent('room-joined', { detail: { name } }));
    $('jMsg').textContent = '카메라 준비 중…';
    facing = $('jFacing').value === 'environment' ? 'environment' : 'user'; store.set('facing', facing);
    localStream = await getStream($('jCam').checked);
    $('join').hidden = true; $('room').hidden = false;
    scrollTo(0, 0); // 입장 화면을 내린 채로 들어오면 영상과 입장 허락 알림이 화면 밖에 있어요
    history.replaceState(null, '', location.pathname);
    $('roomInfo').textContent = '연결 중…';
    $('roomCode').replaceChildren(codeRow(room));
    addTile('me', name, localStream, true);
    window.studyStage.start(isPhone && Math.min(screen.width, screen.height) < TABLET_PX);
    updateFlipBtn();
    if ($('jCam').checked && !hasCam && camFail) $('netMsg').textContent = camFail;
    startPeer();
  });

  // 화질: 가능하면 1280×720, 초당 24장. 노트·책 글씨가 잘 보이도록 선명도 우선.
  const VIDEO_HQ = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 } };
  const isPhone = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  const TABLET_PX = 600; // 짧은 쪽이 이보다 길면 태블릿으로 봐요
  const camOpts = (face) => Object.assign({}, VIDEO_HQ, eco ? { frameRate: { ideal: ECO_FPS, max: 30 } } : {}, { facingMode: { ideal: face || facing } }); // 기본은 전면(내 얼굴)

  // ---------- 발열 줄이기 (휴대폰은 처음부터 켜져 있어요) ----------
  // 영상은 사람마다 따로 압축해서 보내요. 그래서 사람이 늘수록 한 사람에게 보내는 크기를 줄여 폰이 할 일을 비슷하게 맞춰요.
  const FPS = 30, ECO_FPS = 15;
  const ECO_STEPS = [{ scale: 1, rate: 1000000 }, { scale: 1.5, rate: 700000 }, { scale: 2, rate: 400000 }]; // 상대가 1명 / 2명 / 3명 이상
  let eco = store.get('eco', isPhone) === true;
  const isEco = (id) => eco || !!(members[id] || {}).eco; // 둘 중 한 명만 켜도 줄여요. 받는 쪽 폰도 덜 뜨거워져요
  function applyEco() { $('ecoChk').checked = eco; document.body.classList.toggle('eco', eco); }
  $('ecoChk').addEventListener('change', () => {
    eco = $('ecoChk').checked; store.set('eco', eco); applyEco();
    const cam = hasCam && localStream && localStream.getVideoTracks()[0];
    if (cam) cam.applyConstraints(camOpts()).catch((e) => console.warn('eco: 카메라 속도 바꾸기', e));
    sendStatus(); renderMembers();
  });
  applyEco();
  // H.264는 거의 모든 폰이 전용 칩으로 처리해서 덜 뜨거워요. 이 설정을 모르는 브라우저는 쓰던 방식 그대로 보내요.
  function useH264(s) {
    const p = s.getParameters(); const h264 = (p.codecs || []).find((c) => /\/h264$/i.test(c.mimeType));
    if (!h264 || !p.encodings || !p.encodings.length) return null;
    p.encodings[0].codec = h264;
    return s.setParameters(p);
  }
  let tuned = '';
  function retune() { // 사람 수나 발열 줄이기가 바뀌었을 때만 다시 맞춰요
    const now = Object.keys(calls).map((id) => id + isEco(id)).join();
    if (now === tuned) return;
    tuned = now; Object.keys(calls).forEach((id) => tuneSenders(calls[id].peerConnection, id));
  }
  function tuneSender(s, id) {
    if (!s.track || !calls[id]) return null; // 차례를 기다리는 사이 나간 사람이에요
    const p = s.getParameters(); if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    const isScreen = !!screenTrack && s.track === screenTrack;
    const light = !isScreen && isEco(id), step = ECO_STEPS[Math.min(Object.keys(calls).length, ECO_STEPS.length) - 1] || ECO_STEPS[0];
    p.encodings[0].maxBitrate = isScreen ? 2500000 : light ? step.rate : 1500000;
    p.encodings[0].maxFramerate = light ? ECO_FPS : FPS;
    p.encodings[0].scaleResolutionDownBy = light ? step.scale : 1;
    if (!light) delete p.encodings[0].codec; // 발열 줄이기를 끄거나 화면을 공유하면 방식은 브라우저가 고르게 맡겨요
    p.degradationPreference = 'maintain-resolution';
    return s.setParameters(p).then(() => (light ? useH264(s) : null));
  }
  const tuning = new WeakMap(); // 앞의 설정이 끝나기 전에 또 바꾸면 브라우저가 거절해서, 보내는 영상마다 차례로 해요
  function tuneSenders(pc, id) {
    if (!pc || !pc.getSenders || pc.signalingState === 'closed') return;
    pc.getSenders().filter((s) => s.track && s.track.kind === 'video' && s.getParameters).forEach((s) => {
      tuning.set(s, (tuning.get(s) || Promise.resolve()).then(() => tuneSender(s, id)).catch((e) => console.warn('영상 보내기 설정', e)));
    });
  }
  let camFail = '';
  function camErrText(e) {
    const n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return '카메라 권한이 막혀 있어요. 주소창 왼쪽 자물쇠(아이폰은 aA) → 카메라 "허용"으로 바꾼 뒤 "카메라 켜기"를 눌러 주세요.';
    if (n === 'NotReadableError' || n === 'AbortError') return '다른 앱이나 다른 탭(줌, 카톡 영상통화, 예전에 열어 둔 공부방 등)이 카메라를 쓰고 있어요. 그걸 끄고 "카메라 켜기"를 눌러 주세요.';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return '카메라를 찾지 못했어요. 카메라가 연결돼 있는지 확인해 주세요.';
    return '카메라를 켜지 못했어요. "카메라 켜기"를 눌러 다시 시도해 주세요.';
  }
  async function openCam() { // 고화질 → 기본 화질 순서로 시도
    try { return await navigator.mediaDevices.getUserMedia({ video: camOpts() }); }
    catch (e) { try { return await navigator.mediaDevices.getUserMedia({ video: true }); } catch (e2) { camFail = camErrText(e2); return null; } }
  }
  function watchCam(t) {
    if (!t) return;
    t.addEventListener('ended', () => {
      if (!localStream || !localStream.getVideoTracks().includes(t)) return;
      hasCam = false; camOn = false; $('camBtn').textContent = '카메라 켜기';
      $('netMsg').textContent = '카메라 연결이 끊겼어요. 다른 앱이 카메라를 가져갔을 수 있어요. "카메라 켜기"를 누르면 다시 켜져요.';
      sendStatus(); renderMembers();
    });
  }
  async function getStream(withCam) {
    let stream = null; camFail = '';
    if (withCam && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: camOpts(), audio: { echoCancellation: true, noiseSuppression: true } });
      } catch (e) {
        stream = await openCam(); if (!stream) camFail = camFail || camErrText(e);
      }
    }
    if (!stream) { stream = blankStream(); camOn = false; hasCam = false; } else { hasCam = stream.getVideoTracks().length > 0; camOn = hasCam; }
    // 카메라를 끄고 들어와도 마이크는 따로 준비해 둬요(꺼진 상태). 그래야 방 안에서 마이크를 켤 수 있어요.
    if (!stream.getAudioTracks().length && navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
      try {
        const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
        mic.getAudioTracks().forEach((t) => stream.addTrack(t));
      } catch (e) { micDenied = true; }
    }
    $('camBtn').textContent = camOn ? '카메라 끄기' : '카메라 켜기';
    stream.getAudioTracks().forEach((t) => { t.enabled = false; }); // 마이크는 꺼진 채로 시작
    stream.getVideoTracks().forEach((t) => { try { t.contentHint = 'detail'; } catch (e) {} });
    if (hasCam) watchCam(stream.getVideoTracks()[0]);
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
    cloud: { name: '뭉게', body: '<path d="M30 96c-14 0-22-10-22-22s10-22 22-20c2-16 14-26 30-26s28 10 30 26c12-2 22 8 22 20s-8 22-22 22z" fill="#fff" stroke="#bfe0f2" stroke-width="3"/><circle cx="96" cy="30" r="6" fill="#ffe08a"/>' },
    squirrel: { name: '도토리', body: '<path d="M96 100c22-6 24-40 6-52-10-6-20 0-18 10 10 4 12 22 2 30z" fill="#c98a52"/><circle cx="34" cy="30" r="11" fill="#b8763f"/><circle cx="86" cy="30" r="11" fill="#b8763f"/><circle cx="34" cy="31" r="5" fill="#f2c79a"/><circle cx="86" cy="31" r="5" fill="#f2c79a"/><circle cx="60" cy="66" r="38" fill="#d6955b"/><ellipse cx="60" cy="78" rx="22" ry="16" fill="#f6dcc0"/>' },
    bear: { name: '꿀곰', body: '<circle cx="28" cy="34" r="14" fill="#a8774f"/><circle cx="92" cy="34" r="14" fill="#a8774f"/><circle cx="28" cy="34" r="7" fill="#e7b98f"/><circle cx="92" cy="34" r="7" fill="#e7b98f"/><circle cx="60" cy="66" r="40" fill="#b9845a"/><ellipse cx="60" cy="80" rx="16" ry="12" fill="#ecc9a3"/><ellipse cx="60" cy="74" rx="5" ry="3.5" fill="#5a4332"/>' },
    bunny: { name: '깡총', body: '<ellipse cx="44" cy="22" rx="9" ry="22" fill="#fff" stroke="#f0d6dc" stroke-width="2"/><ellipse cx="76" cy="22" rx="9" ry="22" fill="#fff" stroke="#f0d6dc" stroke-width="2"/><ellipse cx="44" cy="24" rx="4" ry="15" fill="#ffc9d3"/><ellipse cx="76" cy="24" rx="4" ry="15" fill="#ffc9d3"/><circle cx="60" cy="68" r="38" fill="#fff" stroke="#f0d6dc" stroke-width="2"/>' },
    kitty: { name: '냥냥', body: '<path d="M26 46L30 14l26 20z" fill="#9aa3b5"/><path d="M94 46L90 14 64 34z" fill="#9aa3b5"/><path d="M31 38l2-16 12 10z" fill="#ffc9d3"/><path d="M89 38l-2-16-12 10z" fill="#ffc9d3"/><circle cx="60" cy="66" r="38" fill="#aab3c4"/><path d="M60 30v10M52 31l2 8M68 31l-2 8" stroke="#8790a3" stroke-width="3" stroke-linecap="round"/><path d="M22 72h12M22 80l12-3M98 72H86M98 80l-12-3" stroke="#6f7890" stroke-width="2" stroke-linecap="round"/>' },
    frog: { name: '개굴', body: '<circle cx="40" cy="38" r="15" fill="#8ccf7e"/><circle cx="80" cy="38" r="15" fill="#8ccf7e"/><circle cx="40" cy="38" r="9" fill="#fff"/><circle cx="80" cy="38" r="9" fill="#fff"/><ellipse cx="60" cy="72" rx="44" ry="34" fill="#8ccf7e"/><ellipse cx="60" cy="86" rx="26" ry="12" fill="#cdeec0"/>' },
    duck: { name: '꽥꽥', body: '<path d="M60 26c-4-8 0-14 6-14-2 6 0 10 4 14z" fill="#ffd34d"/><circle cx="60" cy="66" r="38" fill="#ffe27a"/><ellipse cx="60" cy="82" rx="14" ry="7" fill="#ff9f43"/><path d="M48 82q12 6 24 0" stroke="#e5862c" stroke-width="2" fill="none"/>' }
  };
  const AVATAR_KEYS = Object.keys(AVATARS);
  function avatarSVG(k, cls) {
    const a = AVATARS[k] || AVATARS.gyul;
    const face = '<g class="m-open"><circle cx="46" cy="66" r="4.5" fill="#5a4332"/><circle cx="74" cy="66" r="4.5" fill="#5a4332"/></g><g class="m-closed"><path d="M41 67q5 4 10 0M69 67q5 4 10 0" stroke="#5a4332" stroke-width="3" fill="none" stroke-linecap="round"/></g><path d="M54 76q6 6 12 0" stroke="#5a4332" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="37" cy="76" r="5" fill="#ffb3b8" opacity=".85"/><circle cx="83" cy="76" r="5" fill="#ffb3b8" opacity=".85"/>';
    return '<svg class="' + (cls || 'av') + '" viewBox="0 0 120 120" aria-hidden="true">' + a.body + face + '</svg>';
  }
  window.studyAvatar = { svg: avatarSVG, keys: AVATAR_KEYS, name: (k) => (AVATARS[k] || AVATARS.gyul).name, mine: () => myAvatar };
  let myAvatar = AVATAR_KEYS.includes(store.get('avatar', '')) ? store.get('avatar', '') : 'gyul';
  window.addEventListener('data-synced', () => {
    const k = store.get('avatar', ''); if (AVATAR_KEYS.includes(k) && k !== myAvatar) { myAvatar = k; document.querySelectorAll('.av-btn').forEach((x) => x.setAttribute('aria-checked', String(x.dataset.k === k))); }
    renderTotals();
  });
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


  // ---------- 내 공부방 목록 (디스코드 서버처럼 한 번 만들거나 초대받으면 목록에서 바로 입장) ----------
  const getRooms = () => (store.get('rooms', []) || []).filter((r) => r && /^[a-z0-9-]{6,24}$/.test(r.code || ''));
  // manual: 방 코드를 직접 넣어 들어간 방. 정해진 주인이 없어서 먼저 온 사람이 입장을 허락해요.
  function saveRoom(code, title, mine, manual) {
    const list = getRooms(); const r = list.find((x) => x.code === code);
    if (r) { if (title) r.title = String(title).slice(0, 30); if (mine) r.mine = true; if (manual) r.manual = true; r.last = Date.now(); }
    else list.push({ code, title: String(title || '공부방').slice(0, 30), mine: !!mine, manual: !!manual, last: Date.now() });
    list.sort((x, y) => (y.last || 0) - (x.last || 0));
    store.set('rooms', list.slice(0, 20)); renderRooms();
  }
  let joinMine = false, joinFromList = false;
  // 내 서버는 처음 한 번만 만들고 계속 같은 방을 써요(로그인하면 폰·PC에서도 같은 방).
  function ensureHome() {
    let list = getRooms(); const mine = list.filter((r) => r.mine);
    if (mine.length > 1) { // 두 기기에서 따로 만들어졌으면 먼저 만든 방 하나만 남겨요
      mine.sort((x, y) => (x.created || x.last || 0) - (y.created || y.last || 0));
      const keep = mine[0].code; list = list.filter((r) => !r.mine || r.code === keep); store.set('rooms', list);
    }
    if (!list.some((r) => r.mine)) { list.unshift({ code: randomCode(), title: '내 공부방', mine: true, created: Date.now(), last: Date.now() }); store.set('rooms', list); }
  }
  const COPIED_MS = 1800;
  // 방 코드 한 줄. 화면을 공유할 때 새지 않게 '보기'를 눌러야 보여요.
  function codeRow(code) {
    const row = el('div', 'room-code'); const tx = el('code', null, '••••••');
    const show = el('button', 'chip', '보기'); show.type = 'button'; show.setAttribute('aria-label', '방 코드 보기');
    show.addEventListener('click', () => {
      const hidden = tx.textContent !== code;
      tx.textContent = hidden ? code : '••••••'; show.textContent = hidden ? '숨기기' : '보기'; show.setAttribute('aria-label', hidden ? '방 코드 숨기기' : '방 코드 보기');
    });
    const copy = el('button', 'chip', '코드 복사'); copy.type = 'button';
    copy.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(code); copy.textContent = '복사했어요!'; setTimeout(() => { copy.textContent = '코드 복사'; }, COPIED_MS); }
      catch (e) { if (tx.textContent !== code) show.click(); copy.textContent = '길게 눌러 복사해요'; }
    });
    row.append(el('span', null, '방 코드'), tx, show, copy); return row;
  }
  async function copyInvite(code, title, btn) {
    const url = location.origin + location.pathname + '#invite=' + encodeURIComponent(code) + '&title=' + encodeURIComponent(title || '공부방');
    try { await navigator.clipboard.writeText(url); if (btn) { btn.textContent = '복사했어요!'; setTimeout(() => { btn.textContent = '초대 링크'; }, COPIED_MS); } $('jMsg').textContent = '카톡 등으로 친구에게 붙여넣어 보내요. 이 링크는 바뀌지 않아요.'; }
    catch (e) { $('jMsg').textContent = '초대 링크: ' + url; }
  }
  window.addEventListener('data-synced', () => { ensureHome(); renderRooms(); });
  function renderRooms() {
    const ul = $('roomList'); ul.textContent = '';
    const all = getRooms(); const home = all.find((r) => r.mine);
    const list = (home ? [home] : []).concat(all.filter((r) => !r.mine));
    list.forEach((r) => {
      const li = el('li', 'room-item' + (r === home ? ' home' : ''));
      const tx = el('div', 'room-tx'); tx.append(el('b', null, (r === home ? '🏠 ' : '') + (r.title || '공부방')), el('small', null, r === home ? '내 서버 · 항상 같은 방' : '친구 서버'));
      const go = el('button', 'btn primary', '입장'); go.type = 'button';
      go.addEventListener('click', () => { $('jRoom').value = r.code; $('jTitle').value = r.mine ? r.title : ''; joinMine = !!r.mine; joinFromList = true; $('joinForm').requestSubmit(); joinMine = false; joinFromList = false;
        if (!me.room) { $('jRoom').value = ''; $('jTitle').value = ''; } // 이름이 없어 못 들어갔으면, 코드를 직접 넣은 것으로 남지 않게 비워요
      });
      if (r === home) {
        const inv = el('button', 'btn', '초대 링크'); inv.type = 'button';
        inv.addEventListener('click', () => copyInvite(r.code, r.title, inv));
        li.append(tx, inv, go, codeRow(r.code));
      } else {
        const del = el('button', 'del', '×'); del.type = 'button'; del.setAttribute('aria-label', '목록에서 빼기');
        del.addEventListener('click', () => { if (confirm('\'' + (r.title || '공부방') + '\'을 목록에서 뺄까요?')) { store.set('rooms', getRooms().filter((x) => x.code !== r.code)); renderRooms(); } });
        li.append(tx, go, del);
      }
      ul.append(li);
    });
  }
  function randomCode(n) {
    const abc = 'abcdefghijkmnpqrstuvwxyz23456789'; const b = crypto.getRandomValues(new Uint8Array(n || 14));
    return Array.from(b, (x) => abc[x % abc.length]).join('');
  }
  // 초대 링크(#invite=...)로 들어오면 방을 목록에 넣고 주소창에서 바로 지워요. # 뒤는 서버로 보내지지 않아요.
  function readInvite() {
    const hp = new URLSearchParams(location.hash.slice(1));
    const code = String(hp.get('invite') || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 24);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (code.length < 6) return;
    const title = String(hp.get('title') || '초대받은 공부방').slice(0, 30);
    saveRoom(code, title, false);
    $('inviteNote').hidden = false; $('inviteNote').textContent = '💌 \'' + title + '\'에 초대받았어요! 이름을 적고 목록에서 입장을 눌러요.';
    if (me.room) $('netMsg').textContent = '💌 \'' + title + '\'이 목록에 생겼어요. 지금 방에서 나간 뒤 목록에서 입장해요.';
  }
  readInvite();
  window.addEventListener('hashchange', readInvite); // 공부방이 열린 탭에서 초대 링크를 열면 새로고침 없이 # 뒤만 바뀌어요
  ensureHome(); renderRooms();

  // ---------- 화상 타일 ----------
  const tiles = Object.create(null); // key -> {box, video, nm, st, tm, noCam, at}
  function addTile(key, name, stream, isMe) {
    let t = tiles[key];
    if (!t) {
      const box = el('div', 'tile' + (isMe ? ' me' : ''));
      const view = el('div', 'view'); // 영상 자리. 이름표와 버튼은 영상을 가리지 않게 그 아래에 둬요
      const video = el('video'); video.autoplay = true; video.playsInline = true; video.muted = !!isMe;
      const noCam = el('div', 'noCam'); noCam.hidden = true;
      const cap = el('div', 'cap');
      const nm = el('div', 'nm'); const st = el('div', 'st'); const tm = el('div', 'tm num');
      const btns = el('div', 'btns'); const snap = snapButton(key); const turnBtn = turnButton(key);
      btns.append(snap, turnBtn);
      cap.append(nm, st, tm, btns);
      view.append(video, noCam);
      box.append(view, cap);
      $('grid').append(box);
      t = tiles[key] = { box, view, video, nm, st, tm, noCam, btns, snap, turnBtn, turn: 0, at: Date.now() };
      window.studyStage.add(key, t);
    }
    if (stream && t.video.srcObject !== stream) {
      t.video.srcObject = stream;
      t.video.play().catch(() => { // 브라우저가 소리 자동 재생을 막으면, 화면을 한 번 누를 때 다시 재생해요
        $('netMsg').textContent = '다른 사람 소리가 안 들리면 화면을 한 번 눌러 주세요.';
        document.addEventListener('click', () => { Object.values(tiles).forEach((x) => x.video.play().catch(() => {})); $('netMsg').textContent = ''; }, { once: true });
      });
    }
    t.nm.textContent = name + (isMe ? ' (나)' : '');
    if (isMe && t.av !== myAvatar) { t.noCam.innerHTML = avatarSVG(myAvatar); t.av = myAvatar; }
    return t;
  }
  function removeTile(key) { const t = tiles[key]; if (t) { t.box.remove(); delete tiles[key]; window.studyStage.remove(key); } }

  // ---------- PeerJS 연결 ----------
  // 방 코드를 그대로 쓰지 않고 바꿔서(SHA-256) 중계 서버에도 방 코드가 드러나지 않게 해요.
  async function roomId(code) {
    try {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mj-studyroom:' + code));
      return 'mjsr-' + Array.from(new Uint8Array(buf)).slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { let h = 0; for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return 'mjsr-' + h.toString(16) + code.length; }
  }
  const OWNER_RETRY_MS = 5000; // 방 주인이 아직 없으면 이 간격으로 다시 찾아요
  const myRoom = () => getRooms().find((r) => r.code === me.room) || {};
  const canApprove = () => !!(myRoom().mine || myRoom().manual); // 처음 오는 사람을 받을 수 있는 사람
  // 아직 허락받은 적 없는 사람이 먼저 와서 방을 열면 진짜 주인이 못 들어와요. 그래서 주인을 기다려요.
  const mayHost = () => canApprove() || trusted().includes(deviceId());
  async function startPeer() {
    hostId = await roomId(me.room);
    if (!mayHost()) { startGuest(); return; }
    const p = new Peer(hostId, { debug: 1 });
    p.on('open', () => { if (peer === p) return; peer = p; isHost = true; onPeerReady(); });
    p.on('error', (err) => {
      if (err.type === 'unavailable-id') { p.destroy(); startGuest(); }
      else showNet(err);
    });
  }
  function startGuest() {
    const p = new Peer({ debug: 1 });
    p.on('open', () => {
      if (peer === p) { if (!(hostConn && hostConn.open)) connectHost(p); return; } // 중계 서버에 다시 붙은 것뿐이에요
      peer = p; isHost = false; onPeerReady(); connectHost(p);
    });
    p.on('error', (err) => {
      if (err.type === 'peer-unavailable' && !mayHost() && !(hostConn && hostConn.open)) {
        waitOwner(p);
      } else showNet(err);
    });
  }
  let admitted = false, ownerTimer = 0;
  function waitOwner(p) {
    $('netMsg').textContent = '방 주인이 아직 안 들어왔어요. 이대로 기다리면 주인이 들어올 때 자동으로 연결돼요.';
    clearTimeout(ownerTimer);
    ownerTimer = setTimeout(() => { if (!ended && !p.destroyed && !(hostConn && hostConn.open)) connectHost(p); }, OWNER_RETRY_MS);
  }
  function connectHost(p) {
    const conn = hostConn = p.connect(hostId, { reliable: true, metadata: { name: me.name } });
    hostConn.on('open', () => {
      // 방장은 이때부터 내 영상을 받을 수 있으니, 영상이 안 와도 화면에 보이게 해요.
      if (!members[hostId]) members = withHost(members);
      renderMembers();
      hostConn.send({ t: 'hello', info: myInfo(), did: deviceId(), owner: !!myRoom().mine });
    });
    hostConn.on('data', onGuestData);
    hostConn.on('close', () => {
      if (conn !== hostConn) return; // 이미 새로 연결했으면 옛 연결은 무시해요
      if (window.studySnap) window.studySnap.endAll(); // 목록에서 방장을 빼기 전에 끝내야 '방장이 나갔어요' 안내를 덮지 않아요
      members = without(members, hostId); dropPeer(hostId); renderMembers();
      if (!ended && !admitted && !mayHost()) waitOwner(p);
      else if (!ended) $('netMsg').textContent = '방장이 나가서 방이 닫혔어요. 새로고침하면 새 방장으로 다시 열 수 있어요.';
    });
  }
  function onPeerReady() {
    $('roomInfo').textContent = isHost ? '내가 방장' : '참가 중';
    members[peer.id] = myInfo();
    peer.on('call', (call) => {
      // 허락받고 들어온 사람(참가자 목록에 있는 사람)의 영상 연결만 받아요.
      if (!okPeerId(call.peer) && !(!isHost && call.peer === hostId)) { try { call.close(); } catch (e) {} return; }
      let tries = 0;
      const check = () => {
        if (members[call.peer] || (!isHost && call.peer === hostId)) { call.answer(outStream()); wireCall(call); }
        else if (++tries < 10) setTimeout(check, 500);
        else { try { call.close(); } catch (e) {} }
      };
      check();
    });
    if (isHost) {
      peer.on('connection', (conn) => {
        if (!okPeerId(conn.peer)) { try { conn.close(); } catch (e) {} return; }
        conn.on('data', (msg) => onHostData(conn, msg));
        setTimeout(() => { if (!approved.has(conn.peer) && !knockBox(conn.peer)) { try { conn.close(); } catch (e) {} } }, HELLO_WAIT_MS);
        conn.on('close', () => {
          removeKnock(conn.peer); endSnap(conn.peer);
          const nm = members[conn.peer] && members[conn.peer].name;
          delete conns[conn.peer]; delete members[conn.peer]; approved.delete(conn.peer); owners.delete(conn.peer); dropPeer(conn.peer); broadcast();
          if (nm) sysChat(nm + '님이 나갔어요');
        });
      });
    }
    peer.on('disconnected', () => { if (ended) return; $('netMsg').textContent = '중계 서버와 연결이 잠깐 끊겼어요. 다시 연결하는 중…'; try { peer.reconnect(); } catch (e) {} });
    renderMembers();
    if (window.studyMusic) setMusicUI();
  }
  function wireCall(call) {
    calls[call.peer] = call;
    const tune = () => tuneSenders(call.peerConnection, call.peer);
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
  // ---------- 방장: 입장 허락·내보내기·도배 막기 ----------
  const approved = new Set();
  const owners = new Set(); // 친구가 먼저 방을 열었을 때, 나중에 들어온 방 주인
  function deviceId() { let d = store.get('did', ''); if (!/^[a-z0-9]{16}$/.test(d)) { d = randomCode(16); store.set('did', d); } return d; }
  const trusted = () => store.get('trusted:' + me.room, []) || [];
  // 허락한 친구에게 목록을 나눠 줘요. 내 기기도 넣어야 친구가 먼저 방을 열었을 때 내가 바로 들어가요.
  const shareTrusted = () => trusted().concat(canApprove() ? [deviceId()] : []).slice(-50);
  const rate = Object.create(null);
  function tooFast(id) { // 5초에 메시지 8개 넘게 보내면 잠깐 무시해요
    const now = Date.now(); const r = rate[id] = (rate[id] || []).filter((t) => now - t < 5000); r.push(now); return r.length > 8;
  }
  function admit(conn, info, isOwner) {
    approved.add(conn.peer); if (isOwner) owners.add(conn.peer); conns[conn.peer] = conn;
    members[conn.peer] = info;
    broadcast();
    conn.send({ t: 'welcome', members: Object.assign({}, members), host: peer.id, title: roomTitle, chat: chatHist.slice(-30), trusted: shareTrusted() });
    sysChat(info.name + '님이 들어왔어요');
    window.studyMusic.late().forEach((m) => conn.send(m));
  }
  const knockBox = (id) => document.querySelector('.knock[data-id="' + CSS.escape(id) + '"]');
  function removeKnock(id) { const k = knockBox(id); if (k) k.remove(); if (!$('knocks').children.length) $('knocks').hidden = true; }
  function knock(conn, info, did, isOwner) {
    if (did && trusted().includes(did)) { admit(conn, info, isOwner); return; }
    if (!canApprove() && !isOwner && !owners.size) { // 방 주인이 없을 때는 처음 오는 사람을 받지 않아요
      try { conn.send({ t: 'denied', why: 'owner' }); } catch (e) {} setTimeout(() => { try { conn.close(); } catch (e) {} }, 500); return;
    }
    if (canApprove() && !store.get('approveJoin', true)) { admit(conn, info, isOwner); return; }
    conn.send({ t: 'wait' });
    const box = el('div', 'knock'); box.dataset.id = conn.peer;
    box.append(el('span', null, '🔔 ' + info.name + (isOwner ? '님(방 주인이라고 해요)이' : '님이') + ' 들어오려고 해요'));
    const ok = el('button', 'chip on', '들어오게 하기'); ok.type = 'button';
    const no = el('button', 'chip', '거절'); no.type = 'button';
    const rem = el('label', 'remember'); const rc = el('input'); rc.type = 'checkbox'; rc.checked = true; rem.append(rc, document.createTextNode(' 다음부터 바로 들어오게'));
    ok.addEventListener('click', () => {
      removeKnock(conn.peer);
      if (rc.checked && did) { const l = trusted(); if (!l.includes(did)) { l.push(did); store.set('trusted:' + me.room, l.slice(-50)); } }
      if (conn.open) admit(conn, info, isOwner);
    });
    no.addEventListener('click', () => { removeKnock(conn.peer); try { conn.send({ t: 'denied' }); } catch (e) {} setTimeout(() => { try { conn.close(); } catch (e) {} }, 500); });
    box.append(ok, no, rem); $('knocks').append(box); $('knocks').hidden = false;
    chime(true);
  }
  function kick(id) {
    const c = conns[id]; const nm = members[id] && members[id].name;
    try { if (c) c.send({ t: 'kicked' }); } catch (e) {}
    setTimeout(() => { try { if (c) c.close(); } catch (e) {} }, 300);
    delete conns[id]; delete members[id]; approved.delete(id); owners.delete(id); dropPeer(id); broadcast();
    if (nm) sysChat(nm + '님을 방장이 내보냈어요');
  }
  // 도배 막기에 걸린 상태(카메라 끔, 화면 공유 등)는 버리지 않고 마지막 것만 잠시 뒤에 반영해요. 버리면 카메라를 꺼도 계속 찍힐 수 있어요.
  const LATE_STATUS_MS = 1500;
  const lateInfo = new Map();
  function setStatus(id, info) { lateInfo.delete(id); members[id] = cleanInfo(info); broadcast(); }
  function lateStatus(id, info) {
    if (!lateInfo.has(id)) setTimeout(() => { if (lateInfo.has(id) && approved.has(id)) setStatus(id, lateInfo.get(id)); lateInfo.delete(id); }, LATE_STATUS_MS);
    lateInfo.set(id, info);
  }
  function onHostData(conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') { if (!approved.has(conn.peer) && !knockBox(conn.peer)) knock(conn, cleanInfo(msg.info), /^[a-z0-9]{16}$/.test(String(msg.did || '')) ? msg.did : '', msg.owner === true); return; }
    if (!approved.has(conn.peer)) return; // 허락받기 전에는 아무것도 못 보내요
    if (msg.t === 'snapend') { endSnap(conn.peer); return; } // 촬영 알림이 화면에 남지 않게 도배 막기보다 먼저 처리해요
    if (tooFast(conn.peer)) { if (msg.t === 'status') lateStatus(conn.peer, msg.info); return; }
    if (msg.t === 'chat') {
      const out = Object.assign(cleanChat(msg), { t: 'chat', from: conn.peer, sys: false, name: (members[conn.peer] || {}).name || '참가자' });
      Object.values(conns).forEach((c) => { if (c.open && c !== conn) c.send(out); });
      addChat(out); return;
    }
    if (msg.t === 'snap') { startSnap(conn.peer, String(msg.id || '')); return; }
    if (msg.t === 'music' || msg.t === 'msync' || msg.t === 'mstop') {
      const out = msg.t === 'music' ? { t: 'music', url: String(msg.url || '').slice(0, 300), by: (members[conn.peer] || {}).name || '' }
        : msg.t === 'mstop' ? { t: 'mstop', by: (members[conn.peer] || {}).name || '' }
        : { t: 'msync', state: msg.state === 'pause' ? 'pause' : 'play', pos: +msg.pos || 0, vid: String(msg.vid || '').slice(0, 64), at: +msg.at || Date.now() };
      Object.values(conns).forEach((c) => { if (c.open && c !== conn) c.send(out); });
      if (out.t === 'music') window.studyMusic.showShared(out); else if (out.t === 'msync') window.studyMusic.onSync(out); else window.studyMusic.onStop(out);
      return;
    }
    if (msg.t === 'status') setStatus(conn.peer, msg.info);
  }
  function broadcast() {
    members[peer.id] = myInfo();
    const list = Object.assign({}, members);
    Object.values(conns).forEach((c) => { if (c.open) c.send({ t: 'members', members: list, title: roomTitle }); });
    renderMembers();
  }
  // 참가자
  function onGuestData(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (typeof msg.title === 'string') applyTitle(msg.title);
    if (msg.t === 'chat') { addChat(msg); return; }
    if (msg.t === 'wait') { $('netMsg').textContent = '방장이 입장을 허락하기를 기다리는 중이에요… 🔔'; return; }
    if (msg.t === 'denied' && msg.why === 'owner') return; // 친구가 연 방이에요. 연결이 닫히면 주인을 기다리며 다시 시도해요
    if (msg.t === 'denied' || msg.t === 'kicked') {
      ended = true;
      $('netMsg').textContent = msg.t === 'denied' ? '방장이 입장을 허락하지 않았어요.' : '방장이 방에서 내보냈어요.';
      members = Object.create(null);
      try { peer.destroy(); } catch (e) {} Object.keys(tiles).forEach((k) => { if (k !== 'me') removeTile(k); });
      return;
    }
    if (msg.t === 'welcome') {
      admitted = true;
      $('netMsg').textContent = '';
      if (Array.isArray(msg.trusted)) { const l = trusted(); msg.trusted.forEach((d) => { if (/^[a-z0-9]{16}$/.test(String(d)) && !l.includes(d)) l.push(d); }); store.set('trusted:' + me.room, l.slice(-50)); }
      if (Array.isArray(msg.chat)) msg.chat.slice(-30).forEach((x) => addChat(x, true));
      setMembers(msg.members);
      // 새로 들어온 사람이 기존 참가자 모두에게 영상 연결을 걸어요.
      Object.keys(members).forEach((id) => {
        if (id !== peer.id && !calls[id]) wireCall(peer.call(id, outStream()));
      });
    }
    if (msg.t === 'members') setMembers(msg.members);
    if ((msg.t === 'snap' || msg.t === 'snapend') && admitted) onSnap({ t: msg.t, from: String(msg.from || ''), id: String(msg.id || ''), by: String(msg.by || '참가자').slice(0, 20) });
    if (msg.t === 'music') window.studyMusic.showShared(msg);
    if (msg.t === 'msync') window.studyMusic.onSync(msg);
    if (msg.t === 'mstop') window.studyMusic.onStop(msg);
  }
  const without = (obj, id) => { const next = Object.create(null); Object.keys(obj).forEach((k) => { if (k !== id) next[k] = obj[k]; }); return next; };
  // 방장이 목록에서 자기를 빼고 보내도, 연결돼 있는 동안은 방장을 목록에 넣어요.
  const withHost = (obj) => Object.assign(Object.create(null), obj, { [hostId]: obj[hostId] || cleanInfo({ name: UNKNOWN_HOST_NAME }) });
  function setMembers(m) {
    const list = Object.create(null);
    if (m && typeof m === 'object') Object.keys(m).forEach((id) => { if (id === hostId || okPeerId(id)) list[id] = cleanInfo(m[id]); });
    const next = hostConn && hostConn.open ? withHost(list) : list;
    // 목록에서 빠진 사람과는 영상 연결도 끊어요.
    Object.keys(tiles).concat(Object.keys(calls)).forEach((k) => { if (k !== 'me' && !next[k]) dropPeer(k); });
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
      mic: !!i.mic,
      lv: Math.max(0, Math.min(999, Math.floor(+i.lv || 0))), fire: Math.max(0, Math.min(9999, Math.floor(+i.fire || 0))),
      away: Math.max(0, Math.min(864e5, +i.away || 0)),
      awayAt: Date.now(),
      sharing: !!i.sharing,
      snap: !!i.snap,
      turn: [90, 180, 270].includes(i.turn) ? i.turn : 0,
      eco: !!i.eco,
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
      const m = all[id];
      // 내 영상을 받을 수 있는 상대는 영상이 안 와도 반드시 타일로 보여요.
      const t = tiles[key] || (key === 'me' ? null : addTile(key, m.name, null, false));
      if (!t) return;
      const noVideo = key !== 'me' && !t.video.srcObject;
      t.nm.textContent = m.name + (key === 'me' ? ' (나)' : '') + (!isHost && id === hostId ? ' (방장)' : '') + (m.lv ? ' · Lv.' + m.lv : '') + (m.fire ? ' 🔥' + m.fire : '') + (m.mic ? ' 🎙' : '');
      if (t.av !== m.avatar) { t.noCam.innerHTML = avatarSVG(m.avatar); t.av = m.avatar; }
      t.noCam.hidden = m.cam && !noVideo;
      window.studyStage.set(key, { wide: !!m.sharing, turn: (m.turn + (key === 'me' ? 0 : t.turn)) % 360 });
      t.st.textContent = m.status || (m.timer.running ? (m.timer.phase === 'break' ? '쉬는 중' : '집중 중') : '대기 중');
      let sec = 0;
      if (m.timer.mode === 'watch') sec = m.timer.acc + (m.timer.running ? (Date.now() - m.timer.startAt) / 1000 : 0);
      else sec = m.timer.running ? (m.timer.endAt - Date.now()) / 1000 : m.timer.remain;
      t.tm.textContent = fmt(sec);
      if (m.sharing) t.st.textContent = '화면 공유 중' + (m.status ? ' · ' + m.status : '');
      t.box.classList.toggle('focus', m.timer.running && m.timer.phase === 'focus');
      t.box.classList.toggle('rest', m.timer.running && m.timer.phase === 'break');
      t.noCam.classList.toggle('sleep', m.timer.phase === 'break');
      t.snap.hidden = !(snapOk(key) && t.video.videoWidth);
      t.turnBtn.hidden = !m.cam || noVideo || (key === 'me' && m.sharing);
      if (isHost && key !== 'me' && !t.kick) {
        t.kick = el('button', 'kick', '내보내기'); t.kick.type = 'button';
        t.kick.addEventListener('click', (ev) => { ev.stopPropagation(); if (t.kick.dataset.sure) kick(id); else { t.kick.dataset.sure = '1'; t.kick.textContent = '정말요?'; setTimeout(() => { delete t.kick.dataset.sure; t.kick.textContent = '내보내기'; }, 3000); } });
        t.btns.append(t.kick);
      }
      const awayMs = key === 'me' ? (awaySince ? Date.now() - awaySince : 0) : (m.away ? m.away + (Date.now() - (m.awayAt || Date.now())) : 0);
      t.box.classList.toggle('away', awayMs > 0);
      if (awayMs > 0) t.st.textContent = '👀 딴짓 중 · ' + Math.max(1, Math.round(awayMs / 60000)) + '분째';
      t.box.classList.toggle('novideo', noVideo);
      if (noVideo) t.st.textContent = Date.now() - t.at < VIDEO_WAIT_MS ? '영상 연결 중…' : '영상 없이 연결됨';
    });
    const n = Object.keys(all).length; // 타일 수가 아니라 연결된 사람 수
    const host = !isHost && members[hostId] ? ' · 방장 ' + members[hostId].name : '';
    $('roomInfo').textContent = (isHost ? '내가 방장' : '참가 중') + host + ' · ' + n + '명';
    $('fullCam').textContent = camOn ? '📷 끄기' : '📷 켜기'; $('fullMic').textContent = micOn ? '🎤 끄기' : '🎤 켜기';
    retune();
    if (window.studySnap) window.studySnap.check(); // 찍히던 사람이 카메라를 끄거나 나가면 바로 끝내요
  }



  // ---------- 사진 찍기 (촬영 화면과 저장은 snap.js) ----------
  // 카메라가 켜져 있고 화면 공유 중이 아닌 사람만 찍을 수 있어요. m.snap은 촬영 알림을 보여줄 수 있는 버전이라는 뜻이에요.
  const infoOf = (key) => (key === 'me' ? myInfo() : members[key] || {});
  const canAnnounce = () => isHost || !!(members[hostId] || {}).snap; // 방장이 알려 줄 수 있어야 해요(허락 전이거나 방장이 예전 버전이면 안 돼요)
  const snapOk = (key) => { const m = infoOf(key); return !!(window.studySnap && canAnnounce() && tiles[key] && m.snap && m.cam && !m.sharing); };
  const snapping = new Map(); // 방장: 지금 찍고 있는 사람 → 찍히는 사람
  const ASK_MS = 5000;
  let asked = { id: '', at: 0 }; // 내가 방금 누른 촬영만 시작해요. 방장이 보낸 알림만으로 내 기기에 사진이 저장되면 안 돼요.
  function onSnap(msg) {
    if (!window.studySnap) return;
    if (msg.t === 'snapend') { window.studySnap.end(msg.from); return; }
    const shooting = msg.from === peer.id, key = msg.id === peer.id ? 'me' : msg.id;
    if (shooting) { if (msg.id !== asked.id || Date.now() - asked.at > ASK_MS) return; asked = { id: '', at: 0 }; }
    window.studySnap.begin({ from: msg.from, id: msg.id, by: msg.by, who: infoOf(key).name || '참가자', isMe: key === 'me',
      leave: () => { if (camOn) $('camBtn').click(); },
      getVideo: shooting ? () => (snapOk(key) ? tiles[key].video : null) : null,
      stop: () => sendSnap({ t: 'snapend' }) });
  }
  function tellSnap(out) { Object.values(conns).forEach((c) => { if (c.open) c.send(out); }); onSnap(out); }
  function startSnap(from, id) { // 방장이 모두에게 동시에 알려요. 찍는 사람도 이 알림을 받아야 찍혀요.
    if (!members[id] || !members[from] || snapping.get(from) === id) return;
    snapping.set(from, id); tellSnap({ t: 'snap', from, id, by: members[from].name });
  }
  function endSnap(from) { if (snapping.delete(from)) tellSnap({ t: 'snapend', from }); }
  function sendSnap(msg) {
    if (isHost) { if (msg.t === 'snap') startSnap(peer.id, msg.id); else endSnap(peer.id); }
    else if (admitted && hostConn && hostConn.open) hostConn.send(msg);
  }
  async function askSnap(key) {
    if (!peer || !snapOk(key)) return;
    const id = key === 'me' ? peer.id : key;
    if (window.studySnap.press(id)) return;
    await window.studySnap.ready();
    asked = { id, at: Date.now() }; sendSnap({ t: 'snap', id });
  }
  function snapButton(key) {
    const b = el('button', 'snap-btn', '📸'); b.type = 'button'; b.hidden = true;
    b.append(el('span', null, ' 찍기')); b.title = '사진 찍기'; b.setAttribute('aria-label', '사진 찍기');
    b.addEventListener('click', (ev) => { ev.stopPropagation(); askSnap(key); });
    return b;
  }

  // ---------- 화면 돌리기 ----------
  // 내 화면을 돌리면 모두에게 돌아간 채로 보이고, 남의 화면을 돌리면 내 화면에서만 돌아가요.
  // 영상을 다시 만들지 않고 보여줄 때만 돌려서 폰이 더 뜨거워지지 않아요.
  let myTurn = 0;
  function turnTile(key) {
    const t = tiles[key]; if (!t) return;
    if (key !== 'me') t.turn = (t.turn + 90) % 360;
    else { // 내 전면 카메라는 거울처럼 뒤집어 보여서, 반대로 돌려야 누른 사람 눈에 시계 방향이에요
      myTurn = (myTurn + (facing === 'user' ? 270 : 90)) % 360; sendStatus();
    }
    renderMembers();
  }
  function turnButton(key) {
    const b = el('button', 'turn-btn', '↻'); b.type = 'button'; b.hidden = true;
    b.title = '화면 돌리기'; b.setAttribute('aria-label', '화면 돌리기');
    b.addEventListener('click', (ev) => { ev.stopPropagation(); turnTile(key); });
    return b;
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
      pc.getSenders().filter((s) => s.track && s.track.kind === 'video').forEach((s) => { s.replaceTrack(track).then(() => tuneSenders(pc, c.peer)).catch(() => {}); });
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
      const t = tiles.me; if (t) { t.video.srcObject = new MediaStream([screenTrack]); }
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
    const t = tiles.me; if (t) { t.video.srcObject = localStream; t.video.play().catch(() => {}); }
    $('shareBtn').textContent = '화면 공유'; $('shareBtn').classList.remove('primary');
    sendStatus(); renderMembers();
  }
  if (navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia) $('shareBtn').hidden = false; // 휴대폰 브라우저는 지원하지 않아 버튼을 숨겨요
  $('shareBtn').addEventListener('click', () => { if (screenTrack) stopShare(); else startShare(); });


  // ---------- 카메라 전환 (전면 ↔ 후면) ----------
  // facing은 맨 위에서 정해요(입장 화면에서 고른 전면/후면)
  async function updateFlipBtn() {
    let many = false;
    try { const ds = await navigator.mediaDevices.enumerateDevices(); many = ds.filter((d) => d.kind === 'videoinput').length >= 2; } catch (e) {}
    $('flipBtn').hidden = !hasCam || !(many || isPhone);
    $('flipBtn').textContent = facing === 'user' ? '후면 카메라로' : '전면 카메라로';
    const t = tiles.me; if (t) t.box.classList.toggle('back', facing === 'environment');
  }
  $('flipBtn').addEventListener('click', async () => {
    if (!hasCam) return;
    const next = facing === 'user' ? 'environment' : 'user';
    try {
      const ns = await navigator.mediaDevices.getUserMedia({ video: camOpts(next) });
      const nt = ns.getVideoTracks()[0]; if (!nt) return;
      try { nt.contentHint = 'detail'; } catch (e) {}
      const old = localStream.getVideoTracks()[0];
      if (old) { localStream.removeTrack(old); old.stop(); }
      localStream.addTrack(nt); nt.enabled = camOn; watchCam(nt);
      if (!screenTrack) sendVideoTrack(nt);
      facing = next;
      const t = tiles.me; if (t && !screenTrack) { t.video.srcObject = localStream; t.video.play().catch(() => {}); t.box.classList.toggle('back', facing === 'environment'); }
      $('flipBtn').textContent = facing === 'user' ? '후면 카메라로' : '전면 카메라로'; store.set('facing', facing);
    } catch (e) { $('netMsg').textContent = '카메라를 바꾸지 못했어요.'; }
  });

  // ---------- 채팅·이모티콘 ----------
  const chatHist = [];
  let unread = 0;
  $('chatToggle').addEventListener('click', () => {
    const f = $('chatBox').classList.toggle('folded'); unread = 0;
    $('chatToggle').textContent = f ? '펼치기' : '접기';
    if (!f) $('chatLog').scrollTop = $('chatLog').scrollHeight;
  });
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
    if (m.sys && !quiet) chime(/들어왔어요$/.test(m.text));
    if (!m.sys && !quiet && !(peer && m.from === peer.id)) { // 다른 사람 메시지가 오면 '톡' 소리
      ping(); window.studyStage.notice('chat');
      if ($('chatBox').classList.contains('folded')) { unread++; $('chatToggle').textContent = '펼치기 (' + unread + ')'; }
      try { if (document.hidden && 'Notification' in window && Notification.permission === 'granted') new Notification(m.name + ': ' + m.text.slice(0, 40)); } catch (e) {}
    }
  }
  function floatEmoji(from, emoji) {
    const t = tiles[peer && from === peer.id ? 'me' : from]; if (!t) return;
    const f = el('span', 'float', emoji); f.style.left = (20 + Math.random() * 60) + '%';
    t.view.append(f); setTimeout(() => f.remove(), 2600);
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
  let micOn = false, micDenied = false;
  $('fullCam').addEventListener('click', () => $('camBtn').click()); // 전체화면에서는 위쪽 버튼이 안 보여요
  $('fullMic').addEventListener('click', () => $('micBtn').click());
  $('camBtn').addEventListener('click', () => {
    if (!hasCam) { enableCam(); return; }
    const vt = localStream.getVideoTracks()[0];
    camOn = !camOn;
    if (vt) vt.enabled = camOn;
    $('camBtn').textContent = camOn ? '카메라 끄기' : '카메라 켜기';
    sendStatus(); renderMembers();
  });
  async function enableCam() { // 카메라 없이 들어왔거나 끊긴 뒤에 다시 켜기
    $('netMsg').textContent = '카메라 켜는 중…';
    const ns = await openCam();
    if (!ns) { $('netMsg').textContent = camFail; return; }
    const nt = ns.getVideoTracks()[0]; try { nt.contentHint = 'detail'; } catch (e) {}
    const old = localStream.getVideoTracks()[0];
    if (old) { localStream.removeTrack(old); try { old.stop(); } catch (e) {} }
    localStream.addTrack(nt); watchCam(nt);
    hasCam = true; camOn = true;
    if (!screenTrack) sendVideoTrack(nt);
    const t = tiles.me; if (t && !screenTrack) { t.video.srcObject = localStream; t.video.play().catch(() => {}); t.box.classList.toggle('back', facing === 'environment'); }
    $('camBtn').textContent = '카메라 끄기'; $('netMsg').textContent = '';
    updateFlipBtn(); sendStatus(); renderMembers();
  }
  $('micBtn').addEventListener('click', () => {
    const at = localStream && localStream.getAudioTracks()[0];
    if (!at) { $('netMsg').textContent = '마이크를 쓸 수 없어요. 주소창 왼쪽 자물쇠(또는 aA) 버튼 → 마이크 "허용"으로 바꾼 뒤, 나가기 후 다시 들어와 주세요.'; return; }
    micOn = !micOn; at.enabled = micOn;
    $('micBtn').textContent = micOn ? '마이크 끄기' : '마이크 켜기';
    $('micBtn').classList.toggle('primary', micOn);
    $('netMsg').textContent = micOn ? '마이크가 켜졌어요. 다른 사람에게 내 목소리가 들려요.' : '';
    sendStatus(); renderMembers();
  });
  $('leaveBtn').addEventListener('click', () => {
    try { if (peer) peer.destroy(); } catch (e) {}
    if (localStream) localStream.getTracks().forEach((t) => t.stop());
    location.href = location.pathname;
  });
  $('copyLink').addEventListener('click', async () => {
    const url = location.origin + location.pathname + '#invite=' + encodeURIComponent(me.room) + '&title=' + encodeURIComponent(roomTitle);
    try { await navigator.clipboard.writeText(url); $('copyLink').textContent = '복사했어요!'; $('netMsg').textContent = '이 링크는 바뀌지 않아요. 친구는 한 번만 누르면 다음부터 목록에서 바로 들어와요.'; }
    catch (e) { $('netMsg').textContent = '초대 링크: ' + url; }
    setTimeout(() => { $('copyLink').textContent = '초대 링크 복사'; }, 1800);
  });


  // ---------- 딴짓 감시: 집중 시간에 공부방 화면을 떠나면 모두에게 '딴짓 중'으로 보여요 ----------
  let awaySince = 0;
  $('watchAway').checked = store.get('watchAway', true);
  $('watchAway').addEventListener('change', () => store.set('watchAway', $('watchAway').checked));
  const watching = () => store.get('watchAway', true) && tm.running && (tm.mode === 'watch' || tm.phase === 'focus');
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (peer && watching()) { awaySince = Date.now(); sendStatus(); }
    } else if (awaySince) {
      const mins = Math.max(1, Math.round((Date.now() - awaySince) / 60000));
      const k = 'away:' + todayKey(); store.set(k, (store.get(k, 0) || 0) + (Date.now() - awaySince) / 1000);
      awaySince = 0; sendStatus(); renderMembers(); renderTotals();
      $('netMsg').textContent = '👀 집중 시간에 ' + mins + '분 동안 공부방을 떠나 있었어요. 그 시간은 집중 시간에서 빠져요. 다시 집중! 🍊';
      chime(false);
      if (peer) sendChat(me.name + '님이 ' + mins + '분 딴짓하고 돌아왔어요 👀', false);
    }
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
    return { name: me.name, status: $('statusIn').value.trim().slice(0, 30), cam: camOn || !!screenTrack, sharing: !!screenTrack, snap: !!window.studySnap, turn: screenTrack ? 0 : myTurn, eco, avatar: myAvatar, mic: micOn, away: awaySince ? Date.now() - awaySince : 0, lv: window.studyGame ? window.studyGame.level() : 0, fire: window.studyGame ? window.studyGame.streak() : 0,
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
    const aw = Math.round((store.get('away:' + todayKey(), 0) || 0) / 60); $('awayTotal').textContent = aw ? ' · 딴짓 ' + aw + '분' : '';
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
    if (tm.running && (tm.mode === 'watch' || tm.phase === 'focus') && !document.hidden) addFocus((now - lastTick) / 1000);
    lastTick = now;
    if (tm.running && tm.mode === 'pomo' && tm.endAt <= now) nextPhase(true);
    renderTimer(); renderMembers();
    if (now % 15000 < 1000) renderTotals();
  }, 1000);

  // 알림음 + 브라우저 알림
  let actx = null;
  function ping() {
    if (!actx) return;
    const o = actx.createOscillator(), g = actx.createGain(); o.type = 'triangle'; o.frequency.value = 1046; o.connect(g); g.connect(actx.destination);
    const t = actx.currentTime; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.2, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    o.start(t); o.stop(t + 0.2);
  }
  // 누가 들어오면 '띵동'(올라가는 소리), 나가면 내려가는 소리
  function chime(up) {
    if (!actx) return;
    const notes = up ? [660, 880] : [660, 440];
    notes.forEach((f, i) => {
      const o = actx.createOscillator(), g = actx.createGain(); o.type = 'sine'; o.frequency.value = f; o.connect(g); g.connect(actx.destination);
      const t = actx.currentTime + i * 0.18; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.start(t); o.stop(t + 0.4);
    });
  }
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


  // ---------- 음악 (유튜브 같이 듣기·볼륨 / 스포티파이 임베드) ----------
  // 링크에서 영상·플리 id만 뽑아서 재생해요(다른 사이트 주소는 열지 않음).
  const okId = (x) => /^[A-Za-z0-9_-]{5,64}$/.test(x || '');
  function parseMusic(url) {
    url = String(url || '').trim();
    let u; try { u = new URL(url); } catch (e) { return null; }
    const host = u.hostname.replace(/^www\.|^m\.|^music\./, '');
    if (host === 'youtube.com' || host === 'youtu.be') {
      const list = u.searchParams.get('list');
      let v = host === 'youtu.be' ? u.pathname.slice(1) : u.searchParams.get('v');
      if (!v && u.pathname.startsWith('/live/')) v = u.pathname.split('/')[2];
      if (!v && u.pathname.startsWith('/shorts/')) v = u.pathname.split('/')[2];
      if (okId(v) || okId(list)) return { kind: 'yt', v: okId(v) ? v : '', list: okId(list) ? list : '', url };
    }
    if (host === 'open.spotify.com') {
      const m = u.pathname.match(/\/(playlist|album|track|show|episode)\/([A-Za-z0-9]{10,40})/);
      if (m) return { kind: 'sp', src: 'https://open.spotify.com/embed/' + m[1] + '/' + m[2], url };
    }
    return null;
  }
  // 유튜브 플레이어 API는 처음 재생할 때 한 번만 불러와요.
  let ytReady = null;
  function loadYT() {
    if (ytReady) return ytReady;
    ytReady = new Promise((res) => {
      if (window.YT && window.YT.Player) return res();
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { if (prev) prev(); res(); };
      const s = document.createElement('script'); s.src = 'https://www.youtube.com/iframe_api'; document.head.append(s);
    });
    return ytReady;
  }
  let nowMusic = null, yt = null, ytOk = false, isDJ = false, follow = false, pendingSync = null, lastMusicMsg = null, lastSync = null;
  const vol = () => Math.max(0, Math.min(100, +$('volIn').value || 0));
  $('volIn').value = String(store.get('vol', 60));
  $('volIn').addEventListener('input', () => { store.set('vol', vol()); if (yt && ytOk) yt.setVolume(vol()); $('volVal').textContent = vol(); });
  $('volVal').textContent = vol();
  function setMusicUI() {
    const playing = !!nowMusic;
    $('stopMusic').hidden = !playing;
    $('shareMusic').disabled = !playing || !peer || nowMusic.kind !== 'yt';
    $('shareMusic').textContent = isDJ ? '공유 중 · 다시 맞추기' : '방에 같이 듣기';
    $('volRow').hidden = !(playing && nowMusic.kind === 'yt');
    $('followTag').hidden = !follow;
  }
  function destroyPlayer() {
    try { if (yt) yt.destroy(); } catch (e) {}
    yt = null; ytOk = false; $('player').textContent = ''; $('player').hidden = true;
  }
  async function playMusic(url, opts) {
    opts = opts || {};
    const m = parseMusic(url);
    if (!m) { $('musicMsg').textContent = '유튜브나 스포티파이 링크만 재생할 수 있어요.'; return; }
    destroyPlayer();
    if (!opts.follow) { follow = false; }
    if (!opts.keepDJ) isDJ = false;
    nowMusic = m; store.set('music', url); $('player').hidden = false;
    if (m.kind === 'sp') {
      const f = document.createElement('iframe');
      f.src = m.src; f.allow = 'autoplay; encrypted-media; clipboard-write'; f.title = '음악 플레이어'; f.style.height = '152px';
      $('player').append(f);
      $('musicMsg').textContent = '스포티파이는 같이 듣기와 볼륨 조절이 안 돼요(플레이어 안의 버튼을 써 주세요).';
      setMusicUI(); return;
    }
    $('musicMsg').textContent = '불러오는 중…';
    try { await loadYT(); } catch (e) { $('musicMsg').textContent = '유튜브를 불러오지 못했어요.'; return; }
    const holder = document.createElement('div'); $('player').append(holder);
    const vars = { autoplay: 1, playsinline: 1, rel: 0 };
    if (m.list) { vars.listType = 'playlist'; vars.list = m.list; }
    yt = new YT.Player(holder, {
      height: '200', width: '100%', videoId: m.v || undefined, playerVars: vars,
      events: {
        onReady: () => { ytOk = true; yt.setVolume(vol()); if (pendingSync) { applySync(pendingSync); pendingSync = null; } else yt.playVideo(); $('musicMsg').textContent = follow ? '같이 듣는 중이에요.' : ''; },
        onStateChange: (e) => { if (isDJ && (e.data === 1 || e.data === 2)) sendSync(); },
        onError: () => { $('musicMsg').textContent = '이 영상은 다른 사이트에서 재생할 수 없게 막혀 있어요. 다른 링크를 써 주세요.'; }
      }
    });
    setMusicUI();
  }
  // 같이 듣기: 공유한 사람(DJ)의 재생 상태를 보내고, 듣는 사람은 그 위치에 맞춰요.
  function ytState() {
    if (!yt || !ytOk) return null;
    const d = yt.getVideoData ? yt.getVideoData() : {};
    return { t: 'msync', state: yt.getPlayerState() === 2 ? 'pause' : 'play', pos: +yt.getCurrentTime() || 0, vid: okId(d && d.video_id) ? d.video_id : '', at: Date.now() };
  }
  function relay(msg) {
    if (!peer) return;
    if (isHost) { if (msg.t === 'music') lastMusicMsg = msg; else lastSync = msg; Object.values(conns).forEach((c) => { if (c.open) c.send(msg); }); }
    else if (hostConn && hostConn.open) hostConn.send(msg);
  }
  function sendSync() { const s = ytState(); if (s) relay(s); }
  function applySync(s) {
    if (!yt || !ytOk || !s) return;
    const want = s.pos + (s.state === 'play' ? Math.max(0, (Date.now() - s.at) / 1000) : 0);
    const d = yt.getVideoData ? yt.getVideoData() : {};
    if (s.vid && d && d.video_id && d.video_id !== s.vid) { yt.loadVideoById(s.vid, want); }
    else if (Math.abs((+yt.getCurrentTime() || 0) - want) > 2) yt.seekTo(want, true);
    if (s.state === 'pause') yt.pauseVideo(); else yt.playVideo();
  }
  function onSync(s) {
    s = { t: 'msync', state: s.state === 'pause' ? 'pause' : 'play', pos: Math.max(0, +s.pos || 0), vid: okId(s.vid) ? s.vid : '', at: +s.at || Date.now() };
    lastSync = s; // 마지막 위치는 누구나 기억해 둬요(같이 듣기를 누르면 바로 맞추려고)
    if (follow) { if (ytOk) applySync(s); else pendingSync = s; }
  }
  setInterval(() => { if (isDJ && peer) sendSync(); }, 10000); // 10초마다 위치를 다시 맞춰요
  $('musicForm').addEventListener('submit', (e) => { e.preventDefault(); playMusic($('musicIn').value); });
  $('lofiBtn').addEventListener('click', () => { $('musicIn').value = 'https://www.youtube.com/watch?v=jfKfPfyJRdk'; playMusic($('musicIn').value); });
  $('stopMusic').addEventListener('click', () => {
    if (isDJ) relay({ t: 'mstop', by: me.name });
    destroyPlayer(); nowMusic = null; isDJ = false; follow = false; $('musicMsg').textContent = ''; setMusicUI();
  });
  $('shareMusic').addEventListener('click', () => {
    if (!nowMusic || !peer || nowMusic.kind !== 'yt') return;
    isDJ = true; follow = false;
    relay({ t: 'music', url: nowMusic.url, by: me.name });
    setTimeout(sendSync, 300);
    $('musicMsg').textContent = '방 사람들이 "같이 듣기"를 누르면 같은 곳부터 함께 들어요. 내가 멈추거나 넘기면 같이 바뀌어요.';
    setMusicUI();
  });
  $('unfollow').addEventListener('click', () => { follow = false; $('musicMsg').textContent = '같이 듣기를 그만뒀어요. 음악은 계속 나와요.'; setMusicUI(); });
  function showShared(msg) {
    const m = parseMusic(msg && msg.url); if (!m) return;
    if (isHost) lastMusicMsg = { t: 'music', url: m.url, by: msg.by };
    isDJ = false; lastSync = null;
    const box = $('sharedMusic'); box.textContent = '';
    const tx = el('span', null, String(msg.by || '누군가').slice(0, 20) + '님이 음악을 같이 듣자고 해요 🎵');
    const b = el('button', 'chip on', '같이 듣기'); b.type = 'button';
    b.addEventListener('click', () => {
      unlockAudio(); follow = true; $('musicIn').value = m.url;
      pendingSync = lastSync;
      playMusic(m.url, { follow: true }); box.hidden = true;
    });
    box.append(tx, b); box.hidden = false;
    window.studyStage.notice('side');
  }
  function onStop(msg) {
    if (follow) { destroyPlayer(); nowMusic = null; follow = false; setMusicUI(); $('musicMsg').textContent = String(msg.by || '공유한 사람').slice(0, 20) + '님이 음악을 껐어요.'; }
    $('sharedMusic').hidden = true;
    if (isHost) { lastMusicMsg = null; lastSync = null; }
  }
  window.studyMusic = { showShared, onSync, onStop, late: () => (lastMusicMsg ? [lastMusicMsg, lastSync].filter(Boolean) : []) };
  if (store.get('music', '')) $('musicIn').value = store.get('music', '');
  setMusicUI();

  $('newInvite').addEventListener('click', () => {
    if (!confirm('초대 링크를 새로 바꿀까요?\n예전 링크와 예전 방은 더 이상 쓸 수 없고, 친구들에게 새 링크를 다시 보내야 해요.')) return;
    const list = getRooms(); const h = list.find((r) => r.mine); if (!h) return;
    const old = h.code; h.code = randomCode(); h.created = Date.now(); store.set('rooms', list);
    localStorage.removeItem('sr:trusted:' + old);
    $('newInvite').textContent = '바꿨어요. 방을 나갔다가 다시 들어가 새 링크를 보내 주세요';
    renderRooms();
  });
  $('clearTrusted').addEventListener('click', () => {
    Object.keys(localStorage).filter((k) => k.startsWith('sr:trusted:')).forEach((k) => localStorage.removeItem(k));
    $('clearTrusted').textContent = '지웠어요. 다음부터 다시 허락을 받아요';
  });
  window.addEventListener('game-change', () => { try { sendStatus(); renderMembers(); } catch (e) {} });
  window.addEventListener('room-title-change', (e) => {
    if (peer && !isHost) { $('netMsg').textContent = '공부방 이름은 방장만 바꿀 수 있어요.'; return; }
    applyTitle(e.detail);
    if (peer && isHost) broadcast();
  });
  renderTimer(); renderTotals();
  let dayNow = todayKey();
  setInterval(() => { if (todayKey() !== dayNow) { dayNow = todayKey(); renderTotals(); } }, 60000);
})();
