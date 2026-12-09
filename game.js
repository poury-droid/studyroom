// 귤귤 공부방 · 게임 모드
// 타이머만 켜 두면 경험치가 거의 안 쌓여요. 문제를 풀고, 한 양을 적고, 25분마다 한 일을 적어야 쌓여요.
(() => {
  const $ = (id) => document.getElementById(id);
  const store = {
    get(k, d) { try { const v = localStorage.getItem('sr:' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('sr:' + k, JSON.stringify(v)); } catch (e) {} }
  };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const today = () => ymd(new Date());
  const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return ymd(d); };

  // ---------- 저장 ----------
  const G = () => { const g = store.get('game', null) || {}; g.xp = +g.xp || 0; g.days = g.days || {}; g.got = Array.isArray(g.got) ? g.got : []; g.wrongs = Array.isArray(g.wrongs) ? g.wrongs : []; return g; };
  const save = (g) => { g.got = g.got.slice(-400); g.wrongs = g.wrongs.slice(-80); const ks = Object.keys(g.days).sort(); ks.slice(0, Math.max(0, ks.length - 120)).forEach((k) => delete g.days[k]); store.set('game', g); };
  const dayOf = (g, d) => (g.days[d] = Object.assign({ xp: 0, quiz: 0, amt: 0, logs: 0, checks: 0, focus: 0, quests: [] }, g.days[d] || {}));

  // ---------- 레벨 ----------
  const TITLES = ['귤 씨앗', '귤 새싹', '어린 귤나무', '꽃 핀 귤나무', '풋귤', '노란 귤', '반짝 귤', '귤 농장주', '귤의 달인', '전설의 귤'];
  const levelOf = (xp) => { let L = 1; while (xp >= 50 * L * (L + 1)) L++; return L; };
  const need = (L) => 50 * L * (L + 1);
  const title = (L) => TITLES[Math.min(TITLES.length - 1, Math.floor((L - 1) / 2))];

  // 하루를 '불 붙인 날'로 치는 기준: 오늘의 10문제를 다 풀었거나, 공부한 양을 적어 20점 이상 모았을 때
  const lit = (d) => !!d && (d.quiz >= 10 || d.amt >= 20);
  function streak() {
    const g = G(); let n = 0, freeze = 1; let d = today();
    if (!lit(g.days[d])) d = addDays(d, -1); // 오늘은 아직 기회가 있어요
    for (let i = 0; i < 400; i++) {
      if (lit(g.days[d])) n++;
      else if (freeze > 0 && n > 0 && lit(g.days[addDays(d, -1)])) { freeze--; } // 하루 빠져도 한 번은 지켜 줘요
      else break;
      d = addDays(d, -1);
      if (i % 7 === 6) freeze = 1;
    }
    return n;
  }

  // ---------- 경험치 ----------
  let toastT = 0;
  function toast(msg) { if (/레벨 업/.test(msg)) say('우와! ' + msg.replace('🎉 ', '') + ' 축하해!! 🎉'); const t = $('gToast'); if (!t) return; t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 2600); }
  let wasLit = null; const pts_lit_changed = () => { const l = lit(G().days[today()]); const ch = wasLit === false && l; wasLit = l; return ch; };
  function addXP(n, why, opt) {
    n = Math.max(0, Math.round(n)); if (!n) return;
    const g = G(); const L0 = levelOf(g.xp); const d = dayOf(g, today());
    g.xp += n; d.xp += n;
    if (opt) Object.keys(opt).forEach((k) => { d[k] = (d[k] || 0) + opt[k]; });
    checkQuests(g, d);
    save(g);
    const L1 = levelOf(g.xp);
    toast(L1 > L0 ? '🎉 레벨 업! Lv.' + L1 + ' ' + title(L1) : '+' + n + ' XP · ' + why);
    render(); if (pts_lit_changed()) greet();
    window.dispatchEvent(new Event('game-change'));
  }
  const QUESTS = [
    { id: 'quiz', name: '오늘의 10문제 풀기', ok: (d) => d.quiz >= 10 },
    { id: 'amt', name: '공부한 양 3번 적기', ok: (d) => d.logs >= 3 },
    { id: 'check', name: '25분 체크인 2번', ok: (d) => d.checks >= 2 }
  ];
  function checkQuests(g, d) {
    QUESTS.forEach((q) => { if (q.ok(d) && !d.quests.includes(q.id)) { d.quests.push(q.id); g.xp += 15; d.xp += 15; } });
  }

  const PER = { '문제': 2, '쪽': 1, '회': 40, 'Day': 15, '강': 10, '세트': 10 };
  window.addEventListener('amount-add', (e) => {
    const x = e.detail || {}; const n = Math.max(0, Math.min(500, +x.n || 0)); if (!n) return;
    const pts = Math.min(200, n * (PER[x.unit] || 1));
    addXP(pts, (x.task || '공부').slice(0, 14) + ' ' + n + (x.unit || ''), { amt: pts, logs: 1 });
  });
  window.addEventListener('block-done', (e) => {
    const id = e.detail && e.detail.id; if (!id) return;
    const g = G(); if (g.got.includes('b:' + id)) return; g.got.push('b:' + id); save(g);
    addXP(10, '할 일 완료');
  });

  // 25분 체크인: 집중 시간이 20분 쌓일 때마다 '방금 뭐 했어?'를 물어요. 한 줄을 적어야 인정돼요.
  window.addEventListener('study-focus', (e) => {
    const sec = Math.max(0, +(e.detail && e.detail.sec) || 0);
    const p = (store.get('gPend', 0) || 0) + sec; store.set('gPend', p);
    if (p >= 20 * 60) showCheck();
  });
  function showCheck() { const b = $('gCheck'); if (!b || !b.hidden) return; b.hidden = false; try { navigator.vibrate && navigator.vibrate(80); } catch (e) {} }
  function bindCheck() {
    $('gCheckForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('gCheckIn').value.trim();
      if (v.length < 4) { $('gCheckMsg').textContent = '무엇을 얼마나 했는지 한 줄만 적어 주세요. 예: 응용수리 12문제, 4개 틀림'; return; }
      const mins = Math.round((store.get('gPend', 0) || 0) / 60); store.set('gPend', 0);
      const log = store.get('gChecks:' + today(), []); log.push({ t: Date.now(), m: mins, v: v.slice(0, 80) }); store.set('gChecks:' + today(), log.slice(-30));
      $('gCheckIn').value = ''; $('gCheckMsg').textContent = ''; $('gCheck').hidden = true;
      addXP(15, '체크인 인정!', { checks: 1, focus: mins });
      renderChecks();
    });
    $('gCheckSkip').addEventListener('click', () => {
      store.set('gPend', 0); $('gCheck').hidden = true;
      toast('괜찮아요. 다음 25분은 딱 한 가지만 해 봐요 🍊');
    });
  }
  function renderChecks() {
    const ul = $('gChecks'); if (!ul) return; ul.textContent = '';
    store.get('gChecks:' + today(), []).slice(-5).reverse().forEach((c) => {
      const d = new Date(c.t); ul.append(el('li', null, String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ' · ' + c.v));
    });
  }

  // ---------- 오늘의 10문제 ----------
  const SUBJ = {
    ncs_com: { name: 'NCS 의사소통', p: '공기업 NCS 의사소통능력. 3~5문장 짜리 짧은 공문·보도자료·안내문 지문을 주고 내용 일치, 주제, 맞춤법·어휘, 문서 작성 원칙을 묻는 문제. 지문은 q 안에 넣어.' },
    ncs_math: { name: 'NCS 수리', p: '공기업 NCS 수리능력. 응용수리(거리·속력·시간, 농도, 일률, 원가·정가·할인, 경우의 수, 확률)와 간단한 자료해석(표 2~4행을 q 안에 텍스트로 주고 증감률·비율 계산). 1분 안에 풀 수 있는 수준. 숫자 계산이 정확한지 반드시 두 번 검산해.' },
    ncs_sol: { name: 'NCS 문제해결', p: '공기업 NCS 문제해결능력. 명제·삼단논법, 참·거짓 말하는 사람 찾기, 조건에 맞는 자리 배치·순서, 규칙 적용(요금표·선정 기준)을 묻는 문제. 조건은 q 안에 짧게.' },
    ncs_res: { name: 'NCS 자원관리', p: '공기업 NCS 자원관리능력. 출장비·회의실 대관비 계산, 시차·일정 맞추기, 성과급·평가 점수 합산으로 사람 고르기, 최소 비용 선택. 필요한 표는 q 안에 텍스트로 짧게.' },
    ncs_org: { name: 'NCS 조직이해', p: '공기업 NCS 조직이해능력. 조직도·결재 규정 읽기, 부서 업무 구분, 경영 전략(SWOT, 본원적 경쟁전략), 조직문화·조직구조(기능별·사업부제·매트릭스) 개념.' },
    hist: { name: '한국사', p: '한국사능력검정시험 심화 수준. 시대별 핵심 사건·인물·제도·문화유산. 사료형이면 짧은 사료를 q에 넣어. 사실이 확실한 것만 내.' },
    toeic: { name: '토익 Part 5', p: '토익 RC Part 5 단문 빈칸 채우기. q는 영어 문장에 빈칸(-------)을 넣고, 보기 4개는 품사·시제·전치사·접속사·어휘. 해설은 한국어로.' },
    jcg: { name: '정처기 실기', p: '정보처리기사 실기 빈출 개념(소프트웨어 공학, 데이터베이스 SQL, 운영체제, 네트워크, 보안 용어, 디자인 패턴, 테스트 기법)을 객관식으로. 코드 문제면 짧은 C/Java/Python 코드를 q에 넣고 출력값을 묻기.' }
  };
  const SYS = '너는 한국 공기업·자격시험 문제 출제자야. 실제 시험 수준의 객관식 문제를 정확하게 만들고, 정답이 하나뿐인지 확인한 뒤, 요청한 JSON만 출력해.';
  let quiz = null; // { subj, qs, i, right, combo, earned, review }

  function offlineMath(n) { // AI 키가 없어도 풀 수 있는 응용수리 (정답은 계산으로 만들어요)
    const r = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
    const mk = () => {
      const t = r(0, 3);
      if (t === 0) { const v = r(4, 12) * 5, h = r(2, 5); return { q: '시속 ' + v + 'km로 ' + h + '시간 30분 동안 달린 거리는 몇 km일까요?', a: v * h + v / 2, u: 'km' }; }
      if (t === 1) { const w = r(2, 6) * 100, c = r(5, 15), add = r(1, 4) * 100; return { q: '농도 ' + c + '% 소금물 ' + w + 'g에 물 ' + add + 'g을 더 넣으면 농도는 몇 %일까요? (소수점 첫째 자리까지)', a: Math.round(w * c / (w + add) * 10) / 10, u: '%' }; }
      if (t === 2) { const a = [6, 10, 12, 15, 20][r(0, 4)], b = [12, 15, 20, 30, 60][r(0, 4)]; const d = a * b / (a + b); if (d !== Math.round(d * 10) / 10) return mk(); return { q: '어떤 일을 A는 ' + a + '일, B는 ' + b + '일 만에 끝내요. 둘이 같이 하면 며칠 걸릴까요?', a: d, u: '일' }; }
      const p = r(2, 9) * 1000, up = r(2, 5) * 10, dc = r(1, 3) * 10; const sell = p * (1 + up / 100) * (1 - dc / 100);
      return { q: '원가 ' + p.toLocaleString() + '원인 물건에 ' + up + '% 이익을 붙여 정가를 정하고, 정가에서 ' + dc + '% 할인해 팔았어요. 판매가는 얼마일까요?', a: Math.round(sell), u: '원' };
    };
    const out = [];
    for (let i = 0; i < n; i++) {
      const x = mk(); const set = new Set([x.a]);
      while (set.size < 4) { const k = [0.8, 0.9, 1.1, 1.2, 1.25, 0.75][r(0, 5)]; const v = x.u === '%' ? Math.round(x.a * k * 10) / 10 : Math.round(x.a * k); if (v > 0) set.add(v); }
      const ch = [...set].sort(() => Math.random() - 0.5);
      out.push({ q: x.q, choices: ch.map((v) => v.toLocaleString() + x.u), answer: ch.indexOf(x.a), explain: '정답은 ' + x.a.toLocaleString() + x.u + '예요. 식을 세워 직접 계산해 보세요.' });
    }
    return out;
  }
  function validQs(arr) {
    return (Array.isArray(arr) ? arr : []).filter((x) => x && typeof x.q === 'string' && Array.isArray(x.choices) && x.choices.length >= 3 && x.choices.length <= 5 && Number.isInteger(x.answer) && x.answer >= 0 && x.answer < x.choices.length)
      .map((x) => ({ q: x.q.slice(0, 900), choices: x.choices.map((c) => String(c).slice(0, 200)), answer: x.answer, explain: String(x.explain || '').slice(0, 600) })).slice(0, 10);
  }
  async function makeQs(subj) {
    const cacheK = 'gQuiz:' + today() + ':' + subj;
    const cached = store.get(cacheK, null); if (cached && cached.length) return cached;
    if (!window.studyAI || !window.studyAI.hasKey()) {
      if (subj === 'ncs_math') return offlineMath(10);
      throw new Error('이 과목은 설정에서 Gemini 키(무료)를 넣으면 AI가 매일 새로 만들어 줘요. 키 없이도 "NCS 수리"는 바로 풀 수 있어요.');
    }
    const recent = (store.get('gRecent:' + subj, []) || []).slice(-15);
    const prompt = SUBJ[subj].p + '\n문제 10개를 만들어. 난이도는 쉬움 3, 보통 5, 어려움 2.\n' +
      (recent.length ? '최근에 낸 문제와 겹치지 않게: ' + recent.join(' / ') + '\n' : '') +
      '형식: {"questions":[{"q":"문제(지문 포함)","choices":["보기1","보기2","보기3","보기4"],"answer":정답 보기 번호(0부터),"explain":"왜 정답인지 2~3문장, 빨리 푸는 요령 1문장"}]}';
    const text = await window.studyAI.ask(prompt, SYS);
    let j = null; try { j = JSON.parse(text); } catch (e) { const m = /\{[\s\S]*\}/.exec(text); if (m) try { j = JSON.parse(m[0]); } catch (e2) {} }
    const qs = validQs(j && (j.questions || j));
    if (qs.length < 5) throw new Error('문제를 잘 못 만들었어요. 한 번 더 눌러 주세요.');
    store.set(cacheK, qs);
    store.set('gRecent:' + subj, recent.concat(qs.map((x) => x.q.replace(/\s+/g, ' ').slice(0, 30))).slice(-30));
    return qs;
  }
  async function startQuiz(subj) {
    const box = $('gQuiz'); box.hidden = false; box.textContent = ''; box.append(el('p', 'hint', subj === 'wrong' ? '오답 모으는 중…' : '귤귤이가 ' + SUBJ[subj].name + ' 문제 만드는 중… 🍊'));
    try {
      let qs;
      if (subj === 'wrong') {
        const g = G(); qs = g.wrongs.slice(-10).reverse();
        if (!qs.length) throw new Error('아직 틀린 문제가 없어요. 오늘의 10문제부터 풀어 봐요!');
      } else qs = await makeQs(subj);
      quiz = { subj, qs, i: 0, right: 0, combo: 0, earned: 0, review: subj === 'wrong' };
      showQ();
    } catch (e) { box.textContent = ''; box.append(el('p', 'hint', e.message || '인터넷 연결을 확인해 주세요.')); }
  }
  function showQ() {
    const box = $('gQuiz'); box.textContent = '';
    const q = quiz.qs[quiz.i];
    const head = el('div', 'gq-head'); head.append(el('span', null, (quiz.review ? '오답 다시 · ' : (SUBJ[quiz.subj] || {}).name + ' · ') + (quiz.i + 1) + ' / ' + quiz.qs.length), el('span', null, quiz.combo >= 2 ? '🔥 ' + quiz.combo + '연속' : ''));
    const bar = el('div', 'gq-bar'); const fi = el('i'); fi.style.width = Math.round(quiz.i / quiz.qs.length * 100) + '%'; bar.append(fi);
    const qt = el('p', 'gq-q', q.q);
    const list = el('div', 'gq-ch');
    q.choices.forEach((c, k) => {
      const b = el('button', 'gq-btn', '①②③④⑤'[k] + ' ' + c); b.type = 'button';
      b.addEventListener('click', () => answer(k, list));
      list.append(b);
    });
    box.append(head, bar, qt, list);
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
  function answer(k, list) {
    const q = quiz.qs[quiz.i]; const ok = k === q.answer;
    [...list.children].forEach((b, i) => { b.disabled = true; if (i === q.answer) b.classList.add('ok'); else if (i === k) b.classList.add('no'); });
    const g = G();
    if (ok) {
      quiz.right++; quiz.combo++;
      const pts = 10 + (quiz.combo >= 3 ? 5 : 0); quiz.earned += pts;
      if (quiz.review) g.wrongs = g.wrongs.filter((w) => w.q !== q.q);
    } else {
      quiz.combo = 0; quiz.earned += 2;
      if (!quiz.review && !g.wrongs.some((w) => w.q === q.q)) g.wrongs.push(q);
      if (Math.random() < 0.4) say(pick(LINES.wrong, Date.now()));
    }
    save(g);
    try { navigator.vibrate && navigator.vibrate(ok ? 30 : [40, 60, 40]); } catch (e) {}
    const fb = el('div', 'gq-fb ' + (ok ? 'ok' : 'no'));
    fb.append(el('b', null, ok ? (quiz.combo >= 3 ? '정답! 콤보 보너스 +5 🔥' : '정답! 🍊') : '아쉬워요. 오답노트에 넣어 둘게요'), el('p', null, q.explain || ''));
    const nx = el('button', 'btn primary wide', quiz.i + 1 < quiz.qs.length ? '다음 문제' : '결과 보기'); nx.type = 'button';
    nx.addEventListener('click', () => { quiz.i++; if (quiz.i < quiz.qs.length) showQ(); else finish(); });
    $('gQuiz').append(fb, nx); nx.focus();
  }
  function finish() {
    const n = quiz.qs.length, r = quiz.right;
    let bonus = 0;
    if (!quiz.review) { bonus += 20; if (r === n) bonus += 30; }
    const box = $('gQuiz'); box.textContent = '';
    box.append(el('p', 'gq-score', (r === n ? '💯 만점! ' : r >= n * 0.7 ? '🎉 ' : '🍊 ') + r + ' / ' + n),
      el('p', 'hint', r === n ? '완벽해요. 오늘 불 붙였어요!' : '틀린 ' + (n - r) + '문제는 "오답 다시"에서 다시 풀 수 있어요.'));
    const again = el('button', 'btn', '닫기'); again.type = 'button'; again.addEventListener('click', () => { box.hidden = true; });
    box.append(again);
    const done = quiz.review ? 0 : n;
    const sk = 'gDone:' + today() + ':' + quiz.subj; const first = !store.get(sk, false); store.set(sk, true);
    if (!quiz.review) window.dispatchEvent(new CustomEvent('quiz-done', { detail: { n } }));
    addXP(quiz.earned + (first ? bonus : 0), quiz.review ? '오답 복습' : '오늘의 10문제', first ? { quiz: done } : {});
    quiz = null;
  }


  // ---------- 이웃 친구: 매일 다른 동물 이웃이 놀러 와서 말을 걸어요 ----------
  const LINES = {
    hi: ['안녕! 오늘도 공부방에 왔구나 🍃', '어서 와! 오늘은 딱 10문제만 같이 풀자', '오늘 날씨 좋다~ 문제 몇 개 풀고 산책 갈래?', '왔다왔다! 폰은 저 멀리 두고 왔지?'],
    notLit: ['아직 오늘 🔥가 안 붙었어! 10문제면 금방이야', '시작이 제일 어려워. 딱 1문제만 풀어 보자', '25분만 같이 집중해 볼래? 끝나면 뭐 했는지 말해 줘'],
    lit: ['오늘 불 붙였다! 대단해 ✨', '오늘 한 거 다 봤어. 진짜 잘했어!', '이 정도면 오늘은 성공이야. 무리하지 말고 쉬어도 돼'],
    streak: ['벌써 {n}일 연속이야! 내 도토리 하나 줄게 🌰', '{n}일째 매일 오는 거 알아? 멋있다', '{n}일 연속! 이대로 시험장까지 가자'],
    wrong: ['틀린 문제는 보물이야. 오답 다시에 모아 놨어', '틀려도 괜찮아. 여기서 틀린 게 시험장에선 맞을 거야'],
    late: ['벌써 밤이네. 오늘은 체크인 하나만 하고 자자 🌙', '늦었어~ 내일의 너한테 맡기고 푹 자'],
    tap: ['간지러워!', '나도 NCS 공부해 볼까… 아 너무 어려워', '토익 800점 가자!', '오늘 뭐 먹었어? 나는 사과 🍎', '쉬는 날엔 같이 낚시하자 🎣', '문제 풀다 막히면 1분 넘기기 전에 해설 보기!']
  };
  const pick = (arr, seed) => arr[Math.abs(seed) % arr.length];
  function neighborKey() {
    const A = window.studyAvatar; if (!A) return '';
    const keys = A.keys.filter((k) => k !== A.mine());
    const s = today().split('-').reduce((a, x) => a * 31 + (+x), 7);
    return keys[s % keys.length];
  }
  let tapN = 0;
  function say(text) { const b = $('gSay'); if (b) b.textContent = text; }
  function greet() {
    const A = window.studyAvatar; const k = neighborKey(); if (!A || !k || !$('gNb')) return;
    $('gNbAv').innerHTML = A.svg(k, 'av'); $('gNbName').textContent = A.name(k);
    const g = G(); const d = g.days[today()]; const st = streak(); const h = new Date().getHours(); const seed = Date.now() / 60000 | 0;
    let line;
    if (lit(d)) line = st >= 2 && seed % 2 ? pick(LINES.streak, seed).replace('{n}', st) : pick(LINES.lit, seed);
    else if (h >= 23 || h < 4) line = pick(LINES.late, seed);
    else if (d && d.xp) line = pick(LINES.notLit, seed);
    else line = pick(LINES.hi, seed);
    say(line);
  }

  // ---------- 화면 ----------
  function render() {
    if (!$('gLv')) return;
    const g = G(); const L = levelOf(g.xp); const lo = L > 1 ? need(L - 1) : 0, hi = need(L);
    $('gLv').textContent = 'Lv.' + L + ' ' + title(L);
    $('gXp').textContent = (g.xp - lo) + ' / ' + (hi - lo) + ' XP';
    $('gBar').style.width = Math.round((g.xp - lo) / (hi - lo) * 100) + '%';
    const st = streak(); const d = g.days[today()] || {};
    $('gFire').textContent = '🔥 ' + st + '일';
    $('gFire').classList.toggle('off', !lit(d));
    $('gFireHint').textContent = lit(d) ? '오늘 불 붙였어요!' : '오늘 10문제를 풀거나 공부한 양(20문제쯤)을 적으면 불이 붙어요';
    const ul = $('gQuests'); ul.textContent = '';
    QUESTS.forEach((q) => {
      const ok = q.ok(Object.assign({ quiz: 0, logs: 0, checks: 0 }, d));
      const li = el('li', ok ? 'ok' : ''); li.append(el('span', null, ok ? '✅' : '⬜'), el('span', null, q.name), el('small', null, '+15'));
      ul.append(li);
    });
    $('gTodayXp').textContent = '오늘 ' + (d.xp || 0) + ' XP';
    $('gWrongN').textContent = g.wrongs.length ? '(' + g.wrongs.length + ')' : '';
  }
  function build() {
    const sub = $('gSubjects'); if (!sub) return;
    Object.keys(SUBJ).forEach((k) => { const b = el('button', 'chip', SUBJ[k].name); b.type = 'button'; b.addEventListener('click', () => startQuiz(k)); sub.append(b); });
    const w = el('button', 'chip', '오답 다시 '); w.type = 'button'; w.append(el('span', null)); w.lastChild.id = 'gWrongN'; w.addEventListener('click', () => startQuiz('wrong')); sub.append(w);
    bindCheck(); render(); renderChecks();
    setTimeout(greet, 0);
    $('gNbAv').addEventListener('click', () => { tapN++; say(pick(LINES.tap, tapN + (Date.now() / 1000 | 0))); $('gNbAv').classList.remove('hop'); void $('gNbAv').offsetWidth; $('gNbAv').classList.add('hop'); });
    if ((store.get('gPend', 0) || 0) >= 20 * 60) showCheck();
  }
  window.addEventListener('data-synced', () => { render(); renderChecks(); });
  window.studyGame = { level: () => levelOf(G().xp), streak };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build); else build();
})();
