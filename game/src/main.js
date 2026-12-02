// Prism Breaker — an original neon arena shooter.
// Steer the prism ship along the bottom of the arena, shatter waves of geometric
// invaders, chain combos, grab power-ups and survive the boss every fifth wave.
// Score sits at the top, lives in the top-right corner, the wave number at the
// top-left, and game over shows the final score with a restart prompt.
// No libraries, no network: one canvas, keyboard + mouse, deterministic shots.

const W = 960;
const H = 600;
const STEP = 1 / 60;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');

const params = new URLSearchParams(location.search);
const SHOT = params.get('shot');
const SEED = Number(params.get('seed') || 1) >>> 0;

// Small deterministic RNG (xoshiro-style) so ?shot= scenes repeat exactly.
function makeRng(seed) {
  let a = seed >>> 0 || 1;
  return function next() {
    a ^= a << 13; a >>>= 0;
    a ^= a >> 17;
    a ^= a << 5; a >>>= 0;
    return a / 4294967296;
  };
}
let rng = makeRng(SEED);
function rand(lo, hi) { return lo + rng() * (hi - lo); }
function pick(arr) { return arr[Math.floor(rng() * arr.length)]; }

const PALETTE = {
  bgTop: '#0a0d24', bgBot: '#05060f',
  grid: 'rgba(80,120,255,0.10)',
  ship: '#5df2ff', shipCore: '#eaffff', flame: '#ffb347',
  bullet: '#ffe66d',
  tri: '#ff5d8f', dia: '#b388ff', hex: '#4dffb8', boss: '#ff4d4d',
  star: '#cfe6ff', text: '#eef3ff', dim: '#8fa3d9', gold: '#ffd166',
};

const state = {
  mode: 'title', // title | play | over
  t: 0,
  score: 0,
  best: 0,
  lives: 3,
  wave: 1,
  combo: 0,
  comboT: 0,
  shake: 0,
  flash: 0,
  banner: '',
  bannerT: 0,
  ship: { x: W / 2, y: H - 64, vx: 0, r: 16, invuln: 0, fireT: 0, weapon: 1, weaponT: 0, shield: 0 },
  bullets: [],
  enemies: [],
  particles: [],
  pickups: [],
  stars: [],
  spawnT: 0,
  toSpawn: 0,
  boss: null,
};

function resetStars() {
  state.stars = [];
  for (let i = 0; i < 110; i++) {
    state.stars.push({ x: rand(0, W), y: rand(0, H), s: rand(0.6, 2.2), v: rand(8, 42) });
  }
}

function resetGame() {
  rng = makeRng(SEED);
  state.t = 0;
  state.score = 0;
  state.lives = 3;
  state.wave = 1;
  state.combo = 0;
  state.comboT = 0;
  state.shake = 0;
  state.flash = 0;
  state.ship = { x: W / 2, y: H - 64, vx: 0, r: 16, invuln: 0, fireT: 0, weapon: 1, weaponT: 0, shield: 0 };
  state.bullets = [];
  state.enemies = [];
  state.particles = [];
  state.pickups = [];
  state.boss = null;
  resetStars();
  startWave(1);
  state.mode = 'play';
}

function startWave(n) {
  state.wave = n;
  state.banner = n % 5 === 0 ? 'WAVE ' + n + ' — DREADNOUGHT' : 'WAVE ' + n;
  state.bannerT = 2.2;
  if (n % 5 === 0) {
    state.toSpawn = 0;
    state.boss = {
      kind: 'boss', x: W / 2, y: 92, r: 46, hp: 60 + n * 14, maxHp: 60 + n * 14,
      t: 0, fireT: 1.2, dir: 1, score: 1500,
    };
    state.enemies.push(state.boss);
  } else {
    state.boss = null;
    state.toSpawn = 6 + n * 3;
    state.spawnT = 0.4;
  }
}

function spawnEnemy() {
  const roll = rng();
  const kind = roll < 0.5 ? 'tri' : roll < 0.8 ? 'dia' : 'hex';
  const base = {
    tri: { r: 15, hp: 1, speed: rand(52, 78), score: 50 },
    dia: { r: 17, hp: 2, speed: rand(38, 56), score: 90 },
    hex: { r: 20, hp: 3, speed: rand(28, 40), score: 140 },
  }[kind];
  state.enemies.push({
    kind,
    x: rand(36, W - 36),
    y: -28,
    r: base.r,
    hp: base.hp + Math.floor(state.wave / 4),
    maxHp: base.hp + Math.floor(state.wave / 4),
    speed: base.speed * (1 + state.wave * 0.05),
    score: base.score,
    t: rand(0, Math.PI * 2),
    sway: rand(18, 46),
    fireT: rand(1.4, 3.2),
  });
}

