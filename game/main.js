'use strict';
// TUMBLEWORKS — a 2D physics sandbox yard.
// Particle-grid simulation on a canvas. No dependencies.
// This module exports startGame(); the page (game/index.html) calls it
// after the DOM is ready, and the TypeScript entrypoint (main.ts) also
// imports and calls it.

const CELL = 4;
const EMPTY = 0;
const SAND = 1;
const WATER = 2;
const WOOD = 3;
const STONE = 4;
const METAL = 5;
const FIRE = 6;
const OIL = 7;

const COLORS = [
  '',
  '#d9b64a',
  '#3f7fd0',
  '#8a5a28',
  '#8d8d8d',
  '#b9c1c9',
  '#ff7a1a',
  '#5a3d16',
];

let canvas = null;
let ctx = null;
let cols = 0;
let rows = 0;
let grid = new Uint8Array(0);
let life = new Uint8Array(0);
let seen = new Uint32Array(0);
let stepId = 0;
let chains = [];
let tool = 'sand';
let brush = 3;
let gravityStrength = 1;
let gravityDir = { x: 0, y: 1 };
let wind = 0;
let paused = false;
let started = false;
let frame = 0;
let anchor = null;
let mouse = { x: 0, y: 0 };
let isDown = false;
let lastCell = null;
let fps = 60;
let lastTime = 0;
let lastHud = 0;

function inBounds(x, y) {
  return x >= 0 && x < cols && y >= 0 && y < rows;
}

function idx(x, y) {
  return y * cols + x;
}

function setupGrid() {
  const newCols = Math.max(1, Math.floor(canvas.width / CELL));
  const newRows = Math.max(1, Math.floor(canvas.height / CELL));
  const newGrid = new Uint8Array(newCols * newRows);
  const newLife = new Uint8Array(newCols * newRows);
  const copyCols = Math.min(cols, newCols);
  const copyRows = Math.min(rows, newRows);
  for (let y = 0; y < copyRows; y++) {
    for (let x = 0; x < copyCols; x++) {
      const ni = y * newCols + x;
      const oi = y * cols + x;
      newGrid[ni] = grid[oi];
      newLife[ni] = life[oi];
    }
  }
  cols = newCols;
  rows = newRows;
  grid = newGrid;
  life = newLife;
  seen = new Uint32Array(newCols * newRows);
}

function resizeCanvas() {
  const stage = document.getElementById('stage');
  const w = stage.clientWidth;
  const h = stage.clientHeight;
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
    setupGrid();
  }
}

function tryMove(x, y, nx, ny) {
  if (!inBounds(nx, ny)) return false;
  const ni = idx(nx, ny);
  if (grid[ni] !== EMPTY) return false;
  const i = idx(x, y);
  grid[ni] = grid[i];
  life[ni] = life[i];
  grid[i] = EMPTY;
  life[i] = 0;
  seen[ni] = stepId;
  return true;
}

function trySwap(x, y, nx, ny) {
  if (!inBounds(nx, ny)) return false;
  const ni = idx(nx, ny);
  const other = grid[ni];
  if (other !== WATER && other !== OIL) return false;
  const i = idx(x, y);
  const otherLife = life[ni];
  grid[ni] = grid[i];
  life[ni] = life[i];
  grid[i] = other;
  life[i] = otherLife;
  seen[ni] = stepId;
  seen[i] = stepId;
  return true;
}

function windDrift(x, y) {
  if (wind === 0) return;
  if (Math.random() > Math.abs(wind) * 0.6) return;
  const dir = wind > 0 ? 1 : -1;
  tryMove(x, y, x + dir, y);
}

function igniteNeighbors(x, y) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  for (const d of dirs) {
    const nx = x + d[0];
    const ny = y + d[1];
    if (!inBounds(nx, ny)) continue;
    const ni = idx(nx, ny);
    const nm = grid[ni];
    if (nm === WOOD && Math.random() < 0.03) {
      grid[ni] = FIRE;
      life[ni] = 20 + Math.floor(Math.random() * 30);
    } else if (nm === OIL && Math.random() < 0.09) {
      grid[ni] = FIRE;
      life[ni] = 20 + Math.floor(Math.random() * 30);
    }
  }
}

