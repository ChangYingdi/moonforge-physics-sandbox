/* 月球工坊 MOONFORGE — 原创 2D 物理沙盒
 * 手写刚体物理引擎（圆 + 旋转矩形，SAT 碰撞，冲量 + 摩擦 + 恢复系数），
 * 零外部依赖、零网络请求，离线可玩。 */
'use strict';

/* ---------------- 基础 ---------------- */
const W = 1280, H = 800;                 // 逻辑世界尺寸
const GROUND_H = 64;                      // 月面厚度
const FLOOR_Y = H - GROUND_H;             // 地面顶面 y
const PX_PER_M = 10;                      // 10px = 1m（塔高换算）
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const $ = (id) => document.getElementById(id);

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const rand = mulberry32(20261129);

/* ---------------- 音效（WebAudio 合成，无音频文件） ---------------- */
const Sound = {
  ctx: null, on: true,
  ensure() {
    if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* 无音频也照常玩 */ } }
    if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume();
  },
  blip(freq, dur, type, vol) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type || 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.ctx.destination);
    o.start(t); o.stop(t + dur);
  },
  thud(v) { this.blip(70 + v * 40, 0.12, 'triangle', Math.min(0.15, 0.03 + v * 0.05)); },
  boom() { this.blip(55, 0.5, 'sawtooth', 0.22); this.blip(38, 0.7, 'sine', 0.25); },
  pop() { this.blip(520, 0.08, 'square', 0.06); },
  win() { [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.blip(f, 0.25, 'sine', 0.12), i * 110)); },
};

/* ---------------- 物体 ---------------- */
let nextId = 1;
const MATERIALS = {
  ball:    { shape: 'circle', r: 26, density: 0.9,  rest: 0.82, fric: 0.45, color: '#ff5d73', name: '橡胶球' },
  box:     { shape: 'box', w: 62, h: 62, density: 1.0, rest: 0.25, fric: 0.6,  color: '#c98f4e', name: '木箱' },
  plank:   { shape: 'box', w: 150, h: 20, density: 0.8, rest: 0.2,  fric: 0.7,  color: '#a9713a', name: '木板' },
  steel:   { shape: 'box', w: 140, h: 26, density: 2.6, rest: 0.08, fric: 0.55, color: '#9fb4c7', name: '钢梁' },
  ice:     { shape: 'box', w: 56, h: 56, density: 0.9, rest: 0.35, fric: 0.03, color: '#7fe3ff', name: '冰块' },
  balloon: { shape: 'circle', r: 30, density: 0.25, rest: 0.6, fric: 0.3,  color: '#ffd166', name: '气球', float: true },
  meteor:  { shape: 'circle', r: 34, density: 3.2, rest: 0.15, fric: 0.4,  color: '#ff7a3c', name: '陨石' },
};

function makeBody(kind, x, y, opts) {
  const m = MATERIALS[kind], o = opts || {};
  const area = m.shape === 'circle' ? Math.PI * m.r * m.r : m.w * m.h;
  const mass = Math.max(0.5, area * m.density / 1000);
  const b = {
    id: nextId++, kind, shape: m.shape, x, y,
    vx: o.vx || 0, vy: o.vy || 0,
    angle: o.angle !== undefined ? o.angle : (rand() - 0.5) * 0.12,
    av: o.av || 0, mass, invMass: 1 / mass,
    rest: m.rest, fric: m.fric, color: m.color, float: !!m.float,
    r: m.r || 0, w: m.w || 0, h: m.h || 0,
    inertia: 0, invInertia: 0, isStatic: false,
    bornAt: performance.now(), trail: [], still: 0, sleeping: false,
  };
  b.inertia = m.shape === 'circle' ? 0.5 * mass * m.r * m.r : mass * (m.w * m.w + m.h * m.h) / 12;
  b.invInertia = 1 / b.inertia;
  return b;
}
function makeStaticBox(x, y, w, h, angle) {
  const b = { id: nextId++, kind: 'static', shape: 'box', x, y, vx: 0, vy: 0, angle: angle || 0, av: 0,
    mass: Infinity, invMass: 0, rest: 0.3, fric: 0.7, color: '#3a4470', float: false,
    r: 0, w, h, inertia: Infinity, invInertia: 0, isStatic: true, bornAt: 0, trail: [] };
  return b;
}

/* ---------------- 世界状态 ---------------- */
const world = {
  bodies: [], statics: [], particles: [],
  gravity: { x: 0, y: 1.62 * 60 },          // 月球默认：1.62 m/s² → px/s²（×60）
  gravityPreset: 'moon', gravityScale: 1,
  paused: false, slowmo: false, time: 0,
  wind: 0, windT: 0, shake: 0,
  spawnKind: 'ball', mode: 'spawn',        // spawn | grab | meteor | blast | wind | erase
  challenge: 'free', challengeState: null,
  towerLineY: 360,                          // 高塔挑战红线
  stats: { count: 0, height: 0, intact: 100 },
};
// 静态边界：地面 + 左右墙 + 一块斜坡
world.statics.push(makeStaticBox(W / 2, FLOOR_Y + GROUND_H / 2, W + 200, GROUND_H, 0));
world.statics.push(makeStaticBox(-20, H / 2, 40, H * 2, 0));
world.statics.push(makeStaticBox(W + 20, H / 2, 40, H * 2, 0));
world.statics.push(makeStaticBox(1000, FLOOR_Y - 30, 240, 22, -0.28)); // 右侧跳板
world.statics.push(makeStaticBox(905, FLOOR_Y - 26, 18, 52, 0));       // 跳板支柱

const GRAVITY_PRESETS = {
  moon: { y: 1.62 * 60, label: '月球 1.62' },
  earth: { y: 9.8 * 60, label: '地球 9.8' },
  jupiter: { y: 24.8 * 60, label: '木星 24.8' },
  zero: { y: 0, label: '零重力' },
  anti: { y: -1.62 * 60, label: '反重力' },
};
function applyGravity() {
  const p = GRAVITY_PRESETS[world.gravityPreset];
  world.gravity.y = p.y * world.gravityScale;
  world.gravity.x = 0;
}

