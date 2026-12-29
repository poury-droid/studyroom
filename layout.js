/* 귤귤 공부방 · 화면 배치 계산
 * 영상 비율(ar = 가로 ÷ 세로)을 그대로 지키면서 주어진 폭·높이를 가장 크게 채우는 자리를 계산해요. 그래서 영상이 잘리지 않아요.
 * 화면을 건드리지 않는 계산만 있어요(확인: node --test).
 */
(() => {
  'use strict';
  const GAP = 12;          // 타일 사이
  const FRAME = 6;         // 타일 테두리(양쪽 3px씩)
  const CAP = 40;          // 영상 아래 이름표 높이
  const CAP_TALL = 66;     // 좁은 타일은 이름표를 두 줄로
  const CAP_MINI = 22;     // 작은 팝업 화면의 이름표
  const NARROW = 300;      // 이보다 좁으면 좁은 타일
  const MIN_VIDEO = 60;    // 사람이 많아도 영상 높이는 이보다 작아지지 않게, 대신 아래로 길어져요
  const SHARE_PART = 0.7;  // 화면 공유가 차지하는 높이
  const PIP_PART = 0.3, PIP_MIN = 104, PIP_MAX = 210; // 팝업 크기
  const PIP_INSET = 8;
  const CHAT_MIN = 300, CHAT_MAX = 420, CHAT_GAP = 16;
  const SIDE = 360, SIDE_GAP = 18; // 오른쪽 메뉴 폭

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const sum = (list) => list.reduce((a, b) => a + b, 0);

  // 하나를 W×H 안에 가장 크게
  function fit(ar, W, H, cap) {
    const v = Math.min((W - FRAME) / ar, H - FRAME - cap);
    return { w: v * ar + FRAME, h: v + FRAME + cap };
  }
  function splitRows(list, count) {
    const size = (k, left) => Math.ceil(left / (count - k));
    return Array.from({ length: count }).reduce(({ rows, rest }, _, k) => {
      const n = size(k, rest.length);
      return { rows: [...rows, rest.slice(0, n)], rest: rest.slice(n) };
    }, { rows: [], rest: list }).rows;
  }
  // 줄 수를 하나씩 늘려 보며 영상이 가장 커지는 배치를 골라요. 모든 영상의 높이는 같아요.
  function bestRows(ars, W, H, cap) {
    return ars.map((_, i) => {
      const rows = splitRows(ars, i + 1);
      const byWidth = Math.min(...rows.map((r) => (W - GAP * (r.length - 1) - FRAME * r.length) / sum(r)));
      const byHeight = (H - GAP * i) / (i + 1) - FRAME - cap;
      return { rows, v: Math.min(byWidth, Math.max(byHeight, MIN_VIDEO)) };
    }).reduce((a, b) => (b.v > a.v ? b : a));
  }
  function pack(ars, W, H, cap) {
    if (!ars.length) return { rects: [], height: 0, used: 0 };
    const { rows, v } = bestRows(ars, W, H, cap);
    const h = v + FRAME + cap;
    const width = (row) => sum(row) * v + FRAME * row.length + GAP * (row.length - 1);
    const rects = rows.flatMap((row, k) => row.map((ar, i) => ({
      x: (W - width(row)) / 2 + sum(row.slice(0, i)) * v + (FRAME + GAP) * i, y: k * (h + GAP), w: ar * v + FRAME, h
    })));
    return { rects, height: rows.length * h + GAP * (rows.length - 1), used: Math.max(...rows.map(width)) };
  }
  const isNarrow = (rects) => rects.some((r) => r.w < NARROW);

  // ---------- 나란히 ----------
  // tiles: [{ ar, wide }] — wide(화면 공유)는 맨 위에 크게, 나머지는 그 아래에
  function gridWith(tiles, W, H, cap) {
    const wide = tiles.filter((t) => t.wide), rest = tiles.filter((t) => !t.wide);
    if (!wide.length) return { cap, ...pack(tiles.map((t) => t.ar), W, H, cap) };
    const top = pack(wide.map((t) => t.ar), W, rest.length ? H * SHARE_PART : H, cap);
    const y = top.height + GAP;
    const low = pack(rest.map((t) => t.ar), W, H - y, cap);
    const rects = tiles.map((t) => (t.wide ? top.rects[wide.indexOf(t)] : { ...low.rects[rest.indexOf(t)], y: y + low.rects[rest.indexOf(t)].y }));
    return { cap, rects, height: rest.length ? y + low.height : top.height, used: Math.max(top.used, low.used) };
  }
  function grid(tiles, W, H) {
    const plan = gridWith(tiles, W, H, CAP);
    return isNarrow(plan.rects) ? gridWith(tiles, W, H, CAP_TALL) : plan;
  }

  // ---------- 크게 보기 + 작은 팝업 ----------
  // 팝업을 오른쪽 아래부터 줄(또는 칸)이 찰 때마다 넘기며 놓아요.
  function tray(pips, W, H, column) {
    return pips.reduce((s, p) => {
      const len = column ? p.h : p.w, thick = column ? p.w : p.h;
      const turn = s.along > 0 && s.along + len > (column ? H : W);
      const along = turn ? 0 : s.along, across = turn ? s.across + s.thick + GAP : s.across;
      const at = column ? { x: W - across - p.w, y: H - along - p.h } : { x: W - along - p.w, y: H - across - p.h };
      return { along: along + len + GAP, across, thick: turn ? thick : Math.max(s.thick, thick),
        rects: [...s.rects, { ...p, x: Math.max(0, at.x), y: Math.max(0, at.y) }] };
    }, { along: 0, across: 0, thick: 0, rects: [] }).rects;
  }
  function focus(mainAr, pipArs, W, H) {
    const cap = isNarrow([fit(mainAr, W, H, CAP)]) ? CAP_TALL : CAP;
    const m = fit(mainAr, W, H, cap);
    const center = (W - m.w) / 2;
    if (!pipArs.length) return { cap, main: { ...m, x: center, y: 0 }, pips: [], height: m.h, used: m.w };
    const unit = clamp(Math.min(W, H) * PIP_PART, PIP_MIN, PIP_MAX); // 비율이 달라도 넓이는 비슷하게
    const sizes = pipArs.map((ar) => ({ w: unit * Math.sqrt(ar) + FRAME, h: unit / Math.sqrt(ar) + FRAME + CAP_MINI }));
    const pw = Math.max(...sizes.map((p) => p.w)), ph = Math.max(...sizes.map((p) => p.h));
    if (W - m.w >= pw + GAP) { // 옆이 비면 그 자리에
      const x = Math.min(center, W - m.w - GAP - pw), height = Math.max(m.h, ph);
      return { cap, main: { ...m, x, y: 0 }, pips: tray(sizes, x + m.w + GAP + pw, height, true), height, used: m.w + GAP + pw };
    }
    const main = { ...m, x: center, y: 0 };
    if (H - m.h >= ph + GAP) { // 아래가 비면 그 자리에
      const height = m.h + GAP + ph;
      return { cap, main, pips: tray(sizes, W, height, false), height, used: m.w };
    }
    return { cap, main, pips: tray(sizes, center + m.w - PIP_INSET, m.h - cap - PIP_INSET, false), height: m.h, used: m.w };
  }

  // ---------- 남는 폭 채우기 ----------
  // 영상이 쓰고 남은 폭에 채팅을 먼저 옆으로 놓고, 그래도 넓으면 오른쪽 메뉴를 두 줄로 펴요.
  // canSplit: 오른쪽 메뉴가 옆에 펼쳐져 있는지
  function spare(W, used, canSplit) {
    const left = W - used;
    if (left < CHAT_MIN + CHAT_GAP) return { chat: 0, twoSide: false };
    const twoSide = canSplit && left - CHAT_MIN - CHAT_GAP >= SIDE + SIDE_GAP;
    return { chat: Math.min(CHAT_MAX, left - CHAT_GAP - (twoSide ? SIDE + SIDE_GAP : 0)), twoSide };
  }

  // ---------- 팝업 위치 기억 ----------
  // 픽셀 대신 '움직일 수 있는 범위의 몇 %'로 기억해서, 창 크기가 바뀌어도 화면 밖으로 나가지 않아요.
  const part = (at, room) => (room > 0 ? clamp(at / room, 0, 1) : 0);
  const toSpot = (r, W, H) => ({ x: part(r.x, W - r.w), y: part(r.y, H - r.h) });
  const fromSpot = (s, r, W, H) => ({ ...r, x: clamp(s.x, 0, 1) * Math.max(0, W - r.w), y: clamp(s.y, 0, 1) * Math.max(0, H - r.h) });

  // ---------- 팝업끼리 가리지 않게 ----------
  // 한 사람이 다른 팝업 뒤에 숨어 안 보이면 안 돼요. 직접 옮긴 팝업은 두고 나머지를 빈 곳으로 옮겨요.
  const COVERED = 0.4, SCAN_PX = 12;
  const shared = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const covers = (a, b) => shared(a, b) > COVERED * Math.min(a.w * a.h, b.w * b.h);
  function freeSpot(r, others, W, H) {
    if (!others.some((o) => covers(r, o))) return r;
    for (let y = H - r.h; y >= 0; y -= SCAN_PX) {
      for (let x = W - r.w; x >= 0; x -= SCAN_PX) {
        if (!others.some((o) => shared({ ...r, x, y }, o) > 0)) return { ...r, x, y };
      }
    }
    return r;
  }
  // kept[i]: 직접 옮긴 팝업인지
  function apart(rects, kept, W, H) {
    const all = rects.map((_, i) => i), turn = [...all.filter((i) => kept[i]), ...all.filter((i) => !kept[i])];
    const placed = turn.reduce((done, i) => new Map([...done, [i, freeSpot(rects[i], [...done.values()], W, H)]]), new Map());
    return all.map((i) => placed.get(i));
  }

  const api = { grid, focus, spare, apart, toSpot, fromSpot, FRAME, CAP, CAP_TALL, CAP_MINI, CHAT_MIN, CHAT_MAX, CHAT_GAP, SIDE, SIDE_GAP };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.studyLayout = api;
})();