function updateCell(x, y, i, m) {
  const g = gravityDir;
  const fall = Math.random() < Math.min(1, gravityStrength);
  if (m === SAND) {
    if (!fall) return;
    if (tryMove(x, y, x + g.x, y + g.y)) return;
    const px = -g.y;
    const py = g.x;
    const d = Math.random() < 0.5 ? 1 : -1;
    if (tryMove(x, y, x + g.x + px * d, y + g.y + py * d)) return;
    if (tryMove(x, y, x + g.x - px * d, y + g.y - py * d)) return;
    windDrift(x, y);
  } else if (m === WATER || m === OIL) {
    if (m === OIL && Math.random() < 0.45) return;
    if (!fall) return;
    if (tryMove(x, y, x + g.x, y + g.y)) return;
    const px = -g.y;
    const py = g.x;
    const d = Math.random() < 0.5 ? 1 : -1;
    if (tryMove(x, y, x + g.x + px * d, y + g.y + py * d)) return;
    if (tryMove(x, y, x + g.x - px * d, y + g.y - py * d)) return;
    const wdir = wind >= 0 ? 1 : -1;
    const pick = Math.random() < 0.5 + Math.abs(wind) * 0.5 ? wdir : -wdir;
    if (tryMove(x, y, x + px * pick, y + py * pick)) return;
    if (tryMove(x, y, x - px * pick, y - py * pick)) return;
    windDrift(x, y);
  } else if (m === FIRE) {
    life[i] = life[i] - 1;
    if (life[i] <= 0) {
      grid[i] = EMPTY;
      life[i] = 0;
      return;
    }
    const rx = -g.x;
    const ry = -g.y;
    if (fall) {
      if (tryMove(x, y, x + rx, y + ry)) return;
      const px = -ry;
      const py = rx;
      const d = Math.random() < 0.5 ? 1 : -1;
      if (tryMove(x, y, x + rx + px * d, y + ry + py * d)) return;
      if (tryMove(x, y, x + rx - px * d, y + ry - py * d)) return;
    }
    igniteNeighbors(x, y);
    windDrift(x, y);
  } else if (m === STONE || m === METAL) {
    if (!fall) return;
    if (tryMove(x, y, x + g.x, y + g.y)) return;
    if (trySwap(x, y, x + g.x, y + g.y)) return;
  }
}

function stepGrid() {
  stepId++;
  const g = gravityDir;
  let y0, y1, dy;
  if (g.y > 0) {
    y0 = rows - 1;
    y1 = -1;
    dy = -1;
  } else {
    y0 = 0;
    y1 = rows;
    dy = 1;
  }
  let x0, x1, dx;
  if (g.x > 0) {
    x0 = cols - 1;
    x1 = -1;
    dx = -1;
  } else if (g.x < 0) {
    x0 = 0;
    x1 = cols;
    dx = 1;
  } else {
    const fwd = (frame % 2) === 0;
    x0 = fwd ? 0 : cols - 1;
    x1 = fwd ? cols : -1;
    dx = fwd ? 1 : -1;
  }
  for (let y = y0; y !== y1; y += dy) {
    for (let x = x0; x !== x1; x += dx) {
      const i = y * cols + x;
      if (seen[i] === stepId) continue;
      const m = grid[i];
      if (m === EMPTY) continue;
      updateCell(x, y, i, m);
    }
  }
}

function makeChain(x1, y1, x2, y2, kind) {
  const dist = Math.hypot(x2 - x1, y2 - y1);
  if (dist < 4) return;
  const segments = Math.max(2, Math.round(dist / 14));
  const pts = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const px = x1 + (x2 - x1) * t;
    const py = y1 + (y2 - y1) * t;
    pts.push({ x: px, y: py, px: px, py: py, pinned: i === 0 || i === segments });
  }
  chains.push({ kind: kind, pts: pts, rest: dist / segments });
}