/* ---------------- 碰撞（SAT + 冲量） ---------------- */
function boxVerts(b) {
  const c = Math.cos(b.angle), s = Math.sin(b.angle), hw = b.w / 2, hh = b.h / 2;
  return [
    { x: b.x + (-hw * c - -hh * s), y: b.y + (-hw * s + -hh * c) },
    { x: b.x + (hw * c - -hh * s), y: b.y + (hw * s + -hh * c) },
    { x: b.x + (hw * c - hh * s), y: b.y + (hw * s + hh * c) },
    { x: b.x + (-hw * c - hh * s), y: b.y + (-hw * s + hh * c) },
  ];
}
function projectVerts(vs, ax, ay) {
  let mn = Infinity, mx = -Infinity;
  for (const v of vs) { const d = v.x * ax + v.y * ay; if (d < mn) mn = d; if (d > mx) mx = d; }
  return [mn, mx];
}
function collideCircleCircle(a, b) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const d2 = dx * dx + dy * dy, r = a.r + b.r;
  if (d2 >= r * r || d2 === 0) return null;
  const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
  return { nx, ny, pen: r - d, px: a.x + nx * a.r, py: a.y + ny * a.r };
}
function collideCircleBox(c, b) {
  const cos = Math.cos(-b.angle), sin = Math.sin(-b.angle);
  const dx = c.x - b.x, dy = c.y - b.y;
  const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
  const hw = b.w / 2, hh = b.h / 2;
  const cx = clamp(lx, -hw, hw), cy = clamp(ly, -hh, hh);
  let nx, ny, pen, px, py;
  if (cx === lx && cy === ly) { // 圆心在矩形内：沿最短轴推出
    const pxd = hw - Math.abs(lx), pyd = hh - Math.abs(ly);
    if (pxd < pyd) { nx = lx > 0 ? 1 : -1; ny = 0; pen = pxd + c.r; }
    else { nx = 0; ny = ly > 0 ? 1 : -1; pen = pyd + c.r; }
    const c2 = Math.cos(b.angle), s2 = Math.sin(b.angle);
    const wx = nx * c2 - ny * s2, wy = nx * s2 + ny * c2;
    return { nx: wx, ny: wy, pen, px: c.x, py: c.y };
  }
  const ddx = lx - cx, ddy = ly - cy, d2 = ddx * ddx + ddy * ddy;
  if (d2 >= c.r * c.r) return null;
  const d = Math.sqrt(d2) || 0.001;
  const lnx = ddx / d, lny = ddy / d;
  const c2 = Math.cos(b.angle), s2 = Math.sin(b.angle);
  nx = lnx * c2 - lny * s2; ny = lnx * s2 + lny * c2;
  px = b.x + (cx * c2 - cy * s2); py = b.y + (cx * s2 + cy * c2);
  return { nx, ny, pen: c.r - d, px, py };
}
function collideBoxBox(a, b) {
  const va = boxVerts(a), vb = boxVerts(b);
  const axes = [];
  for (const ang of [a.angle, a.angle + Math.PI / 2, b.angle, b.angle + Math.PI / 2])
    axes.push({ x: Math.cos(ang), y: Math.sin(ang) });
  let minPen = Infinity, best = null;
  for (const ax of axes) {
    const [amn, amx] = projectVerts(va, ax.x, ax.y);
    const [bmn, bmx] = projectVerts(vb, ax.x, ax.y);
    const pen = Math.min(amx, bmx) - Math.max(amn, bmn);
    if (pen <= 0) return null;
    if (pen < minPen) { minPen = pen; best = ax; }
  }
  // 法线朝向 b
  let nx = best.x, ny = best.y;
  if ((b.x - a.x) * nx + (b.y - a.y) * ny < 0) { nx = -nx; ny = -ny; }
  // 接触点：伸进对方体内的顶点，全部取平均（只取最深两个会在左右之间跳，慢慢把塔推歪）
  const inside = (vs, box) => {
    const c = Math.cos(-box.angle), s = Math.sin(-box.angle);
    const out = [];
    for (const v of vs) {
      const dx = v.x - box.x, dy = v.y - box.y;
      const lx = dx * c - dy * s, ly = dx * s + dy * c;
      if (Math.abs(lx) <= box.w / 2 + 1 && Math.abs(ly) <= box.h / 2 + 1)
        out.push({ x: v.x, y: v.y, depth: Math.min(box.w / 2 - Math.abs(lx), box.h / 2 - Math.abs(ly)) });
    }
    return out;
  };
  const cands = [...inside(va, b), ...inside(vb, a)];
  let px, py;
  if (cands.length) {
    // 全部候选点取平均：只取最深两个会在左右之间跳，慢慢把塔推歪
    px = cands.reduce((s, p) => s + p.x, 0) / cands.length;
    py = cands.reduce((s, p) => s + p.y, 0) / cands.length;
  } else { px = (a.x + b.x) / 2; py = (a.y + b.y) / 2; }
  return { nx, ny, pen: minPen, px, py };
}
function collide(a, b) {
  if (a.shape === 'circle' && b.shape === 'circle') return collideCircleCircle(a, b);
  if (a.shape === 'circle' && b.shape === 'box') { const m = collideCircleBox(a, b); return m ? { nx: -m.nx, ny: -m.ny, pen: m.pen, px: m.px, py: m.py } : null; }
  if (a.shape === 'box' && b.shape === 'circle') return collideCircleBox(b, a);
  return collideBoxBox(a, b);
}
function solveManifold(a, b, m) {
  const wasSleepA = a.sleeping, wasSleepB = b.sleeping;
  const rxA = m.px - a.x, ryA = m.py - a.y, rxB = m.px - b.x, ryB = m.py - b.y;
  const vAx = a.vx - a.av * ryA, vAy = a.vy + a.av * rxA;
  const vBx = b.vx - b.av * ryB, vBy = b.vy + b.av * rxB;
  const rvx = vBx - vAx, rvy = vBy - vAy;
  const vn = rvx * m.nx + rvy * m.ny;
  const invSum = a.invMass + b.invMass;
  if (invSum === 0) return;
  // 撞醒睡着的物体
  if (vn < -50) { a.sleeping = false; a.still = 0; b.sleeping = false; b.still = 0; }
  // 位置修正（防穿透）
  const corr = Math.max(m.pen - 0.5, 0) * 0.8 / invSum;
  a.x -= m.nx * corr * a.invMass; a.y -= m.ny * corr * a.invMass;
  b.x += m.nx * corr * b.invMass; b.y += m.ny * corr * b.invMass;
  if (vn > 0) return; // 已分离
  const rnA = rxA * m.ny - ryA * m.nx, rnB = rxB * m.ny - ryB * m.nx;
  const denom = invSum + rnA * rnA * a.invInertia + rnB * rnB * b.invInertia;
  const e = vn < -60 ? Math.min(a.rest, b.rest) : 0; // 慢速接触不弹，避免抖动
  const jn = -(1 + e) * vn / denom;
  const ix = m.nx * jn, iy = m.ny * jn;
  a.vx -= ix * a.invMass; a.vy -= iy * a.invMass; a.av -= (rxA * iy - ryA * ix) * a.invInertia;
  b.vx += ix * b.invMass; b.vy += iy * b.invMass; b.av += (rxB * iy - ryB * ix) * b.invInertia;
  // 摩擦：用法向冲量之后的接触点速度重算（旧速度会凭空造能量）
  const wAx = a.vx - a.av * ryA, wAy = a.vy + a.av * rxA;
  const wBx = b.vx - b.av * ryB, wBy = b.vy + b.av * rxB;
  const wvx = wBx - wAx, wvy = wBy - wAy;
  const tx = -m.ny, ty = m.nx;
  const vt = wvx * tx + wvy * ty;
  const mu = Math.sqrt(a.fric * b.fric);
  let jt = -vt / denom;
  jt = clamp(jt, -mu * jn, mu * jn);
  const fx = tx * jt, fy = ty * jt;
  a.vx -= fx * a.invMass; a.vy -= fy * a.invMass; a.av -= (rxA * fy - ryA * fx) * a.invInertia;
  b.vx += fx * b.invMass; b.vy += fy * b.invMass; b.av += (rxB * fy - ryB * fx) * b.invInertia;
  // 睡着的物体没被撞醒时，不攒速度（否则醒来瞬间带着旧速度弹出去）
  if (wasSleepA && a.sleeping) { a.vx = 0; a.vy = 0; a.av = 0; }
  if (wasSleepB && b.sleeping) { b.vx = 0; b.vy = 0; b.av = 0; }
  if (vn < -90 && !a.isStatic && !b.isStatic) Sound.thud(Math.min(1, -vn / 500));
}

