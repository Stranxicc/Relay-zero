(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const cv = $('c'), ctx = cv.getContext('2d'), stage = $('stage');
  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const hyp = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

  const css = getComputedStyle(document.documentElement);
  const col = {};
  ['ground', 'floor', 'grid', 'bone', 'dim', 'signal', 'ember', 'rose', 'gold', 'violet'].forEach(n => { col[n] = css.getPropertyValue('--' + n).trim(); });
  const FONT = '600 14px "Chakra Petch", system-ui, sans-serif';
  const TILE_FONT = '700 18px "Chakra Petch", system-ui, sans-serif';

  const DEFS = {
    crawler: { r: 14, hp: 1, speed: 40, pts: 100, dmg: 10, color: col.ember },
    brute:   { r: 20, hp: 2, speed: 26, pts: 260, dmg: 16, color: col.rose },
    runner:  { r: 11, hp: 1, speed: 86, pts: 180, dmg: 8,  color: col.violet }
  };

  let W = 960, H = 600, dpr = 1;
  const S = { mode: 'title', t: 0, clock: 0, score: 0, kills: 0, chain: 0, maxChain: 0, mult: 1, keysTotal: 0, keysHit: 0, spawnT: 1, shake: 0, hitFlash: 0, best: 0, newBest: false, deadT: 0 };
  try { S.best = +localStorage.getItem('relayzero.typing.best') || 0; } catch (e) {}
  $('bestTop').textContent = S.best;

  let player, enemies, portals, bolts, parts, floaters;

  function sizeCanvas() {
    const narrow = window.innerWidth < 720 && window.innerHeight > window.innerWidth * 0.9;
    W = narrow ? 540 : 960;
    H = narrow ? 760 : 600;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    cv.style.aspectRatio = W + ' / ' + H;
  }

  function reset() {
    player = { x: W / 2, y: H / 2, r: 16, hp: 100, max: 100, ang: -Math.PI / 2 };
    enemies = []; portals = []; bolts = []; parts = []; floaters = [];
    S.t = 0; S.score = 0; S.kills = 0; S.chain = 0; S.maxChain = 0; S.mult = 1; S.keysTotal = 0; S.keysHit = 0;
    S.spawnT = 0.8; S.shake = 0; S.hitFlash = 0; S.newBest = false;
  }

  /* ---------- audio ---------- */
  let ac = null, muted = false;
  function initAudio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume();
  }
  function tone(f, d, type, v, slide) {
    if (!ac || muted) return;
    try {
      const t = ac.currentTime, o = ac.createOscillator(), g = ac.createGain();
      o.type = type || 'square';
      o.frequency.setValueAtTime(f, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
      g.gain.setValueAtTime(v || 0.04, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(ac.destination);
      o.start(t); o.stop(t + d);
    } catch (e) {}
  }
  $('muteBtn').addEventListener('click', () => {
    muted = !muted;
    $('muteBtn').textContent = muted ? 'Sound off' : 'Sound on';
    $('muteBtn').setAttribute('aria-pressed', String(muted));
    $('muteBtn').blur();
  });

  /* ---------- on-screen keypad (touch) ---------- */
  const keyEls = {};
  const keypad = $('keypad');
  ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'].forEach(row => {
    const r = document.createElement('div'); r.className = 'krow';
    row.split('').forEach(L => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'k'; b.textContent = L; b.setAttribute('aria-label', 'Key ' + L);
      b.addEventListener('pointerdown', ev => { ev.preventDefault(); pressKey(L); });
      keyEls[L] = b; r.appendChild(b);
    });
    keypad.appendChild(r);
  });
  let touchMode = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  keypad.hidden = !touchMode;
  window.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch' && !touchMode) { touchMode = true; keypad.hidden = false; }
  }, { passive: true });
  function lightKey(L) {
    const b = keyEls[L]; if (!b) return;
    b.classList.add('on'); setTimeout(() => b.classList.remove('on'), 110);
  }

  /* ---------- keyboard ---------- */
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (S.mode === 'title' || S.mode === 'over') {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); initAudio(); newGame(); }
      return;
    }
    if (e.key === 'Escape') {
      if (S.mode === 'play') pause(); else if (S.mode === 'pause') resume();
      return;
    }
    if (S.mode === 'pause') { if (e.key === 'Enter') resume(); return; }
    if (S.mode === 'play' && !e.repeat && /^[a-zA-Z]$/.test(e.key)) {
      e.preventDefault();
      pressKey(e.key.toUpperCase());
    }
  });
  window.addEventListener('blur', () => { if (S.mode === 'play') pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && S.mode === 'play') pause(); });

  /* ---------- modes ---------- */
  function setMode(m) {
    S.mode = m;
    $('titleOv').hidden = m !== 'title';
    $('pauseOv').hidden = m !== 'pause';
    $('overOv').hidden = m !== 'over';
    $('hud').hidden = !(m === 'play' || m === 'pause' || m === 'dying');
  }
  function newGame() {
    if (S.mode === 'play') return;
    sizeCanvas(); reset();
    setMode('play');
  }
  function pause() { if (S.mode === 'play') setMode('pause'); }
  function resume() { if (S.mode === 'pause') { last = performance.now(); setMode('play'); } }
  function fmtTime(t) { const s = Math.floor(t); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
  function accuracy() { return S.keysTotal ? Math.round(100 * S.keysHit / S.keysTotal) : 100; }
  function endRun() {
    burst(player.x, player.y, 40, col.signal, 260);
    tone(220, 0.5, 'sawtooth', 0.06, -170);
    if (S.score > S.best) {
      S.best = S.score; S.newBest = true;
      try { localStorage.setItem('relayzero.typing.best', String(S.best)); } catch (e) {}
    }
    $('bestTop').textContent = S.best;
    $('oScore').textContent = S.score;
    $('oBest').textContent = S.best;
    $('oTime').textContent = fmtTime(S.t);
    $('oKills').textContent = S.kills;
    $('oAcc').textContent = accuracy() + '%';
    $('oStreak').textContent = S.maxChain;
    $('oNote').hidden = !S.newBest;
    player.hp = 0;
    S.mode = 'dying'; S.deadT = 0.7;
    setTimeout(() => { if (S.mode === 'dying') setMode('over'); }, 700);
  }
  $('startBtn').addEventListener('click', () => { initAudio(); newGame(); });
  $('againBtn').addEventListener('click', () => { initAudio(); newGame(); });
  $('resumeBtn').addEventListener('click', resume);

  /* ---------- effects ---------- */
  function burst(x, y, n, color, speed) {
    for (let i = 0; i < n; i++) {
      const a = rnd(0, TAU), s = rnd(speed * 0.25, speed);
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.25, 0.6), max: 0.6, size: rnd(1.5, 3.5), color });
    }
  }
  function floater(x, y, text, color) { floaters.push({ x, y, text, color, t: 0 }); }

  /* ---------- letters and spawning ---------- */
  function freeLetter() {
    const used = new Set();
    enemies.forEach(e => { if (!e.dead) used.add(e.letter); });
    portals.forEach(g => used.add(g.letter));
    const pool = ALPHA.filter(l => !used.has(l));
    return pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
  }
  function pickType() {
    const t = S.t, pool = [['crawler', 1]];
    if (t > 20) pool.push(['runner', Math.min(0.6, (t - 20) / 50)]);
    if (t > 40) pool.push(['brute', Math.min(0.5, (t - 40) / 60)]);
    let total = 0; pool.forEach(p => { total += p[1]; });
    let roll = Math.random() * total;
    for (const p of pool) { roll -= p[1]; if (roll <= 0) return p[0]; }
    return 'crawler';
  }
  function spawnPortal() {
    const letter = freeLetter();
    if (!letter) return;
    let x, y, tries = 0;
    do { x = rnd(44, W - 44); y = rnd(60, H - 44); tries++; } while (hyp(x, y, player.x, player.y) < 190 && tries < 40);
    portals.push({ x, y, t: 0, dur: 0.9, type: pickType(), letter });
    tone(300, 0.2, 'triangle', 0.025, 200);
  }
  function makeEnemy(type, x, y, letter) {
    const d = DEFS[type];
    return { type, x, y, r: d.r, hp: d.hp, max: d.hp, letter, flash: 0, dying: false, dead: false, spin: rnd(0, TAU), seed: rnd(0, TAU), ang: 0 };
  }

  /* ---------- gameplay ---------- */
  function hurt(d) {
    if (S.mode !== 'play') return;
    const p = player;
    p.hp = Math.max(0, p.hp - d);
    S.chain = 0; S.mult = 1;
    S.shake = 10; S.hitFlash = 0.25;
    burst(p.x, p.y, 12, col.rose, 170);
    tone(140, 0.2, 'sawtooth', 0.05, -80);
    if (p.hp <= 0) endRun();
  }

  function pressKey(L) {
    if (S.mode !== 'play') return;
    lightKey(L);
    S.keysTotal++;
    const e = enemies.find(x => x.letter === L && !x.dying && !x.dead);
    if (!e) {
      S.chain = 0; S.mult = 1;
      S.shake = Math.max(S.shake, 3);
      floater(player.x, player.y - 40, 'miss', col.rose);
      tone(120, 0.12, 'sawtooth', 0.04, -40);
      return;
    }
    S.keysHit++; S.chain++;
    S.maxChain = Math.max(S.maxChain, S.chain);
    S.mult = Math.min(5, 1 + Math.floor(S.chain / 5));
    player.ang = Math.atan2(e.y - player.y, e.x - player.x);
    const lethal = e.hp <= 1;
    e.hp--;
    if (lethal) {
      e.dying = true;
      const pts = DEFS[e.type].pts * S.mult;
      S.kills++; S.score += pts;
      floater(e.x, e.y - e.r - 34, '+' + pts, col.bone);
    } else {
      e.letter = freeLetter() || e.letter;
    }
    bolts.push({ sx: player.x, sy: player.y, e, t: 0, dur: 0.1, lethal });
    tone(640 + rnd(-30, 30), 0.06, 'square', 0.02, -320);
    if (S.chain % 8 === 0 && player.hp < player.max) {
      player.hp = Math.min(player.max, player.hp + 5);
      floater(player.x, player.y + 46, '+5 hull', col.signal);
      tone(700, 0.1, 'triangle', 0.03, 400);
    }
  }

  function updateBolts(dt) {
    for (const b of bolts) {
      b.t += dt;
      if (b.t >= b.dur) {
        const e = b.e;
        if (b.lethal) {
          e.dead = true;
          burst(e.x, e.y, 22, DEFS[e.type].color, 250);
          S.shake = Math.max(S.shake, 4);
          tone(110, 0.16, 'sawtooth', 0.04, -60);
        } else {
          e.flash = 0.14;
          const dx = e.x - player.x, dy = e.y - player.y, dd = Math.hypot(dx, dy) || 1;
          e.x += (dx / dd) * 18; e.y += (dy / dd) * 18;
          burst(e.x, e.y, 8, DEFS[e.type].color, 160);
          tone(200, 0.08, 'square', 0.03, -80);
        }
        b.done = true;
      }
    }
    bolts = bolts.filter(b => !b.done);
  }

  function updatePortals(dt) {
    for (const g of portals) {
      g.t += dt;
      if (g.t >= g.dur) {
        enemies.push(makeEnemy(g.type, g.x, g.y, g.letter));
        burst(g.x, g.y, 14, DEFS[g.type].color, 180);
        tone(160, 0.12, 'triangle', 0.03, 140);
        g.done = true;
      }
    }
    portals = portals.filter(g => !g.done);
  }

  function updateEnemies(dt) {
    const p = player, spd = 1 + Math.min(1, S.t / 120);
    for (const e of enemies) {
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt);
      e.spin += dt * 1.5;
      const dx = p.x - e.x, dy = p.y - e.y, dd = Math.hypot(dx, dy) || 1, nx = dx / dd, ny = dy / dd;
      e.ang = Math.atan2(dy, dx);
      if (e.dying) continue;
      const sp = DEFS[e.type].speed * spd;
      let mx = nx * sp, my = ny * sp;
      if (e.type === 'runner') {
        const w = Math.sin(S.clock * 4 + e.seed) * sp * 0.55;
        mx += -ny * w; my += nx * w;
      }
      e.x += mx * dt; e.y += my * dt;
      for (const o of enemies) {
        if (o === e || o.dead) continue;
        const ox = e.x - o.x, oy = e.y - o.y, od = Math.hypot(ox, oy) || 1, min = e.r + o.r + 12;
        if (od < min) { e.x += (ox / od) * (min - od) * 0.4; e.y += (oy / od) * (min - od) * 0.4; }
      }
      e.x = clamp(e.x, e.r + 4, W - e.r - 4); e.y = clamp(e.y, e.r + 4, H - e.r - 4);
      if (hyp(e.x, e.y, p.x, p.y) < e.r + p.r + 4) {
        e.dead = true;
        burst(e.x, e.y, 18, DEFS[e.type].color, 220);
        hurt(DEFS[e.type].dmg);
      }
    }
    enemies = enemies.filter(e => !e.dead);
  }

  function updateFx(dt) {
    for (const q of parts) { q.life -= dt; q.x += q.vx * dt; q.y += q.vy * dt; q.vx *= 0.94; q.vy *= 0.94; }
    parts = parts.filter(q => q.life > 0);
    for (const f of floaters) f.t += dt;
    floaters = floaters.filter(f => f.t < 0.9);
    if (S.shake > 0) S.shake = Math.max(0, S.shake - dt * 30);
    if (S.hitFlash > 0) S.hitFlash = Math.max(0, S.hitFlash - dt);
  }

  function nearestEnemy() {
    let best = null, bd = 1e9;
    for (const e of enemies) {
      if (e.dead || e.dying) continue;
      const d = hyp(e.x, e.y, player.x, player.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  function update(dt) {
    S.t += dt;
    S.spawnT -= dt;
    if (S.spawnT <= 0) {
      const cap = Math.min(10, 2 + Math.floor(S.t / 18));
      if (enemies.length + portals.length < cap) spawnPortal();
      S.spawnT = Math.max(0.9, 2.6 - S.t * 0.012) * rnd(0.7, 1.3);
    }
    updatePortals(dt);
    updateEnemies(dt);
    updateBolts(dt);
    updateFx(dt);
    const n = nearestEnemy();
    if (n && !bolts.length) {
      let diff = Math.atan2(n.y - player.y, n.x - player.x) - player.ang;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      player.ang += diff * Math.min(1, dt * 6);
    }
  }

  /* ---------- drawing ---------- */
  let vignette = null, vigKey = '';
  function poly(n, r, rot) {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const a = rot + (i * TAU) / n;
      const x = Math.cos(a) * r, y = Math.sin(a) * r;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.closePath();
  }
  function tinted(color, alpha) {
    ctx.globalAlpha = alpha; ctx.fillStyle = color; ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = color; ctx.stroke();
  }
  function tilePath(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x - w / 2 + r, y - h / 2);
    ctx.lineTo(x + w / 2 - r, y - h / 2); ctx.arc(x + w / 2 - r, y - h / 2 + r, r, -Math.PI / 2, 0);
    ctx.lineTo(x + w / 2, y + h / 2 - r); ctx.arc(x + w / 2 - r, y + h / 2 - r, r, 0, Math.PI / 2);
    ctx.lineTo(x - w / 2 + r, y + h / 2); ctx.arc(x - w / 2 + r, y + h / 2 - r, r, Math.PI / 2, Math.PI);
    ctx.lineTo(x - w / 2, y - h / 2 + r); ctx.arc(x - w / 2 + r, y - h / 2 + r, r, Math.PI, Math.PI * 1.5);
    ctx.closePath();
  }

  function drawEnemy(e, urgent) {
    const c = DEFS[e.type].color;
    ctx.save(); ctx.translate(e.x, e.y);
    ctx.lineWidth = 2; ctx.lineJoin = 'round';
    if (urgent && !e.dying) {
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(S.clock * 8);
      ctx.strokeStyle = col.ember; ctx.beginPath(); ctx.arc(0, 0, e.r + 8, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (e.dying) ctx.globalAlpha = 0.6;
    if (e.type === 'crawler') {
      poly(6, e.r, e.spin * 0.4);
      tinted(e.flash > 0 ? col.bone : c, 0.25);
    } else if (e.type === 'brute') {
      ctx.beginPath(); ctx.arc(0, 0, e.r, 0, TAU);
      tinted(e.flash > 0 ? col.bone : c, 0.25);
      ctx.beginPath();
      for (let i = 0; i < 4; i++) { const a = e.spin + (i * TAU) / 4; ctx.moveTo(Math.cos(a) * 4, Math.sin(a) * 4); ctx.lineTo(Math.cos(a) * (e.r - 2), Math.sin(a) * (e.r - 2)); }
      ctx.strokeStyle = c; ctx.stroke();
    } else {
      ctx.rotate(e.ang);
      ctx.beginPath(); ctx.moveTo(e.r * 1.5, 0); ctx.lineTo(-e.r, -e.r * 0.95); ctx.lineTo(-e.r * 0.4, 0); ctx.lineTo(-e.r, e.r * 0.95); ctx.closePath();
      tinted(e.flash > 0 ? col.bone : c, 0.25);
    }
    ctx.restore();
    ctx.globalAlpha = 1;

    // brute hit pips
    if (e.type === 'brute') {
      for (let i = 0; i < e.max; i++) {
        ctx.beginPath(); ctx.arc(e.x + (i - (e.max - 1) / 2) * 9, e.y + e.r + 9, 3, 0, TAU);
        ctx.strokeStyle = col.bone; ctx.lineWidth = 1.5;
        if (i < e.hp) { ctx.fillStyle = col.bone; ctx.fill(); } else { ctx.stroke(); }
      }
    }

    // letter tile
    let ty = e.y - e.r - 18;
    if (ty < 24) ty = e.y + e.r + (e.type === 'brute' ? 28 : 18);
    tilePath(e.x, ty, 26, 28, 5);
    ctx.fillStyle = col.bone; ctx.fill();
    if (urgent && !e.dying) { ctx.strokeStyle = col.ember; ctx.lineWidth = 2.5; ctx.stroke(); }
    ctx.fillStyle = col.ground; ctx.font = TILE_FONT; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(e.letter, e.x, ty + 1);
    ctx.textBaseline = 'alphabetic';
  }

  function drawPlayer() {
    const p = player;
    if (S.mode === 'dying' || S.mode === 'over') return;
    // pad ring and hull arc
    ctx.lineWidth = 2; ctx.strokeStyle = col.dim; ctx.globalAlpha = 0.5;
    ctx.beginPath(); ctx.arc(p.x, p.y, 30, 0, TAU); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.lineWidth = 4; ctx.strokeStyle = p.hp / p.max < 0.3 ? col.rose : col.signal;
    ctx.beginPath(); ctx.arc(p.x, p.y, 30, -Math.PI / 2, -Math.PI / 2 + TAU * (p.hp / p.max)); ctx.stroke();
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.ang);
    ctx.shadowColor = col.signal; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.moveTo(19, 0); ctx.lineTo(-11, -12); ctx.lineTo(-5, 0); ctx.lineTo(-11, 12); ctx.closePath();
    ctx.fillStyle = col.signal; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = col.ground; ctx.beginPath(); ctx.arc(-1, 0, 2.8, 0, TAU); ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = col.ground; ctx.fillRect(0, 0, W, H);
    ctx.save();
    if (S.shake > 0) ctx.translate(rnd(-S.shake, S.shake) * 0.5, rnd(-S.shake, S.shake) * 0.5);

    ctx.fillStyle = col.floor; ctx.fillRect(-10, -10, W + 20, H + 20);
    ctx.strokeStyle = col.grid; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 0; x <= W; x += 40) { ctx.moveTo(x + 0.5, 0); ctx.lineTo(x + 0.5, H); }
    for (let y = 0; y <= H; y += 40) { ctx.moveTo(0, y + 0.5); ctx.lineTo(W, y + 0.5); }
    ctx.stroke();

    // relay signal rings
    ctx.strokeStyle = col.signal;
    for (let i = 0; i < 3; i++) {
      const ph = ((S.clock * 0.35 + i / 3) % 1);
      ctx.globalAlpha = (1 - ph) * 0.18;
      ctx.beginPath(); ctx.arc(W / 2, H / 2, 34 + ph * Math.min(W, H) * 0.46, 0, TAU); ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // corner brackets
    ctx.strokeStyle = col.signal; ctx.globalAlpha = 0.55; ctx.lineWidth = 2;
    const m = 6, L = 22;
    ctx.beginPath();
    ctx.moveTo(m, m + L); ctx.lineTo(m, m); ctx.lineTo(m + L, m);
    ctx.moveTo(W - m - L, m); ctx.lineTo(W - m, m); ctx.lineTo(W - m, m + L);
    ctx.moveTo(m, H - m - L); ctx.lineTo(m, H - m); ctx.lineTo(m + L, H - m);
    ctx.moveTo(W - m - L, H - m); ctx.lineTo(W - m, H - m); ctx.lineTo(W - m, H - m - L);
    ctx.stroke(); ctx.globalAlpha = 1;

    // gates opening
    for (const g of portals) {
      const pr = g.t / g.dur, c = DEFS[g.type].color;
      ctx.strokeStyle = c; ctx.lineWidth = 2;
      ctx.globalAlpha = 0.3 + 0.6 * pr;
      ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.arc(g.x, g.y, 34 - 20 * pr, 0, TAU); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 0.15 + 0.35 * pr; ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(g.x, g.y, 6 + 10 * pr, 0, TAU); ctx.fill();
      ctx.globalAlpha = 1;
    }

    const urgent = nearestEnemy();
    for (const e of enemies) drawEnemy(e, e === urgent);

    // bolts
    ctx.lineCap = 'round';
    for (const b of bolts) {
      const k = clamp(b.t / b.dur, 0, 1), tk = Math.max(0, k - 0.5);
      const hx = b.sx + (b.e.x - b.sx) * k, hy = b.sy + (b.e.y - b.sy) * k;
      const tx = b.sx + (b.e.x - b.sx) * tk, ty = b.sy + (b.e.y - b.sy) * tk;
      ctx.strokeStyle = col.signal; ctx.lineWidth = 4; ctx.globalAlpha = 0.9;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.strokeStyle = col.bone; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(hx, hy); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.lineCap = 'butt';

    drawPlayer();

    // particles
    for (const q of parts) {
      ctx.globalAlpha = clamp(q.life / q.max, 0, 1);
      ctx.fillStyle = q.color;
      ctx.fillRect(q.x - q.size / 2, q.y - q.size / 2, q.size, q.size);
    }
    ctx.globalAlpha = 1;

    // floating text
    ctx.font = FONT; ctx.textAlign = 'center';
    for (const f of floaters) {
      ctx.globalAlpha = 1 - f.t / 0.9; ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y - f.t * 36);
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // vignette and hit flash
    const key = W + 'x' + H;
    if (key !== vigKey) {
      vignette = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
      vignette.addColorStop(0, 'rgba(0,0,0,0)'); vignette.addColorStop(1, 'rgba(0,0,0,0.5)');
      vigKey = key;
    }
    ctx.fillStyle = vignette; ctx.fillRect(0, 0, W, H);
    if (S.hitFlash > 0) {
      ctx.strokeStyle = col.rose; ctx.globalAlpha = Math.min(1, S.hitFlash * 3); ctx.lineWidth = 10;
      ctx.strokeRect(0, 0, W, H); ctx.globalAlpha = 1;
    }
  }

  /* ---------- HUD ---------- */
  const el = { fill: $('hpfill'), bar: $('hpbar'), num: $('hpnum'), score: $('score'), combo: $('combo'), acc: $('acc'), time: $('time') };
  function updateHud() {
    if (S.mode !== 'play' && S.mode !== 'pause' && S.mode !== 'dying') return;
    const p = player;
    el.fill.style.width = (p.hp / p.max * 100) + '%';
    el.bar.classList.toggle('low', p.hp / p.max < 0.3);
    el.num.textContent = Math.ceil(p.hp);
    el.score.textContent = S.score;
    el.combo.textContent = S.chain + ' · x' + S.mult;
    el.acc.textContent = accuracy() + '%';
    el.time.textContent = fmtTime(S.t);
  }

  /* ---------- loop ---------- */
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (S.mode !== 'pause') S.clock += dt;
    if (S.mode === 'play') update(dt);
    else if (S.mode === 'dying') { updateFx(dt); updateBolts(dt); }
    else if (S.mode !== 'pause') updateFx(dt);
    if (S.mode === 'title') player.ang = S.clock * 0.7;
    draw();
    updateHud();
    requestAnimationFrame(frame);
  }

  window.addEventListener('resize', () => { if (S.mode === 'title') { sizeCanvas(); reset(); } });

  sizeCanvas();
  reset();
  setMode('title');
  requestAnimationFrame(frame);
})();