function updateChains() {
  const g = gravityStrength;
  const gx = gravityDir.x * 0.4 * g;
  const gy = gravityDir.y * 0.4 * g;
  const wx = wind * 0.3;
  for (const ch of chains) {
    for (const p of ch.pts) {
      if (p.pinned) continue;
      const vx = (p.x - p.px) * 0.99;
      const vy = (p.y - p.py) * 0.99;
      p.px = p.x;
      p.py = p.y;
      p.x += vx + wx + gx;
      p.y += vy + gy;
      // Resting on the floor should kill the downward velocity, so a
      // rope that lands stops jittering instead of sliding forever.
      if (p.y > canvas.height - 2) {
        p.y = canvas.height - 2;
        p.py = p.y;
      }
      if (p.y < 0) p.y = 0;
      if (p.x < 0) p.x = 0;
      if (p.x > canvas.width - 2) p.x = canvas.width - 2;
    }
    const iters = ch.kind === 'rope' ? 4 : 2;
    const stiff = ch.kind === 'rope' ? 1 : 0.4;
    for (let k = 0; k < iters; k++) {
      for (let i = 0; i < ch.pts.length - 1; i++) {
        const a = ch.pts[i];
        const b = ch.pts[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const d = Math.hypot(dx, dy) || 0.0001;
        const diff = (d - ch.rest) / d * stiff;
        const ox = dx * diff;
        const oy = dy * diff;
        if (!a.pinned && !b.pinned) {
          a.x += ox * 0.5;
          a.y += oy * 0.5;
          b.x -= ox * 0.5;
          b.y -= oy * 0.5;
        } else if (!a.pinned) {
          a.x += ox;
          a.y += oy;
        } else if (!b.pinned) {
          b.x -= ox;
          b.y -= oy;
        }
      }
    }
  }
}

function materialForTool(t) {
  if (t === 'sand') return SAND;
  if (t === 'water') return WATER;
  if (t === 'wood') return WOOD;
  if (t === 'stone') return STONE;
  if (t === 'metal') return METAL;
  if (t === 'fire') return FIRE;
  if (t === 'oil') return OIL;
  return EMPTY;
}

function stamp(cx, cy) {
  const r = brush;
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if (!inBounds(x, y)) continue;
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy > r * r) continue;
      const i = idx(x, y);
      if (tool === 'eraser') {
        grid[i] = EMPTY;
        life[i] = 0;
      } else {
        const m = materialForTool(tool);
        grid[i] = m;
        life[i] = m === FIRE ? 20 + Math.floor(Math.random() * 30) : 0;
      }
    }
  }
}

function eraseChains(mx, my) {
  const r = brush * CELL;
  for (let ci = chains.length - 1; ci >= 0; ci--) {
    const ch = chains[ci];
    let hit = false;
    for (const p of ch.pts) {
      if (Math.hypot(p.x - mx, p.y - my) <= r) {
        hit = true;
        break;
      }
    }
    if (hit) chains.splice(ci, 1);
  }
}

function stampAt(c) {
  stamp(c.x, c.y);
  if (tool === 'eraser') eraseChains(c.px, c.py);
}

function canvasPos(e) {
  const rect = canvas.getBoundingClientRect();
  return { x: e.clientX - rect.left, y: e.clientY - rect.top };
}

function cellFromEvent(e) {
  const p = canvasPos(e);
  return {
    x: Math.floor(p.x / CELL),
    y: Math.floor(p.y / CELL),
    px: p.x,
    py: p.y,
  };
}

function onMouseDown(e) {
  const c = cellFromEvent(e);
  mouse.x = c.px;
  mouse.y = c.py;
  if (tool === 'rope' || tool === 'spring') {
    if (!anchor) {
      anchor = { x: c.px, y: c.py };
    } else {
      makeChain(anchor.x, anchor.y, c.px, c.py, tool);
      anchor = null;
    }
    return;
  }
  isDown = true;
  lastCell = { x: c.x, y: c.y };
  stampAt(c);
}

function onMouseMove(e) {
  const c = cellFromEvent(e);
  mouse.x = c.px;
  mouse.y = c.py;
  if (!isDown) return;
  if (tool === 'rope' || tool === 'spring') return;
  const steps = Math.max(Math.abs(c.x - lastCell.x), Math.abs(c.y - lastCell.y), 1);
  for (let s = 1; s <= steps; s++) {
    const ix = Math.round(lastCell.x + (c.x - lastCell.x) * s / steps);
    const iy = Math.round(lastCell.y + (c.y - lastCell.y) * s / steps);
    stampAt({ x: ix, y: iy, px: ix * CELL, py: iy * CELL });
  }
  lastCell = { x: c.x, y: c.y };
}

function onMouseUp() {
  isDown = false;
  lastCell = null;
}