/* ---------------- 物理步进 ---------------- */
function stepPhysics(dt) {
  const bs = world.bodies;
  for (const b of bs) {
    if (b.sleeping) continue; // 睡着的物体不动，等撞醒或被抓
    if (b.float) { // 气球：浮力向上 + 大阻力
      b.vy -= world.gravity.y * 1.55 * dt * (world.gravity.y >= 0 ? 1 : -1) * (world.gravity.y === 0 ? 0 : 1);
      if (world.gravity.y === 0) b.vy -= 40 * dt;
      b.vy = clamp(b.vy, -160, 160);
      b.vx *= (1 - 1.6 * dt);
    } else {
      b.vx += world.gravity.x * dt;
      b.vy += world.gravity.y * dt;
      b.vx += world.wind * dt;
    }
    // 空气阻力
    b.vx *= (1 - 0.12 * dt); b.vy *= (1 - 0.02 * dt); b.av *= (1 - 0.6 * dt);
    b.x += b.vx * dt; b.y += b.vy * dt; b.angle += b.av * dt;
    // 速度上限，防数值爆炸
    const sp = Math.hypot(b.vx, b.vy);
    if (sp > 1400) { b.vx *= 1400 / sp; b.vy *= 1400 / sp; }
    // 静止入睡：慢速 + 不转超过 0.5 秒就睡着，塔不再抖；气球不睡
    if (!b.float && sp < 12 && Math.abs(b.av) < 0.2) {
      b.still += dt;
      if (b.still > 0.5) { b.sleeping = true; b.vx = 0; b.vy = 0; b.av = 0; }
    } else b.still = 0;
    // 运动轨迹（画拖影用）
    if (sp > 220) { b.trail.push({ x: b.x, y: b.y }); if (b.trail.length > 7) b.trail.shift(); }
    else if (b.trail.length) b.trail.shift();
  }
  // 抓手弹簧
  if (grab.body) {
    const b = grab.body;
    const gx = grab.x - (b.x + grab.rx), gy = grab.y - (b.y + grab.ry);
    // 抓点速度
    const pvx = b.vx - b.av * grab.ry, pvy = b.vy + b.av * grab.rx;
    const fx = gx * 42 - pvx * 9, fy = gy * 42 - pvy * 9;
    b.vx += fx * dt * b.invMass * 60; b.vy += fy * dt * b.invMass * 60;
    b.av += (grab.rx * fy - grab.ry * fx) * dt * b.invInertia * 60;
  }
  // 碰撞：3 轮迭代
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < bs.length; i++) {
      for (let j = i + 1; j < bs.length; j++) {
        const m = collide(bs[i], bs[j]);
        if (m) solveManifold(bs[i], bs[j], m);
      }
      for (const s of world.statics) {
        const m = collide(bs[i], s);
        if (m) solveManifold(bs[i], s, m);
      }
    }
  }
  // 顶部反重力时别让物体飞出画面太远
  for (const b of bs) {
    if (b.y < -400) { b.y = -400; b.vy = Math.abs(b.vy) * 0.4; }
    if (b.y > H + 400) { b.y = H + 400; b.vy = -Math.abs(b.vy) * 0.4; }
  }
  world.time += dt;
}