function burst(x, y, color, n, speed) {
  for (let i = 0; i < n; i++) {
    const a = rand(0, Math.PI * 2);
    const v = rand(speed * 0.3, speed);
    state.particles.push({
      x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v,
      life: rand(0.35, 0.9), maxLife: 0.9, color, r: rand(1.5, 3.6),
    });
  }
}

function maybeDrop(x, y) {
  if (rng() > 0.16) return;
  const kind = pick(['triple', 'shield', 'life', 'rapid']);
  state.pickups.push({ kind, x, y, r: 11, t: 0 });
}

function fire() {
  const s = state.ship;
  const mk = (dx, vx) => state.bullets.push({ x: s.x + dx, y: s.y - 18, vx, vy: -520, r: 4, friendly: true });
  if (s.weapon >= 3) { mk(-11, -70); mk(0, 0); mk(11, 70); }
  else if (s.weapon === 2) { mk(-8, -26); mk(8, 26); }
  else mk(0, 0);
  burst(s.x, s.y - 20, PALETTE.flame, 2, 60);
}

// ---- input ---------------------------------------------------------------
const keys = new Set();
let mouseX = W / 2;
let mouseDown = false;
let useMouse = false;

addEventListener('keydown', (e) => {
  keys.add(e.key);
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
  if ((e.key === 'Enter' || e.key === ' ') && state.mode !== 'play') resetGame();
});
addEventListener('keyup', (e) => keys.delete(e.key));
canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouseX = ((e.clientX - rect.left) / rect.width) * W;
  useMouse = true;
});
canvas.addEventListener('pointerdown', () => {
  mouseDown = true;
  if (state.mode !== 'play') resetGame();
});
addEventListener('pointerup', () => { mouseDown = false; });

