// 화면 배치 계산 확인: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('./layout.js');

const WIDE = 16 / 9, TALL = 9 / 16;
const PHONE = [347, 568], PC = [1440, 750];
const hits = (a, b) => a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5;
const ratio = (r, cap) => (r.w - L.FRAME) / (r.h - L.FRAME - cap);
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.01, msg + ': ' + a + ' ≠ ' + b);
function inside(rects, W, H) {
  rects.forEach((r) => assert.ok(r.x >= -0.5 && r.y >= -0.5 && r.x + r.w <= W + 0.5 && r.y + r.h <= H + 0.5, JSON.stringify(r) + ' 가 ' + W + '×' + H + ' 밖'));
}

test('나란히: 세로·가로 영상이 섞여도 비율 그대로라 잘리지 않고, 겹치거나 넘치지 않는다', () => {
  for (const [W, H] of [PHONE, PC, [560, 700], [780, 260]]) {
    for (const ars of [[WIDE], [TALL], [WIDE, TALL], [TALL, TALL], [WIDE, TALL, 4 / 3], [WIDE, WIDE, TALL, TALL, WIDE, 4 / 3]]) {
      const p = L.grid(ars.map((ar) => ({ ar })), W, H);
      p.rects.forEach((r, i) => near(ratio(r, p.cap), ars[i], '비율'));
      inside(p.rects, W, p.height);
      p.rects.forEach((a, i) => p.rects.slice(i + 1).forEach((b) => assert.ok(!hits(a, b), '겹침')));
    }
  }
});

test('나란히: 가로 영상 하나는 폭이나 높이 중 하나를 꽉 채운다', () => {
  const p = L.grid([{ ar: WIDE }], ...PC);
  assert.ok(p.rects[0].w > PC[0] - 1 || p.rects[0].h > PC[1] - 1);
});

test('나란히: 폰에서 세로 영상 둘은 옆으로, 가로 영상 둘은 위아래로 놓는다', () => {
  const tall = L.grid([{ ar: TALL }, { ar: TALL }], ...PHONE).rects;
  const wide = L.grid([{ ar: WIDE }, { ar: WIDE }], ...PHONE).rects;
  assert.equal(tall[0].y, tall[1].y);
  assert.equal(wide[0].x, wide[1].x);
});

test('나란히: 좁은 칸에서는 이름표를 두 줄로 쓴다', () => {
  assert.equal(L.grid([{ ar: TALL }, { ar: TALL }], ...PHONE).cap, L.CAP_TALL);
  assert.equal(L.grid([{ ar: WIDE }], ...PC).cap, L.CAP);
});

test('나란히: 화면 공유는 순서와 상관없이 맨 위에 가장 크게 놓는다', () => {
  const p = L.grid([{ ar: WIDE }, { ar: WIDE, wide: true }, { ar: TALL }], ...PC);
  assert.equal(p.rects[1].y, 0);
  assert.ok(p.rects[1].w > p.rects[0].w * 2);
  inside(p.rects, PC[0], p.height);
  assert.ok(!hits(p.rects[0], p.rects[1]) && !hits(p.rects[1], p.rects[2]));
});

test('크게 보기: 폰에서 가로 영상이 크면 팝업은 그 아래에 놓여 영상을 가리지 않는다', () => {
  const p = L.focus(WIDE, [TALL], ...PHONE);
  assert.ok(!hits(p.main, p.pips[0]));
  assert.ok(p.pips[0].y >= p.main.h);
  inside([p.main, ...p.pips], PHONE[0], p.height);
});

test('크게 보기: PC에서 세로 영상이 크면 팝업은 옆 빈 곳에 놓인다', () => {
  const p = L.focus(TALL, [WIDE, TALL], ...PC);
  p.pips.forEach((r) => assert.ok(!hits(p.main, r)));
  assert.ok(!hits(p.pips[0], p.pips[1]));
  inside([p.main, ...p.pips], PC[0], p.height);
});

test('크게 보기: 겹칠 수밖에 없으면 큰 화면 안쪽 구석에 놓고 이름표는 가리지 않는다', () => {
  const p = L.focus(TALL, [TALL], ...PHONE);
  const capTop = p.main.y + p.main.h - p.cap;
  assert.ok(p.pips[0].y + p.pips[0].h <= capTop);
  assert.ok(p.pips[0].w * p.pips[0].h < p.main.w * p.main.h * 0.2);
});

test('크게 보기: 혼자면 팝업 없이 하나만 놓는다', () => {
  assert.deepEqual(L.focus(WIDE, [], ...PC).pips, []);
});

test('남는 폭: 채팅을 먼저 옆에 놓고, 그래도 넓으면 오른쪽 메뉴를 두 줄로 편다', () => {
  assert.deepEqual(L.spare(1440, 1400, true), { chat: 0, twoSide: false });
  const some = L.spare(1440, 1000, true);
  assert.ok(some.chat >= L.CHAT_MIN && !some.twoSide);
  const lots = L.spare(1440, 420, true);
  assert.ok(lots.chat >= L.CHAT_MIN && lots.twoSide);
});

test('남는 폭: 오른쪽 메뉴를 접었으면 두 줄로 펴지 않고 채팅에 넓게 준다', () => {
  assert.deepEqual(L.spare(1440, 740, false), { chat: L.CHAT_MAX, twoSide: false });
});

test('팝업 자리: 저장한 위치는 화면 크기가 바뀌어도 화면 안에 있다', () => {
  const r = { x: 0, y: 0, w: 120, h: 160 };
  const at = L.toSpot({ ...r, x: 880, y: 440 }, 1000, 600);
  assert.deepEqual(at, { x: 1, y: 1 });
  const moved = L.fromSpot(at, r, 347, 500);
  assert.deepEqual([moved.x, moved.y], [227, 340]);
  assert.deepEqual(L.fromSpot({ x: 5, y: -3 }, r, 347, 500), { ...r, x: 227, y: 0 });
});

test('팝업끼리: 옮겨 둔 팝업이 다른 팝업을 덮으면, 옮기지 않은 쪽이 빈 곳으로 비킨다', () => {
  const a = { x: 200, y: 300, w: 120, h: 100 }, b = { x: 210, y: 305, w: 120, h: 100 };
  const [a2, b2] = L.apart([a, b], [false, true], 400, 500);
  assert.deepEqual(b2, b);
  assert.ok(!hits(a2, b2));
  inside([a2], 400, 500);
});

test('팝업끼리: 덮지 않으면 그대로 두고, 빈 곳이 없어도 멈추지 않는다', () => {
  const a = { x: 0, y: 0, w: 100, h: 100 }, b = { x: 90, y: 0, w: 100, h: 100 };
  assert.deepEqual(L.apart([a, b], [true, true], 400, 400), [a, b]);
  assert.equal(L.apart([a, a], [true, true], 110, 110).length, 2);
});