/* ---------------- 特效：粒子 / 陨石 / 爆炸 / 风 ---------------- */
function burst(x, y, n, color, speed) {
  for (let i = 0; i < n; i++) {
    const a = rand() * Math.PI * 2, s = (0.3 + rand() * 0.7) * (speed || 320);
    world.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 60, life: 0.6 + rand() * 0.5, max: 1, color, size: 2 + rand() * 4 });
  }
}
function explode(x, y, power) {
  const R = 260;
  for (const b of world.bodies) {
    const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy) || 1;
    if (d < R) {
      b.sleeping = false; b.still = 0; // 炸醒睡着的物体，否则速度加上也不动
      const f = (1 - d / R) * (power || 900);
      b.vx += (dx / d) * f; b.vy += (dy / d) * f - 120;
      b.av += (rand() - 0.5) * 8;
    }
  }
  burst(x, y, 42, '#ffb347', 420); burst(x, y, 24, '#ff5d73', 300);
  world.shake = 14; Sound.boom();
}
function spawnMeteor(x) {
  const m = makeBody('meteor', x !== undefined ? x : 120 + rand() * (W - 240), -40, { vx: (rand() - 0.5) * 120, vy: 260 });
  m.angle = rand() * 6; world.bodies.push(m);
  return m;
}
function gust(dir) {
  world.wind = (dir || 1) * 420; world.windT = 1.4;
  for (const b of world.bodies) { b.sleeping = false; b.still = 0; } // 风吹醒所有物体
  for (let i = 0; i < 26; i++)
    world.particles.push({ x: rand() * W, y: 60 + rand() * (H - 200), vx: (dir || 1) * (500 + rand() * 300), vy: 0, life: 0.9, max: 0.9, color: '#7fe3ff', size: 2, streak: true });
}

/* ---------------- 建造 / 挑战开场 ---------------- */
function spawnAt(kind, x, y) {
  if (world.bodies.length >= 220) { flash('物体太多啦（上限 220），先清掉一些'); return null; }
  const b = makeBody(kind, clamp(x, 40, W - 40), clamp(y, 40, FLOOR_Y - 30));
  world.bodies.push(b); Sound.pop();
  return b;
}
function clearBodies() { world.bodies = []; world.particles = []; grab.body = null; world.challengeState = null; hideResult(); }
/* 精确贴合的样板塔：钢梁底座 + 两箱一板交替，缝与缝对齐，站得稳 */
function buildDemoTower(cx, rows) {
  world.bodies.push(makeBody('steel', cx, FLOOR_Y - 13, { angle: 0 }));
  for (let r = 0; r < rows; r++) {
    // 每层行高 = 箱高 62 + 板厚 20 = 82，缝缝对齐
    world.bodies.push(makeBody('box', cx - 31, FLOOR_Y - 57 - r * 82, { angle: 0 }));
    world.bodies.push(makeBody('box', cx + 31, FLOOR_Y - 57 - r * 82, { angle: 0 }));
    world.bodies.push(makeBody('plank', cx, FLOOR_Y - 98 - r * 82, { angle: 0 }));
  }
}
function openingLayout() {
  clearBodies();
  // 一座小样板塔 + 几个球：开场即有东西在动
  buildDemoTower(430, 2);
  world.bodies.push(makeBody('ice', 430, FLOOR_Y - 218, { angle: 0 }));
  world.bodies.push(makeBody('ball', 430 + 190, 220, { vx: -60 }));
  world.bodies.push(makeBody('ball', 430 - 220, 160, { vx: 80 }));
  world.bodies.push(makeBody('balloon', 880, 420));
  world.bodies.push(makeBody('ice', 880, FLOOR_Y - 28, { angle: 0 }));
}
function challengeLayout(kind) {
  clearBodies();
  if (kind === 'tower') {
    for (let i = 0; i < 4; i++) world.bodies.push(makeBody('steel', 420, FLOOR_Y - 13 - i * 26, { angle: 0 }));
    world.bodies.push(makeBody('plank', 420, FLOOR_Y - 114, { angle: 0 })); // 正好落在 4 层钢梁顶上
    flash('地基已摆好，往上堆，超过红线并稳住 3 秒！');
  } else if (kind === 'meteor') {
    // 4 层墙：箱层 62 + 板层 20 交替，层层贴合
    const cx = 480;
    const layers = [
      { kind: 'box', y: FLOOR_Y - 31, n: 3 },
      { kind: 'plank', y: FLOOR_Y - 72, n: 1 },
      { kind: 'box', y: FLOOR_Y - 113, n: 3 },
      { kind: 'plank', y: FLOOR_Y - 154, n: 1 },
    ];
    for (const L of layers)
      for (let c = 0; c < L.n; c++)
        world.bodies.push(makeBody(L.kind, cx + (c - (L.n - 1) / 2) * 70, L.y, { angle: 0 }));
    world.bodies.push(makeBody('balloon', 820, 300));
    startMeteorRain();
    flash('陨石雨来了！顶住 10 颗，完整度 ≥ 50% 就赢');
  } else if (kind === 'domino') {
    for (let i = 0; i < 12; i++)
      world.bodies.push(makeBody('plank', 240 + i * 62, FLOOR_Y - 75, { angle: Math.PI / 2 - 0.06 }));
    world.bodies.push(makeBody('ball', 130, FLOOR_Y - 26, { vx: 260 }));
    flash('球已经滚过去了，看多米诺倒多少！');
  }
  world.challenge = kind;
  $('challenge').value = kind;
  world.challengeState = { t: 0, steady: 0, meteorsLeft: kind === 'meteor' ? 10 : 0, meteorTimer: 1.2, snap: null };
  if (kind === 'meteor') world.challengeState.snap = world.bodies.filter((b) => b.kind !== 'balloon').map((b) => ({ b, x: b.x, y: b.y }));
}
function startMeteorRain() { /* 由 challengeState.meteorTimer 驱动 */ }