// ---- simulation ----------------------------------------------------------
function step(dt) {
  state.t += dt;
  for (const st of state.stars) {
    st.y += st.v * dt;
    if (st.y > H + 2) { st.y = -2; st.x = rand(0, W); }
  }
  if (state.bannerT > 0) state.bannerT -= dt;
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 14);
  if (state.flash > 0) state.flash = Math.max(0, state.flash - dt * 2.4);
  if (state.mode !== 'play') {
    updateParticles(dt);
    return;
  }

  const s = state.ship;
  // movement: arrows / A,D, or follow the pointer
  let move = 0;
  if (keys.has('ArrowLeft') || keys.has('a') || keys.has('A')) move -= 1;
  if (keys.has('ArrowRight') || keys.has('d') || keys.has('D')) move += 1;
  if (move !== 0) { s.x += move * 340 * dt; useMouse = false; }
  else if (useMouse) s.x += (mouseX - s.x) * Math.min(1, dt * 14);
  s.x = Math.max(24, Math.min(W - 24, s.x));
  if (s.invuln > 0) s.invuln -= dt;
  if (s.weaponT > 0) { s.weaponT -= dt; if (s.weaponT <= 0) s.weapon = 1; }
  if (state.comboT > 0) { state.comboT -= dt; if (state.comboT <= 0) state.combo = 0; }

  // firing
  const wantFire = mouseDown || keys.has(' ') || keys.has('z') || keys.has('Z');
  s.fireT -= dt;
  if (wantFire && s.fireT <= 0) {
    fire();
    s.fireT = s.weapon >= 2 ? 0.16 : 0.22;
  }

  // spawning
  if (state.toSpawn > 0) {
    state.spawnT -= dt;
    if (state.spawnT <= 0) {
      spawnEnemy();
      state.toSpawn -= 1;
      state.spawnT = Math.max(0.28, 0.85 - state.wave * 0.05);
    }
  } else if (state.enemies.length === 0) {
    startWave(state.wave + 1);
  }

  // bullets
  for (const b of state.bullets) { b.x += b.vx * dt; b.y += b.vy * dt; }
  state.bullets = state.bullets.filter((b) => b.y > -16 && b.y < H + 16 && b.x > -16 && b.x < W + 16);

  // enemies
  for (const e of state.enemies) {
    e.t += dt;
    if (e.kind === 'boss') {
      e.x += e.dir * 62 * dt;
      if (e.x > W - 90) e.dir = -1;
      if (e.x < 90) e.dir = 1;
      e.y = 92 + Math.sin(e.t * 0.9) * 16;
      e.fireT -= dt;
      if (e.fireT <= 0) {
        e.fireT = 1.1;
        for (const a of [-0.5, -0.25, 0, 0.25, 0.5]) {
          state.bullets.push({ x: e.x, y: e.y + 30, vx: Math.sin(a) * 170, vy: 200, r: 5, friendly: false });
        }
      }
    } else {
      e.y += e.speed * dt;
      e.x += Math.sin(e.t * 1.7) * e.sway * dt;
      e.x = Math.max(20, Math.min(W - 20, e.x));
      e.fireT -= dt;
      if (e.fireT <= 0 && e.y > 10 && e.y < H - 220) {
        e.fireT = rand(1.8, 3.4);
        state.bullets.push({ x: e.x, y: e.y + e.r, vx: 0, vy: 215, r: 4, friendly: false });
      }
    }
  }

  // collisions: friendly bullets vs enemies
  for (const b of state.bullets) {
    if (!b.friendly || b.dead) continue;
    for (const e of state.enemies) {
      if (e.dead) continue;
      const dx = b.x - e.x, dy = b.y - e.y;
      if (dx * dx + dy * dy < (b.r + e.r) * (b.r + e.r)) {
        b.dead = true;
        e.hp -= 1;
        burst(b.x, b.y, PALETTE.bullet, 3, 90);
        if (e.hp <= 0) killEnemy(e);
        break;
      }
    }
  }
  state.bullets = state.bullets.filter((b) => !b.dead);
  state.enemies = state.enemies.filter((e) => !e.dead && e.y < H + 40);

  // collisions: enemy bullets + bodies vs ship
  if (s.invuln <= 0) {
    for (const b of state.bullets) {
      if (b.friendly || b.dead) continue;
      const dx = b.x - s.x, dy = b.y - s.y;
      if (dx * dx + dy * dy < (b.r + s.r) * (b.r + s.r)) { b.dead = true; hitShip(); break; }
    }
    state.bullets = state.bullets.filter((b) => !b.dead);
  }
  if (state.mode === 'play' && s.invuln <= 0) {
    for (const e of state.enemies) {
      const dx = e.x - s.x, dy = e.y - s.y;
      if (dx * dx + dy * dy < (e.r + s.r) * (e.r + s.r)) {
        if (e.kind !== 'boss') e.dead = true;
        hitShip();
        break;
      }
    }
    state.enemies = state.enemies.filter((e) => !e.dead);
  }

  // pickups
  for (const p of state.pickups) {
    p.t += dt;
    p.y += 95 * dt;
    const dx = p.x - s.x, dy = p.y - s.y;
    if (dx * dx + dy * dy < (p.r + s.r + 6) * (p.r + s.r + 6)) {
      p.dead = true;
      applyPickup(p.kind);
    }
  }
  state.pickups = state.pickups.filter((p) => !p.dead && p.y < H + 20);

  updateParticles(dt);
}

function killEnemy(e) {
  e.dead = true;
  state.combo += 1;
  state.comboT = 2.4;
  const mult = 1 + Math.min(9, Math.floor(state.combo / 5)) * 0.25;
  state.score += Math.round(e.score * mult);
  const color = { tri: PALETTE.tri, dia: PALETTE.dia, hex: PALETTE.hex, boss: PALETTE.boss }[e.kind];
  burst(e.x, e.y, color, e.kind === 'boss' ? 60 : 16, e.kind === 'boss' ? 260 : 170);
  state.shake = Math.min(9, state.shake + (e.kind === 'boss' ? 9 : 2.2));
  if (e.kind === 'boss') { state.boss = null; state.flash = 0.8; }
  maybeDrop(e.x, e.y);
  announce('Score ' + state.score + ', wave ' + state.wave + ', lives ' + state.lives);
}

function hitShip() {
  const s = state.ship;
  if (s.shield > 0) {
    s.shield -= 1;
    s.invuln = 1.4;
    burst(s.x, s.y, PALETTE.ship, 14, 150);
    return;
  }
  state.lives -= 1;
  state.combo = 0;
  s.weapon = 1;
  s.invuln = 2;
  state.shake = 8;
  state.flash = 0.55;
  burst(s.x, s.y, PALETTE.ship, 26, 220);
  if (state.lives <= 0) {
    state.mode = 'over';
    state.best = Math.max(state.best, state.score);
    burst(s.x, s.y, PALETTE.flame, 60, 300);
  }
  announce('Hit. Lives ' + Math.max(0, state.lives));
}

