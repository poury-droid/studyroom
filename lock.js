/* 앱 잠금 PIN: 앱을 열 때와 5분 넘게 다른 곳에 있다가 돌아왔을 때 PIN을 물어봐요.
 * PIN은 그대로 저장하지 않고 소금(salt)을 친 SHA-256 값만 이 기기에 저장해요. */
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const get = (k) => { try { return JSON.parse(localStorage.getItem('sr:' + k) || 'null'); } catch (e) { return null; } };
  async function hash(pin, salt) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + ':' + pin));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  window.studyLock = {
    async setPin(pin) {
      if (!pin) { localStorage.removeItem('sr:pinHash'); localStorage.removeItem('sr:pinSalt'); return true; }
      if (!/^\d{4,8}$/.test(pin)) return false;
      const salt = Array.from(crypto.getRandomValues(new Uint8Array(12))).map((b) => b.toString(16).padStart(2, '0')).join('');
      localStorage.setItem('sr:pinSalt', JSON.stringify(salt)); localStorage.setItem('sr:pinHash', JSON.stringify(await hash(pin, salt)));
      return true;
    },
    hasPin: () => !!get('pinHash')
  };
  let fails = 0, waitUntil = 0, hiddenAt = 0;
  function lock() {
    if (!get('pinHash')) return;
    $('lockScreen').hidden = false; $('pinIn').value = ''; $('pinMsg').textContent = '';
    setTimeout(() => $('pinIn').focus(), 50);
  }
  $('pinForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (Date.now() < waitUntil) { $('pinMsg').textContent = Math.ceil((waitUntil - Date.now()) / 1000) + '초 뒤에 다시 해 주세요.'; return; }
    if (await hash($('pinIn').value, get('pinSalt') || '') === get('pinHash')) { fails = 0; $('lockScreen').hidden = true; return; }
    fails++; $('pinIn').value = '';
    if (fails >= 5) { waitUntil = Date.now() + 30000; fails = 0; $('pinMsg').textContent = '5번 틀려서 30초 동안 잠겨요.'; }
    else $('pinMsg').textContent = 'PIN이 맞지 않아요. (' + fails + '/5)';
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hiddenAt = Date.now();
    else if (hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000) lock();
  });
  lock();
})();