/* ---------------- 挑战判定 ---------------- */
function towerHeightM() {
  let top = FLOOR_Y;
  for (const b of world.bodies) {
    if (b.kind !== 'box' && b.kind !== 'plank' && b.kind !== 'steel' && b.kind !== 'ice') continue; // 只算结构件：飞球/气球/陨石不算塔高
    const r = b.shape === 'circle' ? b.r : Math.hypot(b.w, b.h) / 2;
    top = Math.min(top, b.y - r * 0.7);
  }
  return Math.max(0, Math.round((FLOOR_Y - top) / PX_PER_M));
}
function intactPct() {
  const s = world.bodies.filter((b) => b.kind === 'box' || b.kind === 'plank' || b.kind === 'steel');
  if (!s.length) return 100;
  let ok = 0;
  for (const b of s) {
    // 完整度 = 没翻倒（倾斜 < ~57°）且没飞出画面；漂浮/滑动不算散架
    const ang = Math.abs(((b.angle % Math.PI) + Math.PI) % Math.PI);
    const tilt = Math.min(ang, Math.PI - ang);
    if (tilt < 1.0 && b.x > -50 && b.x < W + 50) ok++;
  }
  return Math.round((ok / s.length) * 100);
}
function updateChallenge(dt) {
  const cs = world.challengeState;
  if (!cs || world.challenge === 'free') return;
  cs.t += dt;
  if (world.challenge === 'tower') {
    const top = FLOOR_Y - towerHeightM() * PX_PER_M; // 与 HUD 同口径，不含气球/陨石
    if (top < world.towerLineY) { cs.steady += dt; if (cs.steady > 3) winChallenge(`塔顶冲过红线并稳住了 3 秒！塔高 ${towerHeightM()} m，完整度 ${intactPct()}%。`); }
    else cs.steady = 0;
  } else if (world.challenge === 'meteor') {
    cs.meteorTimer -= dt;
    if (cs.meteorsLeft > 0 && cs.meteorTimer <= 0) { spawnMeteor(); cs.meteorsLeft--; cs.lastSpawn = cs.t; cs.meteorTimer = 1.1 + rand() * 0.5; }
    if (cs.meteorsLeft === 0 && cs.t - (cs.lastSpawn || 0) > 4) {
      let ok = 0;
      for (const s of cs.snap) { if (Math.hypot(s.b.x - s.x, s.b.y - s.y) < 260) ok++; }
      const pct = cs.snap.length ? Math.round((ok / cs.snap.length) * 100) : 100;
      if (pct >= 50) winChallenge(`顶住了 10 颗陨石！结构完整度 ${pct}%，塔还立着。`);
      else failChallenge(`陨石雨后结构完整度只有 ${pct}%（要 ≥50%），再搭结实点！`);
      world.challengeState = null;
    }
  } else if (world.challenge === 'domino') {
    if (cs.t > 4) {
      const planks = world.bodies.filter((b) => b.kind === 'plank');
      const fallen = planks.filter((b) => { const a = Math.abs(((b.angle % Math.PI) + Math.PI) % Math.PI); return Math.min(a, Math.PI - a) > 0.5 || Math.abs(b.y - (FLOOR_Y - 75)) > 40; }).length;
      const pct = planks.length ? Math.round((fallen / planks.length) * 100) : 0;
      if (pct >= 80) winChallenge(`多米诺 ${fallen}/${planks.length} 块全倒了（${pct}%）！`);
      else failChallenge(`只倒了 ${fallen}/${planks.length} 块（${pct}%），间距再调密一点。`);
      world.challengeState = null;
    }
  }
}
function winChallenge(text) {
  Sound.win();
  $('result-title').textContent = '🏆 挑战完成！';
  $('result-text').textContent = text + `（塔高 ${towerHeightM()} m · 完整度 ${intactPct()}% · 物体 ${world.bodies.length} 个）`;
  $('result').hidden = false;
  world.challengeState = null;
}
function failChallenge(text) {
  $('result-title').textContent = '💥 挑战失败';
  $('result-text').textContent = text;
  $('result').hidden = false;
}
function hideResult() { $('result').hidden = true; }

/* ---------------- 输入 ---------------- */
const grab = { body: null, x: 0, y: 0, rx: 0, ry: 0 };
const pointer = { x: 0, y: 0, down: false, lastSpawn: 0 };
let view = { scale: 1, ox: 0, oy: 0 };
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  const cx = (e.clientX - r.left - view.ox) / view.scale;
  const cy = (e.clientY - r.top - view.oy) / view.scale;
  return { x: clamp(cx, 0, W), y: clamp(cy, 0, H) };
}
function bodyAt(x, y) {
  for (let i = world.bodies.length - 1; i >= 0; i--) {
    const b = world.bodies[i];
    if (b.shape === 'circle') { if (Math.hypot(x - b.x, y - b.y) <= b.r + 6) return b; }
    else {
      const c = Math.cos(-b.angle), s = Math.sin(-b.angle);
      const lx = (x - b.x) * c - (y - b.y) * s, ly = (x - b.x) * s + (y - b.y) * c;
      if (Math.abs(lx) <= b.w / 2 + 4 && Math.abs(ly) <= b.h / 2 + 4) return b;
    }
  }
  return null;
}
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault(); Sound.ensure();
  const p = toWorld(e); pointer.down = true; pointer.x = p.x; pointer.y = p.y;
  canvas.setPointerCapture(e.pointerId);
  if (world.mode === 'spawn') { spawnAt(world.spawnKind, p.x, p.y); pointer.lastSpawn = performance.now(); }
  else if (world.mode === 'grab') {
    const b = bodyAt(p.x, p.y);
    if (b) { b.sleeping = false; b.still = 0; grab.body = b; grab.x = p.x; grab.y = p.y; grab.rx = p.x - b.x; grab.ry = p.y - b.y; }
  } else if (world.mode === 'meteor') spawnMeteor(p.x);
  else if (world.mode === 'blast') explode(p.x, p.y);
  else if (world.mode === 'wind') gust(p.x < W / 2 ? 1 : -1);
  else if (world.mode === 'erase') {
    const b = bodyAt(p.x, p.y);
    if (b) { world.bodies.splice(world.bodies.indexOf(b), 1); burst(p.x, p.y, 10, '#9aa5d6', 160); }
  }
});
canvas.addEventListener('pointermove', (e) => {
  const p = toWorld(e); pointer.x = p.x; pointer.y = p.y;
  if (grab.body) { grab.x = p.x; grab.y = p.y; }
  if (pointer.down && world.mode === 'spawn' && world.spawnKind === 'ball' && performance.now() - pointer.lastSpawn > 90)
    { spawnAt('ball', p.x, p.y); pointer.lastSpawn = performance.now(); }
});
function endPointer() { pointer.down = false; grab.body = null; }
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

