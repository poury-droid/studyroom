/* 구글 로그인 + 계획표 동기화 (Supabase)
 * - 로그인하면 이 기기의 계획·체크·분량·교재 진도·공부 기록(sr:로 시작하는 저장값)을 내 계정에 올려요.
 * - 다른 기기에서 로그인하면 계정에 있는 값을 받아와요. 바뀐 내용은 몇 초 안에 자동으로 올라가요.
 * - Claude API 키(sr:apiKey)는 계정에 올리지 않아요. 기기마다 따로 넣어요.
 */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const SKIP = new Set(['sr:apiKey', 'sr:gemKey', 'sr:linkedUser', 'sr:syncAt', 'sr:pinHash', 'sr:pinSalt']);
  const ok = window.SUPABASE_URL && window.SUPABASE_ANON_KEY && window.supabase && window.supabase.createClient;
  const setState = (t) => { const s = $('syncState'); if (s) s.textContent = t; };

  if (!ok) {
    $('loginBox').hidden = true;
    setState('로그인 안 함 · 이 기기에만 저장');
    return;
  }

  const sb = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
  });

  // 앱이 저장할 때마다 '바뀜' 표시를 해 두고, 몇 초마다 모아서 올려요.
  let user = null, dirty = false, applying = false, pushing = false;
  const oSet = Storage.prototype.setItem, oDel = Storage.prototype.removeItem;
  const watch = (k) => typeof k === 'string' && k.startsWith('sr:') && !SKIP.has(k);
  Storage.prototype.setItem = function (k, v) { oSet.call(this, k, v); if (this === window.localStorage && !applying && watch(k)) dirty = true; };
  Storage.prototype.removeItem = function (k) { oDel.call(this, k); if (this === window.localStorage && !applying && watch(k)) dirty = true; };

  function snapshot() {
    const out = {};
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (watch(k)) out[k] = localStorage.getItem(k); }
    return out;
  }
  function apply(remote, replace) {
    applying = true;
    try {
      if (replace) { const kill = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (watch(k) && !(k in remote)) kill.push(k); } kill.forEach((k) => oDel.call(localStorage, k)); }
      Object.keys(remote).forEach((k) => { if (watch(k) && typeof remote[k] === 'string') oSet.call(localStorage, k, remote[k]); });
    } finally { applying = false; }
    window.dispatchEvent(new Event('data-synced'));
  }

  async function push() {
    if (!user || pushing) return;
    pushing = true; dirty = false; setState('☁ 저장 중…');
    const at = new Date().toISOString();
    const { error } = await sb.from('user_data').upsert({ user_id: user.id, data: snapshot(), updated_at: at });
    pushing = false;
    if (error) { dirty = true; setState('☁ 저장 실패 · 다시 시도할게요'); return; }
    oSet.call(localStorage, 'sr:syncAt', at);
    setState('☁ 내 계정에 저장됨');
  }
  async function pull(first) {
    if (!user) return;
    setState('☁ 불러오는 중…');
    const { data, error } = await sb.from('user_data').select('data, updated_at').eq('user_id', user.id).maybeSingle();
    if (error) { setState('☁ 불러오기 실패 · 이 기기에는 저장돼요'); return; }
    const linked = localStorage.getItem('sr:linkedUser') === user.id;
    if (!data) { // 계정이 비어 있으면 이 기기 기록을 처음으로 올려요
      oSet.call(localStorage, 'sr:linkedUser', user.id); dirty = true; await push(); return;
    }
    const newer = !localStorage.getItem('sr:syncAt') || data.updated_at > localStorage.getItem('sr:syncAt');
    if (first && !linked) {
      apply(data.data || {}, false);              // 처음 연결한 기기: 계정 값 우선 + 이 기기에만 있던 값은 합쳐서
      oSet.call(localStorage, 'sr:linkedUser', user.id); dirty = true; await push();
    } else if (newer && !dirty) {
      apply(data.data || {}, true);               // 다른 기기에서 바뀐 내용 받기
      oSet.call(localStorage, 'sr:syncAt', data.updated_at); setState('☁ 내 계정에 저장됨');
    } else setState('☁ 내 계정에 저장됨');
  }

  function showUser() {
    const signed = !!user;
    $('googleBtn').hidden = signed; $('logoutBtn').hidden = !signed;
    const nm = signed ? (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || user.email : '';
    $('whoami').textContent = signed ? nm + ' 님으로 로그인됨 · 폰·PC 어디서나 같은 계획표' : '로그인하면 폰·PC 어디서나 같은 계획표를 써요';
    if (signed && nm && !$('jName').value) $('jName').value = String(nm).slice(0, 20);
    if (!signed) setState('로그인 안 함 · 이 기기에만 저장');
  }

  $('googleBtn').addEventListener('click', async () => {
    const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
    if (error) $('whoami').textContent = '구글 로그인을 시작하지 못했어요. 설정(SETUP-LOGIN.md)을 확인해 주세요.';
  });
  $('logoutBtn').addEventListener('click', async () => {
    if (dirty) await push();
    await sb.auth.signOut();
    // 같이 쓰는 기기일 수 있으니 이 기기의 내 기록은 지워요(계정에는 남아 있어요).
    const kill = []; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith('sr:')) kill.push(k); }
    applying = true; kill.forEach((k) => oDel.call(localStorage, k)); applying = false;
    location.href = location.pathname;
  });

  sb.auth.onAuthStateChange((event, session) => {
    const u = session && session.user ? session.user : null;
    if (u && (!user || user.id !== u.id)) { user = u; showUser(); pull(true); }
    else if (!u && user) { user = null; showUser(); }
    else if (!u) showUser();
  });

  setInterval(() => { if (dirty && user) push(); }, 3000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && user && !dirty) pull(false);
    if (document.visibilityState === 'hidden' && user && dirty) push();
  });
})();