function applyPickup(kind) {
  const s = state.ship;
  if (kind === 'triple') { s.weapon = 3; s.weaponT = 14; }
  else if (kind === 'rapid') { s.weapon = Math.max(2, s.weapon); s.weaponT = 14; }
  else if (kind === 'shield') s.shield = Math.min(3, s.shield + 1);
  else if (kind === 'life') state.lives = Math.min(5, state.lives + 1);
  state.score += 25;
  burst(s.x, s.y - 10, PALETTE.gold, 10, 110);
}

function updateParticles(dt) {
  for (const p of state.particles) {
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.vx *= 0.985; p.vy *= 0.985;
    p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
}

function announce(text) { statusEl.textContent = text; }

// ---- rendering -----------------------------------------------------------
function poly(x, y, r, sides, rot) {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = rot + (i / sides) * Math.PI * 2;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawShip() {
  const s = state.ship;
  if (state.mode === 'over') return;
  if (s.invuln > 0 && Math.floor(state.t * 14) % 2 === 0) ctx.globalAlpha = 0.35;
  // engine flame
  const flick = 10 + Math.sin(state.t * 31) * 3.5;
  ctx.fillStyle = PALETTE.flame;
  ctx.beginPath();
  ctx.moveTo(s.x - 6, s.y + 12); ctx.lineTo(s.x, s.y + 12 + flick); ctx.lineTo(s.x + 6, s.y + 12);
  ctx.closePath(); ctx.fill();
  // prism hull
  const grad = ctx.createLinearGradient(s.x, s.y - 22, s.x, s.y + 14);
  grad.addColorStop(0, PALETTE.shipCore);
  grad.addColorStop(0.45, PALETTE.ship);
  grad.addColorStop(1, '#1b7fbf');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(s.x, s.y - 22);
  ctx.lineTo(s.x + 17, s.y + 13);
  ctx.lineTo(s.x + 6, s.y + 7);
  ctx.lineTo(s.x - 6, s.y + 7);
  ctx.lineTo(s.x - 17, s.y + 13);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#07304a';
  ctx.beginPath(); ctx.arc(s.x, s.y - 4, 4.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PALETTE.shipCore;
  ctx.beginPath(); ctx.arc(s.x, s.y - 4, 2.2, 0, Math.PI * 2); ctx.fill();
  if (s.shield > 0) {
    ctx.strokeStyle = 'rgba(93,242,255,0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(s.x, s.y, s.r + 9 + Math.sin(state.t * 4) * 1.6, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawEnemy(e) {
  const color = { tri: PALETTE.tri, dia: PALETTE.dia, hex: PALETTE.hex, boss: PALETTE.boss }[e.kind];
  ctx.save();
  ctx.translate(e.x, e.y);
  ctx.rotate(e.t * (e.kind === 'dia' ? -0.9 : 0.7));
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.92;
  if (e.kind === 'tri') poly(0, 0, e.r, 3, -Math.PI / 2);
  else if (e.kind === 'dia') poly(0, 0, e.r, 4, 0);
  else if (e.kind === 'hex') poly(0, 0, e.r, 6, 0);
  else poly(0, 0, e.r, 8, 0);
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.fillStyle = 'rgba(5,6,15,0.55)';
  ctx.beginPath(); ctx.arc(0, 0, e.r * 0.42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.arc(0, 0, e.r * 0.16, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (e.maxHp > 1) {
    const w = e.r * 1.7;
    ctx.fillStyle = 'rgba(255,255,255,0.18)';
    ctx.fillRect(e.x - w / 2, e.y - e.r - 10, w, 4);
    ctx.fillStyle = color;
    ctx.fillRect(e.x - w / 2, e.y - e.r - 10, (w * e.hp) / e.maxHp, 4);
  }
}

function drawPickup(p) {
  const label = { triple: '3x', rapid: '>>', shield: 'S', life: '+' }[p.kind];
  ctx.fillStyle = PALETTE.gold;
  poly(p.x, p.y, p.r + Math.sin(p.t * 5) * 1.4, 4, p.t * 2);
  ctx.fill();
  ctx.fillStyle = '#231a00';
  ctx.font = 'bold 10px system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(label, p.x, p.y + 0.5);
}

function drawHud() {
  ctx.textBaseline = 'top';
  // score at the top, centred
  ctx.fillStyle = PALETTE.text;
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(String(state.score), W / 2, 10);
  ctx.fillStyle = PALETTE.dim;
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText('S C O R E', W / 2, 44);
  // wave number, top-left
  ctx.textAlign = 'left';
  ctx.fillStyle = PALETTE.text;
  ctx.font = '800 20px system-ui, sans-serif';
  ctx.fillText('WAVE ' + state.wave, 16, 12);
  ctx.fillStyle = PALETTE.dim;
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText(state.boss ? 'DREADNOUGHT' : 'LEFT ' + (state.enemies.length + state.toSpawn), 16, 38);
  // lives in the top-right corner, as little prisms
  ctx.textAlign = 'right';
  ctx.fillStyle = PALETTE.dim;
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillText('L I V E S', W - 16, 38);
  for (let i = 0; i < Math.max(0, state.lives); i++) {
    const x = W - 24 - i * 26, y = 22;
    ctx.fillStyle = PALETTE.ship;
    ctx.beginPath();
    ctx.moveTo(x, y - 9); ctx.lineTo(x + 8, y + 8); ctx.lineTo(x - 8, y + 8);
    ctx.closePath(); ctx.fill();
  }
  // combo meter
  if (state.combo >= 3) {
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.gold;
    ctx.font = '800 17px system-ui, sans-serif';
    ctx.fillText('COMBO x' + state.combo, W / 2, 62);
  }
  // wave banner
  if (state.bannerT > 0) {
    ctx.globalAlpha = Math.min(1, state.bannerT);
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.text;
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.fillText(state.banner, W / 2, H * 0.34);
    ctx.globalAlpha = 1;
  }
}

function drawTitle() {
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(4,5,14,0.55)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.ship;
  ctx.font = '900 74px system-ui, sans-serif';
  ctx.fillText('PRISM BREAKER', W / 2, H * 0.26);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillText('Shatter the waves. Chain the combo. Break the Dreadnought.', W / 2, H * 0.26 + 86);
  ctx.fillStyle = PALETTE.dim;
  ctx.font = '500 15px system-ui, sans-serif';
  ctx.fillText('Move: mouse or ← → / A D    Fire: hold mouse or Space    Power-ups: 3x  >>  S  +', W / 2, H * 0.26 + 122);
  ctx.fillStyle = PALETTE.gold;
  ctx.font = '800 22px system-ui, sans-serif';
  ctx.fillText('CLICK OR PRESS ENTER TO PLAY', W / 2, H * 0.62);
}

function drawOver() {
  ctx.textBaseline = 'top';
  ctx.fillStyle = 'rgba(4,5,14,0.66)';
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.fillStyle = PALETTE.boss;
  ctx.font = '900 64px system-ui, sans-serif';
  ctx.fillText('GAME OVER', W / 2, H * 0.3);
  ctx.fillStyle = PALETTE.dim;
  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillText('F I N A L   S C O R E', W / 2, H * 0.3 + 80);
  ctx.fillStyle = PALETTE.text;
  ctx.font = '900 58px system-ui, sans-serif';
  ctx.fillText(String(state.score), W / 2, H * 0.3 + 102);
  ctx.fillStyle = PALETTE.dim;
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillText('Wave ' + state.wave + '  ·  Best ' + state.best, W / 2, H * 0.3 + 178);
  ctx.fillStyle = PALETTE.gold;
  ctx.font = '800 20px system-ui, sans-serif';
  ctx.fillText('CLICK OR PRESS ENTER TO RETRY', W / 2, H * 0.68);
}

function render() {
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, PALETTE.bgTop);
  grad.addColorStop(1, PALETTE.bgBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.save();
  if (state.shake > 0) ctx.translate(rand(-state.shake, state.shake), rand(-state.shake, state.shake));

  // starfield + faint grid
  ctx.fillStyle = PALETTE.star;
  for (const st of state.stars) {
    ctx.globalAlpha = 0.35 + (st.s / 2.2) * 0.6;
    ctx.fillRect(st.x, st.y, st.s, st.s);
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = PALETTE.grid;
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 48) { ctx.moveTo(x, 0); ctx.lineTo(x, H); }
  for (let y = 0; y <= H; y += 48) { ctx.moveTo(0, y); ctx.lineTo(W, y); }
  ctx.stroke();

  for (const p of state.pickups) drawPickup(p);
  for (const e of state.enemies) drawEnemy(e);

  for (const b of state.bullets) {
    ctx.fillStyle = b.friendly ? PALETTE.bullet : '#ff7a59';
    ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2); ctx.fill();
    if (b.friendly) {
      ctx.fillStyle = 'rgba(255,230,109,0.35)';
      ctx.fillRect(b.x - 1.6, b.y + 2, 3.2, 12);
    }
  }

  drawShip();

  for (const p of state.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.restore();

  if (state.flash > 0) {
    ctx.fillStyle = 'rgba(255,90,90,' + (state.flash * 0.35).toFixed(3) + ')';
    ctx.fillRect(0, 0, W, H);
  }

  if (state.mode === 'title') drawTitle();
  else if (state.mode === 'over') drawOver();
  else drawHud();
}

// ---- canvas fit ----------------------------------------------------------
function fit() {
  const scale = Math.min(innerWidth / W, innerHeight / H);
  canvas.width = W;
  canvas.height = H;
  canvas.style.width = Math.floor(W * scale) + 'px';
  canvas.style.height = Math.floor(H * scale) + 'px';
  canvas.style.left = Math.floor((innerWidth - W * scale) / 2) + 'px';
  canvas.style.top = Math.floor((innerHeight - H * scale) / 2) + 'px';
  canvas.style.position = 'fixed';
}
addEventListener('resize', fit);
fit();

// ---- screenshot scenes (?shot=start|play|end&seed=N) ---------------------
// Each scene plays the real rules forward with a simple autopilot, so a shot
// is a frame a short game really reaches and the same seed repeats it.
function autopilotStep() {
  const s = state.ship;
  let target = W / 2;
  let bestY = -1;
  for (const e of state.enemies) {
    if (e.y > bestY) { bestY = e.y; target = e.x; }
  }
  for (const p of state.pickups) {
    if (Math.abs(p.x - s.x) < 150) target = p.x;
  }
  // dodge the nearest incoming enemy bullet
  for (const b of state.bullets) {
    if (b.friendly) continue;
    if (b.y < s.y && b.y > s.y - 130 && Math.abs(b.x - s.x) < 42) {
      target = s.x + (b.x <= s.x ? 130 : -130);
    }
  }
  // keep the pilot off the walls so frames show the arena, not a corner
  target = Math.max(W * 0.18, Math.min(W * 0.82, target));
  const dx = target - s.x;
  s.x += Math.max(-340 * STEP, Math.min(340 * STEP, dx));
  mouseDown = true;
  step(STEP);
  mouseDown = false;
}

function stageShot(name) {
  resetGame();
  if (name === 'start') {
    for (let i = 0; i < 90; i++) autopilotStep();
    state.ship.x = W / 2;
    state.mode = 'title';
    return;
  }
  if (name === 'end') {
    // a hurried pilot: aims at the lowest invader but never dodges
    let guard = 0;
    while (state.mode === 'play' && guard < 60 * 240) {
      const s = state.ship;
      let target = W / 2, bestY = -1;
      for (const e of state.enemies) if (e.y > bestY) { bestY = e.y; target = e.x; }
      s.x += Math.max(-200 * STEP, Math.min(200 * STEP, target - s.x));
      s.x = Math.max(24, Math.min(W - 24, s.x));
      mouseDown = true;
      step(STEP);
      mouseDown = false;
      guard += 1;
    }
    if (state.mode === 'play') { state.lives = 0; state.mode = 'over'; state.best = Math.max(state.best, state.score); }
    return;
  }
  // play: about 24 seconds of competent play, then a few more steps until
  // the arena is busy enough to read as mid-action in one frame
  for (let i = 0; i < 60 * 24 && state.mode === 'play'; i++) autopilotStep();
  for (let i = 0; i < 60 * 12 && state.mode === 'play' && state.enemies.length < 6; i++) autopilotStep();
}

if (SHOT) {
  stageShot(SHOT);
  render();
  window.__game = state;
} else {
  resetStars();
  state.mode = 'title';
  let last = performance.now();
  let acc = 0;
  function frame(now) {
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    while (acc >= STEP) { step(STEP); acc -= STEP; }
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
  window.__game = state;
}