/* ---------------- 工具栏 ---------------- */
function setMode(mode, btn) {
  world.mode = mode;
  document.querySelectorAll('#toolbar .tool').forEach((t) => t.classList.remove('active'));
  if (btn) btn.classList.add('active');
  document.querySelector(`.spawn[data-spawn="${world.spawnKind}"]`)?.classList.add('active');
}
document.querySelectorAll('.spawn').forEach((btn) => {
  btn.addEventListener('click', () => {
    world.spawnKind = btn.dataset.spawn; world.mode = 'spawn';
    document.querySelectorAll('.spawn').forEach((t) => t.classList.remove('active'));
    btn.classList.add('active');
  });
});
function bindTool(id, mode) {
  $(id).addEventListener('click', (e) => { setMode(mode, e.currentTarget); if (mode === 'meteor') flash('点画面任意处砸陨石'); });
}
bindTool('tool-grab', 'grab'); bindTool('tool-meteor', 'meteor'); bindTool('tool-blast', 'blast');
bindTool('tool-wind', 'wind'); bindTool('tool-erase', 'erase');
$('tool-wind').addEventListener('click', () => gust(1));
$('gravity').addEventListener('change', (e) => { world.gravityPreset = e.target.value; applyGravity(); });
$('gravity-scale').addEventListener('input', (e) => {
  world.gravityScale = e.target.value / 100;
  $('gravity-scale-val').textContent = e.target.value + '%';
  applyGravity();
});
$('challenge').addEventListener('change', (e) => { world.challenge = e.target.value; world.challengeState = null; });
$('btn-challenge').addEventListener('click', () => {
  const c = $('challenge').value;
  if (c === 'free') flash('自由建造不用摆开场，直接搭就行');
  else challengeLayout(c);
});
$('btn-pause').addEventListener('click', togglePause);
$('btn-step').addEventListener('click', () => { world.paused = true; $('btn-pause').textContent = '▶️ 继续'; stepPhysics(1 / 120); });
$('btn-slow').addEventListener('click', (e) => {
  world.slowmo = !world.slowmo;
  e.currentTarget.setAttribute('aria-pressed', String(world.slowmo));
  e.currentTarget.textContent = world.slowmo ? '🐢 慢动作中' : '🐢 慢动作';
});
$('btn-reset').addEventListener('click', () => { openingLayout(); flash('已回到开场布局'); });
$('btn-clear').addEventListener('click', () => { clearBodies(); flash('已清屏'); });
$('btn-sound').addEventListener('click', (e) => {
  Sound.on = !Sound.on;
  e.currentTarget.textContent = Sound.on ? '🔊 音效' : '🔇 静音';
});
$('result-close').addEventListener('click', hideResult);
function togglePause() {
  world.paused = !world.paused;
  $('btn-pause').textContent = world.paused ? '▶️ 继续' : '⏸️ 暂停';
}
let flashTimer = null;
function flash(text) {
  const b = $('banner'); b.textContent = text; b.hidden = false;
  clearTimeout(flashTimer); flashTimer = setTimeout(() => { b.hidden = true; }, 2600);
}
window.addEventListener('keydown', (e) => {
  if (e.target.tagName === 'SELECT' || e.target.tagName === 'INPUT') return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); togglePause(); }
  else if (k === 'r') { openingLayout(); }
  else if (k === 'c') { clearBodies(); }
  else if (k === 'g') setMode('grab', $('tool-grab'));
  else if (k === 'm') spawnMeteor(pointer.x || W / 2);
  else if (k === 'b') explode(pointer.x || W / 2, pointer.y || H / 2);
  else if (k === 'w') gust(1);
  else if (k === 'x') setMode('erase', $('tool-erase'));
  else if (k === 's') $('btn-slow').click();
  else if (k === '.') $('btn-step').click();
  else if (k === 'v') {
    const keys = Object.keys(GRAVITY_PRESETS);
    const i = (keys.indexOf(world.gravityPreset) + 1) % keys.length;
    world.gravityPreset = keys[i]; $('gravity').value = keys[i]; applyGravity();
    flash('重力：' + GRAVITY_PRESETS[keys[i]].label);
  } else if (['1', '2', '3', '4', '5', '6'].includes(k)) {
    const kinds = ['ball', 'box', 'plank', 'steel', 'ice', 'balloon'];
    world.spawnKind = kinds[+k - 1]; world.mode = 'spawn';
    document.querySelectorAll('.spawn').forEach((t) => t.classList.toggle('active', t.dataset.spawn === world.spawnKind));
  }
});