function drawSpring(pts) {
  ctx.strokeStyle = '#7fd0ff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    let ox = 0;
    let oy = 0;
    if (i > 0 && i < pts.length - 1) {
      const a = pts[i - 1];
      const b = pts[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const s = (i % 2 === 0 ? 1 : -1) * 4;
      ox = (-dy / len) * s;
      oy = (dx / len) * s;
    }
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x + ox, p.y + oy);
  }
  ctx.stroke();
}

function render() {
  ctx.fillStyle = '#101418';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const m = grid[y * cols + x];
      if (m === EMPTY) continue;
      let color = COLORS[m];
      if (m === FIRE) {
        const l = life[y * cols + x];
        color = l > 25 ? '#ffd23e' : (l > 12 ? '#ff7a1a' : '#e63e12');
      }
      ctx.fillStyle = color;
      ctx.fillRect(x * CELL, y * CELL, CELL, CELL);
    }
  }
  for (const ch of chains) {
    if (ch.kind === 'spring') {
      drawSpring(ch.pts);
    } else {
      ctx.strokeStyle = '#a97c50';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ch.pts.forEach(function (p, i) {
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
    }
  }
  if (anchor) {
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(anchor.x, anchor.y);
    ctx.lineTo(mouse.x, mouse.y);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function countParticles() {
  let n = 0;
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== EMPTY) n++;
  }
  return n;
}

function loop(t) {
  const dt = t - lastTime;
  lastTime = t;
  if (dt > 0 && dt < 250) {
    fps = fps * 0.9 + (1000 / dt) * 0.1;
  }
  if (!paused) {
    const subs = gravityStrength > 1.25 ? 2 : 1;
    for (let s = 0; s < subs; s++) stepGrid();
    updateChains();
    frame++;
  }
  render();
  if (t - lastHud > 200) {
    lastHud = t;
    const fpsEl = document.getElementById('fps');
    const countEl = document.getElementById('count');
    if (fpsEl) fpsEl.textContent = String(Math.round(fps));
    if (countEl) countEl.textContent = String(countParticles());
  }
  requestAnimationFrame(loop);
}

function wireUI() {
  document.querySelectorAll('[data-tool]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      tool = btn.getAttribute('data-tool');
      anchor = null;
      document.querySelectorAll('[data-tool]').forEach(function (b) {
        b.classList.toggle('active', b === btn);
      });
    });
  });
  const gravityRange = document.getElementById('gravityRange');
  const gravityVal = document.getElementById('gravityVal');
  gravityRange.addEventListener('input', function () {
    gravityStrength = parseFloat(gravityRange.value);
    gravityVal.textContent = gravityStrength.toFixed(1);
  });
  const gravityDirSel = document.getElementById('gravityDir');
  gravityDirSel.addEventListener('change', function () {
    const v = gravityDirSel.value;
    if (v === 'down') gravityDir = { x: 0, y: 1 };
    else if (v === 'up') gravityDir = { x: 0, y: -1 };
    else if (v === 'left') gravityDir = { x: -1, y: 0 };
    else gravityDir = { x: 1, y: 0 };
  });
  const windRange = document.getElementById('windRange');
  const windVal = document.getElementById('windVal');
  windRange.addEventListener('input', function () {
    wind = parseFloat(windRange.value);
    windVal.textContent = wind.toFixed(2);
  });
  const brushRange = document.getElementById('brushRange');
  const brushVal = document.getElementById('brushVal');
  brushRange.addEventListener('input', function () {
    brush = parseInt(brushRange.value, 10);
    brushVal.textContent = String(brush);
  });
  const pauseBtn = document.getElementById('pauseBtn');
  pauseBtn.addEventListener('click', function () {
    paused = !paused;
    pauseBtn.textContent = paused ? 'Resume' : 'Pause';
  });
  const clearBtn = document.getElementById('clearBtn');
  clearBtn.addEventListener('click', function () {
    grid.fill(EMPTY);
    life.fill(0);
    chains = [];
    anchor = null;
  });
  canvas.addEventListener('mousedown', onMouseDown);
  window.addEventListener('mousemove', onMouseMove);
  window.addEventListener('mouseup', onMouseUp);
  window.addEventListener('resize', resizeCanvas);
}

export function startGame() {
  if (started) return;
  started = true;
  canvas = document.getElementById('game');
  ctx = canvas.getContext('2d');
  resizeCanvas();
  wireUI();
  lastTime = performance.now();
  requestAnimationFrame(loop);
}
