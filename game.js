/* Snack Snatcher — a tiny daily arcade challenge. */
(() => {
  'use strict';

  const canvas = document.querySelector('#game-canvas');
  const ctx = canvas.getContext('2d');
  const cover = document.querySelector('#screen-cover');
  const coverContent = document.querySelector('#cover-content');
  const scoreNode = document.querySelector('#score');
  const timerNode = document.querySelector('#timer');
  const timerBar = document.querySelector('#timer-bar');
  const heartsNode = document.querySelector('#hearts');
  const bestNode = document.querySelector('#best-score');
  const dailyCodeNode = document.querySelector('#daily-code');
  const challengeCopy = document.querySelector('#challenge-copy');
  const shareButton = document.querySelector('#share-button');
  const soundToggle = document.querySelector('#sound-toggle');
  const floatingLabel = document.querySelector('#float-label');

  const ROUND_SECONDS = 30;
  const STORAGE_KEY = 'snack-snatcher.v1';
  const query = new URLSearchParams(location.search);
  const challengeScore = Math.max(0, Math.min(9999, Number.parseInt(query.get('challenge') || '0', 10) || 0));
  const requestedDay = query.get('day');
  const dayKey = requestedDay && /^\d{4}-\d{2}-\d{2}$/.test(requestedDay) ? requestedDay : localDateKey(new Date());
  const todayKey = localDateKey(new Date());
  let viewport = { width: 0, height: 0, dpr: 1 };
  let mode = 'ready';
  let birds = [];
  let particles = [];
  let crumbs = [];
  let score = 0;
  let hearts = 3;
  let secondsLeft = ROUND_SECONDS;
  let elapsed = 0;
  let spawnClock = 0;
  let bonusClock = 5;
  let slowMo = 0;
  let combo = 0;
  let comboClock = 0;
  let lastFrame = 0;
  let rng = Math.random;
  let bestScores = {};
  let soundOn = true;
  let audioContext;
  let floatingTimer;

  function localDateKey(date) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  }

  function hashString(value) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
    return hash >>> 0;
  }

  function seededRandom(seed) {
    let value = seed >>> 0;
    return () => {
      value += 0x6D2B79F5;
      let t = value;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function readScores() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
      bestScores = saved && typeof saved === 'object' ? saved : {};
    } catch { bestScores = {}; }
    bestNode.textContent = String(bestScores[dayKey] || 0);
    dailyCodeNode.textContent = hashString(dayKey).toString(36).slice(0, 6).toUpperCase().padStart(6, '0');
  }

  function recordBest() {
    const previousBest = Number(bestScores[dayKey]) || 0;
    const newBest = score > previousBest;
    if (newBest) {
      bestScores[dayKey] = score;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(bestScores)); }
      catch { /* The current round remains playable when browser storage is blocked. */ }
      bestNode.textContent = String(score);
      bestNode.classList.add('new-best');
    }
    return newBest;
  }

  function resizeCanvas() {
    const box = canvas.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    viewport = { width: box.width, height: box.height, dpr };
    canvas.width = Math.round(box.width * dpr);
    canvas.height = Math.round(box.height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawScene(0);
  }

  function centerPoint() {
    return { x: viewport.width * 0.5, y: viewport.height * 0.765 };
  }

  function drawScene(now) {
    const { width: w, height: h } = viewport;
    if (!w || !h) return;
    ctx.clearRect(0, 0, w, h);

    // Sunlit park hills and their little tree line.
    ctx.fillStyle = '#a6d2cb';
    ctx.beginPath(); ctx.ellipse(w * 0.18, h * 0.61, w * 0.45, 32, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#9bc8ba';
    ctx.beginPath(); ctx.ellipse(w * 0.87, h * 0.64, w * 0.43, 40, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 8; i++) {
      const x = ((i + 0.5) / 8) * w;
      const y = h * (0.60 + (i % 3) * 0.018);
      drawTree(x, y, 0.65 + (i % 2) * 0.2);
    }

    // Grassy picnic ground, scattered blades, and the rug everyone is fighting over.
    ctx.fillStyle = '#b9d881'; ctx.fillRect(0, h * 0.65, w, h * 0.35);
    ctx.fillStyle = '#a9cb6b';
    for (let i = 0; i < 20; i++) {
      const x = (i / 20) * w + ((i * 41) % 19);
      const y = h * (0.70 + ((i * 13) % 24) / 100);
      ctx.beginPath(); ctx.arc(x, y, 2 + (i % 3), 0, Math.PI * 2); ctx.fill();
    }

    const picnic = centerPoint();
    drawPicnic(picnic.x, picnic.y, w);

    birds.forEach(bird => drawBird(bird, now));
    crumbs.forEach(crumb => drawBonus(crumb, now));
    particles.forEach(drawParticle);
    if (slowMo > 0 && mode === 'playing') drawSlowMoBadge();
  }

  function drawTree(x, ground, scale) {
    ctx.save(); ctx.translate(x, ground); ctx.scale(scale, scale);
    ctx.fillStyle = '#8d7552'; ctx.fillRect(-3, -24, 6, 25);
    ctx.fillStyle = '#6e9b68';
    ctx.beginPath(); ctx.arc(0, -30, 15, 0, Math.PI * 2); ctx.arc(-10, -24, 10, 0, Math.PI * 2); ctx.arc(10, -23, 10, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawPicnic(x, y, width) {
    const scale = Math.min(1, width / 670);
    ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale);
    // Blanket, gingham squares, and fringed corners.
    ctx.fillStyle = '#f5ead0'; roundRect(ctx, -67, -23, 134, 48, 8); ctx.fill();
    ctx.save(); ctx.beginPath(); roundRect(ctx, -67, -23, 134, 48, 8); ctx.clip();
    for (let row = 0; row < 4; row++) for (let col = 0; col < 9; col++) {
      if ((row + col) % 2 === 0) { ctx.fillStyle = '#e9a28b'; ctx.fillRect(-64 + col * 16, -21 + row * 12, 16, 12); }
    }
    ctx.restore();
    ctx.fillStyle = '#f4c85c'; roundRect(ctx, -30, -33, 60, 22, 5); ctx.fill();
    ctx.fillStyle = '#548347'; roundRect(ctx, -24, -29, 48, 14, 4); ctx.fill();
    ctx.fillStyle = '#f4ead0';
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(-15 + i * 14, -22, 3, 0, Math.PI * 2); ctx.fill(); }
    // Lemonade cup and a tiny paper straw.
    ctx.fillStyle = '#f6f2dd'; roundRect(ctx, 42, -28, 16, 22, 4); ctx.fill();
    ctx.fillStyle = '#eca944'; ctx.fillRect(45, -23, 10, 14);
    ctx.strokeStyle = '#ec6c4c'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(50, -25); ctx.lineTo(53, -34); ctx.stroke();
    // An emphatically visible loose fry for the gulls to covet.
    ctx.save(); ctx.translate(-47, 4); ctx.rotate(-0.28); ctx.fillStyle = '#f0b940'; roundRect(ctx, -4, -8, 8, 18, 3); ctx.fill(); ctx.restore();
    ctx.restore();
  }

  function drawBird(bird, now) {
    const flap = Math.sin(now / 105 + bird.phase) * 0.18;
    const angle = Math.atan2(bird.vy || 1, bird.vx || 0) + Math.PI / 2;
    ctx.save(); ctx.translate(bird.x, bird.y); ctx.rotate(angle); ctx.scale(bird.scale, bird.scale);
    // Soft shadow and two wings that beat independently of the path.
    ctx.fillStyle = '#3441382c'; ctx.beginPath(); ctx.ellipse(2, 7, 13, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fffaf0';
    ctx.beginPath(); ctx.ellipse(0, 0, 10, 14, 0, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.translate(-5, -2); ctx.rotate(-0.5 - flap); ctx.beginPath(); ctx.ellipse(0, 0, 5, 13, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.save(); ctx.translate(5, -2); ctx.rotate(0.5 + flap); ctx.beginPath(); ctx.ellipse(0, 0, 5, 13, 0, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    ctx.fillStyle = '#f06f48'; ctx.beginPath(); ctx.moveTo(-3, -12); ctx.lineTo(3, -12); ctx.lineTo(0, -19); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2c332d'; ctx.beginPath(); ctx.arc(-3, -6, 1.4, 0, Math.PI * 2); ctx.arc(3, -6, 1.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawBonus(crumb, now) {
    const pulse = 1 + Math.sin(now / 100) * 0.08;
    ctx.save(); ctx.translate(crumb.x, crumb.y); ctx.scale(pulse, pulse);
    ctx.fillStyle = '#fff5c8aa'; ctx.beginPath(); ctx.arc(0, 0, 23, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fffdf2'; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f3b43e'; roundRect(ctx, -9, -6, 5, 15, 2); ctx.fill(); roundRect(ctx, -2, -9, 5, 18, 2); ctx.fill(); roundRect(ctx, 5, -5, 5, 14, 2); ctx.fill();
    ctx.fillStyle = '#e8764b'; ctx.beginPath(); ctx.arc(0, 0, 21, -Math.PI * 0.85, -Math.PI * 0.15); ctx.strokeStyle = '#e8764b'; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }

  function drawParticle(particle) {
    ctx.globalAlpha = Math.max(0, particle.life / particle.maxLife);
    ctx.fillStyle = particle.color;
    ctx.beginPath(); ctx.arc(particle.x, particle.y, particle.radius, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawSlowMoBadge() {
    ctx.save(); ctx.fillStyle = '#fff7d9'; roundRect(ctx, 12, 12, 91, 23, 7); ctx.fill();
    ctx.fillStyle = '#6a8148'; ctx.font = '600 9px "DM Mono", monospace'; ctx.fillText('✦ SLOW-MO ✦', 23, 27); ctx.restore();
  }

  function roundRect(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath(); context.moveTo(x + r, y); context.arcTo(x + width, y, x + width, y + height, r); context.arcTo(x + width, y + height, x, y + height, r); context.arcTo(x, y + height, x, y, r); context.arcTo(x, y, x + width, y, r); context.closePath();
  }

  function spawnBird() {
    const { width: w } = viewport;
    const side = rng();
    const startX = side < 0.5 ? -25 : w + 25;
    const startY = 20 + rng() * 80;
    const end = centerPoint();
    const angle = Math.atan2(end.y - startY, end.x - startX);
    const ramp = Math.min(1, elapsed / 24);
    birds.push({
      x: startX, y: startY, startX, startY, endX: end.x + (rng() - 0.5) * 30, endY: end.y - 6,
      progress: 0, flight: 5.2 - ramp * 1.6, sway: 8 + rng() * 14, phase: rng() * Math.PI * 2,
      scale: 0.85 + rng() * 0.25, vx: Math.cos(angle), vy: Math.sin(angle),
    });
  }

  function spawnBonus() {
    const { width: w, height: h } = viewport;
    crumbs.push({ x: w * (0.25 + rng() * 0.5), y: h * (0.27 + rng() * 0.28), life: 4.2, phase: rng() * Math.PI * 2 });
  }

  function startRound() {
    score = 0; hearts = 3; secondsLeft = ROUND_SECONDS; elapsed = 0; spawnClock = 0.75; bonusClock = 4.7; slowMo = 0; combo = 0; comboClock = 0;
    birds = []; particles = []; crumbs = [];
    rng = seededRandom(hashString(`snack-snatcher:${dayKey}`));
    mode = 'playing'; lastFrame = performance.now(); cover.classList.add('hidden');
    bestNode.classList.remove('new-best');
    scoreNode.textContent = '00'; updateHearts(); updateTimer();
    canvas.focus({ preventScroll: true });
    sound('start');
    requestAnimationFrame(loop);
  }

  function updateHearts() {
    heartsNode.innerHTML = `${'<span>♥</span> '.repeat(hearts)}${'<span class="lost-heart">♥</span> '.repeat(3 - hearts)}`.trim();
    heartsNode.setAttribute('aria-label', `${hearts} snacks left`);
  }

  function updateTimer() {
    const display = Math.max(0, secondsLeft);
    timerNode.textContent = display.toFixed(1);
    timerBar.style.width = `${(display / ROUND_SECONDS) * 100}%`;
    timerBar.style.background = display < 8 ? '#f06f48' : display < 15 ? '#e5b64b' : '#86ae60';
  }

  function loop(timestamp) {
    if (mode !== 'playing') return;
    const dt = Math.min(0.04, Math.max(0, (timestamp - lastFrame) / 1000));
    lastFrame = timestamp;
    updateGame(dt, timestamp);
    drawScene(timestamp);
    if (mode === 'playing') requestAnimationFrame(loop);
  }

  function updateGame(dt, timestamp) {
    elapsed += dt;
    secondsLeft = Math.max(0, ROUND_SECONDS - elapsed);
    if (comboClock > 0) { comboClock -= dt; if (comboClock <= 0) combo = 0; }
    if (slowMo > 0) slowMo -= dt;

    spawnClock -= dt;
    if (spawnClock <= 0) {
      spawnBird();
      const ramp = Math.min(1, elapsed / 25);
      spawnClock = (1.35 - ramp * 0.58) * (0.8 + rng() * 0.4);
    }
    bonusClock -= dt;
    if (bonusClock <= 0) { spawnBonus(); bonusClock = 8 + rng() * 4; }

    const speedFactor = slowMo > 0 ? 0.47 : 1;
    for (let i = birds.length - 1; i >= 0; i--) {
      const bird = birds[i];
      bird.progress += (dt * speedFactor) / bird.flight;
      const p = Math.min(1, bird.progress);
      const smooth = p * p * (3 - 2 * p);
      const wave = Math.sin(p * Math.PI * 2 + bird.phase) * bird.sway * (1 - p * 0.45);
      bird.x = bird.startX + (bird.endX - bird.startX) * smooth + wave;
      bird.y = bird.startY + (bird.endY - bird.startY) * smooth + Math.cos(p * Math.PI * 2 + bird.phase) * bird.sway * 0.3;
      bird.vx = bird.endX - bird.x; bird.vy = bird.endY - bird.y;
      if (p >= 1) {
        birds.splice(i, 1); hearts--; updateHearts(); sound('steal'); burst(bird.x, bird.y, '#f16d4a', 8); showFloating('HEY!');
        if (hearts <= 0) { finishRound(false); return; }
      }
    }

    for (let i = crumbs.length - 1; i >= 0; i--) {
      crumbs[i].life -= dt;
      crumbs[i].y += Math.sin(timestamp / 180 + crumbs[i].phase) * 0.15;
      if (crumbs[i].life <= 0) crumbs.splice(i, 1);
    }
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i]; p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 35 * dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    updateTimer();
    if (secondsLeft <= 0) finishRound(true);
  }

  function burst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2; const speed = 30 + rng() * 90;
      particles.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 30, radius: 2 + rng() * 2.5, life: 0.35 + rng() * 0.35, maxLife: 0.7, color });
    }
  }

  function showFloating(message) {
    floatingLabel.textContent = message; floatingLabel.classList.add('show');
    clearTimeout(floatingTimer); floatingTimer = setTimeout(() => floatingLabel.classList.remove('show'), 650);
  }

  function popScore(x, y, message, color) {
    const node = document.createElement('span'); node.className = 'combo-float'; node.textContent = message; node.style.left = `${x}px`; node.style.top = `${y}px`; node.style.color = color || '#f7a83d';
    canvas.parentElement.append(node); setTimeout(() => node.remove(), 800);
  }

  function handlePoint(clientX, clientY) {
    if (mode !== 'playing') return;
    const box = canvas.getBoundingClientRect();
    const x = clientX - box.left; const y = clientY - box.top;
    const scale = Math.min(1.15, 0.95 + (viewport.width / 850) * 0.2);
    let nearest = -1; let nearestDistance = 47 * scale;
    for (let i = 0; i < birds.length; i++) {
      const d = Math.hypot(birds[i].x - x, birds[i].y - y);
      if (d < nearestDistance) { nearest = i; nearestDistance = d; }
    }
    if (nearest >= 0) {
      const [bird] = birds.splice(nearest, 1);
      combo = comboClock > 0 ? combo + 1 : 1; comboClock = 1.25;
      const bonus = combo > 0 && combo % 5 === 0 ? 2 : 1;
      score += bonus; scoreNode.textContent = String(score).padStart(2, '0');
      burst(bird.x, bird.y, '#fff8e8', 10); popScore(bird.x, bird.y - 8, combo >= 5 ? `+${bonus}  ${combo}X` : '+1', '#f16d4a');
      if (combo >= 5 && combo % 5 === 0) showFloating(`${combo} GULLS. ZERO CHILL.`);
      sound('shoo');
      if (navigator.vibrate) navigator.vibrate(8);
      return;
    }

    for (let i = crumbs.length - 1; i >= 0; i--) {
      if (Math.hypot(crumbs[i].x - x, crumbs[i].y - y) < 33) {
        const [crumb] = crumbs.splice(i, 1); score += 5; scoreNode.textContent = String(score).padStart(2, '0'); slowMo = 2.4;
        burst(crumb.x, crumb.y, '#f0b940', 18); popScore(crumb.x, crumb.y, '+5  SLOW-MO!', '#d08b24'); showFloating('HOT FRY POWER!'); sound('bonus');
        if (navigator.vibrate) navigator.vibrate([12, 25, 12]);
        return;
      }
    }
    combo = 0; comboClock = 0; sound('miss');
  }

  function finishRound(survived) {
    if (mode !== 'playing') return;
    mode = 'over'; secondsLeft = survived ? 0 : secondsLeft; updateTimer();
    const newRecord = recordBest();
    const beatChallenge = challengeScore > 0 && score > challengeScore;
    const headline = beatChallenge ? 'YOU STOLE THEIR LUNCH.' : survived ? 'A LEGENDARY PICNIC.' : 'THE GULLS WON THIS ROUND.';
    const subline = beatChallenge ? `You beat the challenge by ${score - challengeScore}. Absolute menace.` : survived ? 'Thirty seconds. Three snacks. Zero regrets.' : 'The gulls have unionized. Demand a rematch.';
    const record = newRecord ? '<span class="record-stamp">✦ NEW PERSONAL BEST ✦</span>' : '';
    const challenge = challengeScore > 0 ? `<span class="cover-footnote">${score > challengeScore ? 'CHALLENGE BEATEN' : `${challengeScore - score + 1} MORE SNACK${challengeScore - score + 1 === 1 ? '' : 'S'} TO BEAT THE CHALLENGE`}</span>` : '';
    coverContent.innerHTML = `<div class="cover-eyebrow">${survived ? 'SHIFT OVER, PICNIC PRESERVED' : 'END OF THE SNACK LINE'}</div><h2>${headline}</h2><p>${subline}</p><div class="result-score"><strong>${score}</strong><span>SNACKS SAVED</span></div>${record}<div class="result-buttons"><button class="primary-action" id="replay-button">RUN IT BACK ↻</button><button class="secondary-action" id="share-result">↗ SHARE SCORE</button></div>${challenge}`;
    cover.classList.remove('hidden');
    sound(survived ? 'win' : 'lose');
  }

  function showIntro() {
    const opener = challengeScore ? `Your friend saved ${challengeScore} snack${challengeScore === 1 ? '' : 's'}. Think you can do better?` : 'The gulls have a plan. You have one finger and a deep love of fries.';
    coverContent.innerHTML = `<div class="cover-eyebrow">TODAY'S GULLS ARE LOCKED IN</div><h2>YOUR LUNCH IS<br />THE MAIN EVENT.</h2><p>${opener}</p><button class="primary-action" id="start-button">DEFEND THIS PICNIC ✦</button><div class="cover-footnote">30 SECONDS · 3 SNACKS · 1 VERY DETERMINED YOU</div>`;
    cover.classList.remove('hidden');
    if (challengeScore) challengeCopy.textContent = `Challenge accepted: save more than ${challengeScore} snacks.`;
  }

  async function shareScore() {
    const value = mode === 'over' ? score : Number(bestScores[dayKey]) || 0;
    const challengeUrl = new URL(location.href);
    challengeUrl.search = '';
    challengeUrl.searchParams.set('challenge', String(value));
    challengeUrl.searchParams.set('day', dayKey);
    const text = value > 0
      ? `I saved ${value} snacks from the gulls in Snack Snatcher. Can you beat my picnic score?`
      : `Today's gulls are waiting in Snack Snatcher. Think you can save the picnic?`;
    const payload = { title: 'Snack Snatcher', text, url: challengeUrl.toString() };
    try {
      if (navigator.share) { await navigator.share(payload); return; }
      await navigator.clipboard.writeText(`${text} ${payload.url}`);
      showFloating('CHALLENGE LINK COPIED!');
      shareButton.classList.add('copied'); setTimeout(() => shareButton.classList.remove('copied'), 1400);
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      try {
        await navigator.clipboard.writeText(`${text} ${payload.url}`);
        showFloating('CHALLENGE LINK COPIED!');
      } catch { showFloating('COPY THE URL TO CHALLENGE A FRIEND'); }
    }
  }

  function getAudio() {
    if (!soundOn) return null;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return null;
      audioContext ||= new Audio();
      if (audioContext.state === 'suspended') audioContext.resume();
      return audioContext;
    } catch { return null; }
  }

  function sound(kind) {
    const audio = getAudio(); if (!audio) return;
    const sounds = { shoo: [540, 760, 0.075], bonus: [660, 1060, 0.18], steal: [240, 105, 0.2], miss: [155, 130, 0.05], start: [440, 620, 0.1], win: [520, 900, 0.3], lose: [290, 180, 0.25] };
    const [from, to, duration] = sounds[kind] || sounds.shoo;
    const oscillator = audio.createOscillator(); const gain = audio.createGain();
    oscillator.type = kind === 'steal' || kind === 'lose' ? 'triangle' : 'sine';
    oscillator.frequency.setValueAtTime(from, audio.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(30, to), audio.currentTime + duration);
    gain.gain.setValueAtTime(0.001, audio.currentTime); gain.gain.exponentialRampToValueAtTime(kind === 'miss' ? 0.025 : 0.08, audio.currentTime + 0.012); gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + duration);
    oscillator.connect(gain); gain.connect(audio.destination); oscillator.start(); oscillator.stop(audio.currentTime + duration + 0.03);
  }

  function handleCoverClick(event) {
    const target = event.target.closest('button'); if (!target) return;
    if (target.id === 'start-button' || target.id === 'replay-button') startRound();
    if (target.id === 'share-result') shareScore();
  }

  function handleKey(event) {
    if (event.code === 'Space' && mode !== 'playing') { event.preventDefault(); startRound(); }
  }

  function toggleSound() {
    soundOn = !soundOn;
    soundToggle.classList.toggle('muted', !soundOn);
    soundToggle.innerHTML = soundOn ? '♫ <span>ON</span>' : '♫ <span>OFF</span>';
    soundToggle.setAttribute('aria-label', soundOn ? 'Mute sound' : 'Turn sound on');
    if (soundOn) sound('start');
  }

  canvas.addEventListener('pointerdown', event => { event.preventDefault(); handlePoint(event.clientX, event.clientY); });
  cover.addEventListener('click', handleCoverClick);
  shareButton.addEventListener('click', shareScore);
  soundToggle.addEventListener('click', toggleSound);
  window.addEventListener('keydown', handleKey);
  window.addEventListener('resize', resizeCanvas);

  if (challengeScore > 0) challengeCopy.textContent = `Challenge accepted: save more than ${challengeScore} snacks.`;
  readScores(); resizeCanvas(); showIntro();
})();