/* ---------------- 渲染 ---------------- */
const stars = Array.from({ length: 130 }, () => ({ x: rand() * W, y: rand() * H * 0.55, r: rand() * 1.6 + 0.4, tw: rand() * 6 }));
const craters = Array.from({ length: 9 }, () => ({ x: rand() * W, y: FLOOR_Y + 12 + rand() * 40, r: 14 + rand() * 30 }));
function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
  const s = Math.min(w / W, h / H);
  view.scale = s * dpr;
  view.ox = (canvas.width - W * view.scale) / 2;
  view.oy = (canvas.height - H * view.scale) / 2;
}
window.addEventListener('resize', resize);

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function drawBody(b) {
  ctx.save();
  ctx.translate(b.x, b.y); ctx.rotate(b.angle);
  // 运动拖影
  if (b.trail.length > 1) {
    ctx.strokeStyle = b.color; ctx.globalAlpha = 0.25; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(b.trail[0].x - b.x, b.trail[0].y - b.y);
    for (const t of b.trail) ctx.lineTo(t.x - b.x, t.y - b.y);
    ctx.stroke(); ctx.globalAlpha = 1;
  }
  if (b.shape === 'circle') {
    if (b.kind === 'balloon') {
      ctx.strokeStyle = '#e8ecff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, b.r); ctx.lineTo(0, b.r + 34); ctx.stroke();
      ctx.fillStyle = '#8a6d2f';
      ctx.beginPath(); ctx.moveTo(-12, b.r + 34); ctx.lineTo(12, b.r + 34); ctx.lineTo(0, b.r + 48); ctx.closePath(); ctx.fill();
    }
    const g = ctx.createRadialGradient(-b.r * 0.35, -b.r * 0.35, b.r * 0.1, 0, 0, b.r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, b.color); g.addColorStop(1, shade(b.color, -40));
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.lineWidth = 2; ctx.stroke();
    if (b.kind === 'meteor') { // 陨石坑纹
      ctx.fillStyle = 'rgba(0,0,0,.35)';
      ctx.beginPath(); ctx.arc(-b.r * 0.3, -b.r * 0.2, b.r * 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(b.r * 0.35, b.r * 0.3, b.r * 0.16, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,255,255,.75)';
    ctx.beginPath(); ctx.arc(-b.r * 0.35, -b.r * 0.4, b.r * 0.18, 0, Math.PI * 2); ctx.fill();
  } else {
    ctx.fillStyle = b.color;
    roundRect(-b.w / 2, -b.h / 2, b.w, b.h, Math.min(7, b.h / 2 - 1));
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.4)'; ctx.lineWidth = 2; ctx.stroke();
    if (b.kind === 'steel') { // 铆钉
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) { ctx.beginPath(); ctx.arc(sx * (b.w / 2 - 10), sy * (b.h / 2 - 6), 3, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.fillRect(-b.w / 2 + 6, -2, b.w - 12, 4);
    } else if (b.kind === 'plank' || b.kind === 'box') { // 木纹
      ctx.strokeStyle = 'rgba(0,0,0,.22)'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(-b.w / 2 + 6, 0); ctx.lineTo(b.w / 2 - 6, 0); ctx.stroke();
    } else if (b.kind === 'ice') {
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      ctx.beginPath(); ctx.moveTo(-b.w / 4, -b.h / 2 + 4); ctx.lineTo(0, -b.h / 2 + 4); ctx.lineTo(-b.w / 6, b.h / 2 - 4); ctx.lineTo(-b.w / 3, b.h / 2 - 4); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255), b = clamp((n & 255) + amt, 0, 255);
  return `rgb(${r},${g},${b})`;
}
function render() {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#05070f'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(view.scale, 0, 0, view.scale, view.ox, view.oy);
  if (world.shake > 0.3) ctx.translate((rand() - 0.5) * world.shake, (rand() - 0.5) * world.shake);
  // 星空
  for (const s of stars) {
    ctx.globalAlpha = 0.4 + 0.6 * Math.abs(Math.sin(world.time * 0.7 + s.tw));
    ctx.fillStyle = '#dfe6ff';
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  // 地球（天上挂着）
  ctx.fillStyle = '#4f8ef7';
  ctx.beginPath(); ctx.arc(1120, 92, 42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#7ee787';
  ctx.beginPath(); ctx.arc(1108, 82, 12, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(1136, 104, 9, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,.35)';
  ctx.strokeStyle = 'rgba(255,255,255,.35)';
  ctx.beginPath(); ctx.arc(1120, 92, 46, 0.4, 1.8); ctx.stroke();
  // 高塔红线
  if (world.challenge === 'tower') {
    ctx.strokeStyle = '#ff5d73'; ctx.lineWidth = 3; ctx.setLineDash([14, 10]);
    ctx.beginPath(); ctx.moveTo(60, world.towerLineY); ctx.lineTo(W - 60, world.towerLineY); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#ff5d73'; ctx.font = 'bold 17px sans-serif';
    ctx.fillText('🏗️ 高塔目标线 — 堆到这条线以上并稳住 3 秒', 70, world.towerLineY - 10);
  }
  // 月面
  const gg = ctx.createLinearGradient(0, FLOOR_Y, 0, H);
  gg.addColorStop(0, '#8d8fa8'); gg.addColorStop(1, '#55576e');
  ctx.fillStyle = gg; ctx.fillRect(0, FLOOR_Y, W, GROUND_H);
  ctx.fillStyle = 'rgba(0,0,0,.25)';
  for (const c of craters) { ctx.beginPath(); ctx.ellipse(c.x, c.y, c.r, c.r * 0.35, 0, 0, Math.PI * 2); ctx.fill(); }
  // 斜坡（跳板 + 支柱，与 statics 里的角度/位置一致）
  ctx.save(); ctx.translate(1000, FLOOR_Y - 30); ctx.rotate(-0.28);
  ctx.fillStyle = '#3a4470'; roundRect(-120, -11, 240, 22, 6); ctx.fill(); ctx.restore();
  ctx.fillStyle = '#3a4470'; ctx.fillRect(896, FLOOR_Y - 52, 18, 52);
  // 抓手连线
  if (grab.body) {
    ctx.strokeStyle = '#7fe3ff'; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
    ctx.beginPath(); ctx.moveTo(grab.x, grab.y); ctx.lineTo(grab.body.x + grab.rx, grab.body.y + grab.ry); ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const b of world.bodies) drawBody(b);
  // 粒子
  for (const p of world.particles) {
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.color;
    if (p.streak) { ctx.fillRect(p.x, p.y, 34, 2); }
    else { ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.globalAlpha = 1;
  // 风向指示
  if (world.windT > 0) {
    ctx.fillStyle = '#7fe3ff'; ctx.font = 'bold 16px sans-serif';
    ctx.fillText(world.wind > 0 ? '🌬️ 阵风 →' : '🌬️ ← 阵风', 24, 40);
  }
}

/* ---------------- 主循环 ---------------- */
let last = performance.now(), acc = 0, fpsCount = 0, fpsTime = 0, fps = 60;
function frame(now) {
  requestAnimationFrame(frame);
  const dtReal = Math.min(0.05, (now - last) / 1000); last = now;
  fpsCount++; fpsTime += dtReal;
  if (fpsTime >= 0.5) { fps = Math.round(fpsCount / fpsTime); fpsCount = 0; fpsTime = 0; }
  if (!world.paused) {
    const scale = world.slowmo ? 0.35 : 1;
    acc += dtReal * scale;
    const step = 1 / 120;
    let n = 0;
    while (acc >= step && n < 12) { stepPhysics(step); acc -= step; n++; }
    if (n === 12) acc = 0;
    updateChallenge(dtReal * scale);
    if (world.windT > 0) { world.windT -= dtReal; if (world.windT <= 0) world.wind = 0; }
  }
  for (let i = world.particles.length - 1; i >= 0; i--) {
    const p = world.particles[i];
    p.x += p.vx * dtReal; p.y += p.vy * dtReal; p.vy += 200 * dtReal; p.life -= dtReal;
    if (p.life <= 0) world.particles.splice(i, 1);
  }
  if (world.shake > 0) world.shake *= 0.88;
  render();
  if (fpsTime === 0) updateStats();
}
let statTimer = 0;
function updateStats() {
  const now = performance.now();
  if (now - statTimer < 200) return;
  statTimer = now;
  $('stat-count').textContent = world.bodies.length;
  $('stat-height').textContent = towerHeightM() + ' m';
  $('stat-intact').textContent = intactPct() + '%';
  $('stat-fps').textContent = fps;
}

/* ---------------- 截图定妆（?shot=1..4，确定性场景） ---------------- */
function stageShot(n) {
  const rng = mulberry32(1000 + n);
  $('hint').hidden = true;
  const R = (a, b) => a + rng() * (b - a);
  clearBodies();
  if (n === 1) {
    // 建造中：半座混合材料塔 + 空中飞球 + 气球
    const cx = 560;
    buildDemoTower(cx, 2);
    world.bodies.push(makeBody('ice', cx, FLOOR_Y - 218, { angle: 0 }));
    world.bodies.push(makeBody('ball', cx - 260, 300, { vx: 190, vy: -40 }));
    world.bodies.push(makeBody('ball', cx + 300, 220, { vx: -210, vy: 30 }));
    world.bodies.push(makeBody('balloon', 950, 480));
    world.bodies.push(makeBody('box', 210, FLOOR_Y - 31, { angle: 0.2 }));
    runSteps(90);
    flash('建造中：木板 + 钢梁 + 冰块，球正在飞');
  } else if (n === 2) {
    // 陨石撞塔：高塔中段被撞、碎片飞散
    const cx = 520;
    for (let r = 0; r < 5; r++) {
      world.bodies.push(makeBody('box', cx - 31, FLOOR_Y - 57 - r * 82, { angle: 0 }));
      world.bodies.push(makeBody('box', cx + 31, FLOOR_Y - 57 - r * 82, { angle: 0 }));
      world.bodies.push(makeBody('plank', cx, FLOOR_Y - 98 - r * 82, { angle: 0 }));
    }
    world.bodies.push(makeBody('steel', cx, FLOOR_Y - 449, { angle: 0 })); // 塔顶钢梁盖
    const m = makeBody('meteor', cx + 150, 120, { vx: -160, vy: 420 });
    world.bodies.push(m);
    runSteps(95);
    burst(cx + 60, FLOOR_Y - 260, 30, '#ffb347', 380);
    flash('☄️ 陨石命中！高塔正在倒塌');
  } else if (n === 3) {
    // 零重力漂浮：气球 + 箱子 + 球悬在半空
    world.gravityPreset = 'zero'; $('gravity').value = 'zero'; applyGravity();
    for (let i = 0; i < 3; i++) world.bodies.push(makeBody('balloon', 300 + i * 260, 300 + R(-60, 60)));
    world.bodies.push(makeBody('box', 420, 480, { vx: 40, vy: -30, angle: 0.4 }));
    world.bodies.push(makeBody('ice', 760, 380, { vx: -50, vy: 20, angle: -0.3 }));
    world.bodies.push(makeBody('ball', 600, 240, { vx: 120, vy: 60 }));
    world.bodies.push(makeBody('ball', 900, 560, { vx: -90, vy: -50 }));
    world.bodies.push(makeBody('plank', 520, 620, { vx: 30, vy: -20, angle: 0.8 }));
    gust(1);
    runSteps(170);
    flash('🛰️ 零重力：所有东西都飘起来了');
  } else {
    // 成果：高塔冲过红线 + 挑战完成面板
    world.challenge = 'tower';
    buildDemoTower(500, 5); // 5 层：顶约 y=300，稳稳越过红线 360
    world.bodies.push(makeBody('balloon', 860, 300));
    world.bodies.push(makeBody('ball', 240, FLOOR_Y - 26, { angle: 0 }));
    runSteps(150);
    $('result-title').textContent = '🏆 挑战完成！';
    $('result-text').textContent = `塔顶冲过红线并稳住了 3 秒！塔高 ${towerHeightM()} m，完整度 ${intactPct()}%。`;
    $('result').hidden = false;
    flash('🏗️ 高塔建成！');
  }
  world.paused = true;
  $('btn-pause').textContent = '▶️ 继续';
  window.__shotReady = true;
}
function runSteps(n) {
  for (let i = 0; i < n; i++) stepPhysics(1 / 120);
}

/* ---------------- 启动 ---------------- */
applyGravity();
openingLayout();
resize();
const shot = new URLSearchParams(location.search).get('shot');
if (shot && ['1', '2', '3', '4'].includes(shot)) {
  stageShot(+shot);
} else {
  window.__shotReady = true;
  setTimeout(() => { $('hint').hidden = true; }, 12000); // 提示条 12 秒后自动收起
}
requestAnimationFrame(frame);
window.__game = { world, spawnAt, spawnMeteor, explode, towerHeightM, intactPct };
