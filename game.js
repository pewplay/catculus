/* Catculus — original PewPlay game. Chain neighbouring number tiles to hit the
   target while cats hide some values. All code, art and sounds made for PewPlay. */
(function () {
  'use strict';

  var N = 6;                 // board is N x N
  var LS = 'catculus:';
  var DIFFS = {
    cosy:    { label: 'Cosy',    cats: 1, catEvery: 6, maxCats: 3, drain: 0,      patience: 0,  path: [3, 4], overshootCap: 2 },
    classic: { label: 'Classic', cats: 2, catEvery: 5, maxCats: 4, drain: 0.02,  patience: 0,  path: [3, 5], overshootCap: 3 },
    spicy:   { label: 'Spicy',   cats: 3, catEvery: 4, maxCats: 5, drain: 0.04,  patience: 45, path: [4, 6], overshootCap: 99 }
  };
  var CAT_COLORS = ['#ffb35c', '#9aa7c7', '#f2e6d8', '#7a5c48', '#c9b8f5'];
  var BONUSES = [
    { id: 'milk',    name: 'Warm milk',     text: '+3 lives (up to 9)',            apply: function (g) { g.lives = Math.min(9, g.lives + 3); } },
    { id: 'feather', name: 'Feather toy',   text: 'Cat numbers stay visible for 3 rounds', apply: function (g) { g.feather = 3; } },
    { id: 'bell',    name: 'Golden bell',   text: 'Double score for 3 rounds',      apply: function (g) { g.bell = 3; } },
    { id: 'sardine', name: 'Sardine snack', text: '+3 fish treats for Peek and Hint', apply: function (g) { g.treats += 3; } },
    { id: 'blanket', name: 'Cosy blanket',  text: 'The next overshoot costs no lives', apply: function (g) { g.blanket = true; } },
    { id: 'laser',   name: 'Laser pointer', text: 'A perfect chain is shown each round for 3 rounds', apply: function (g) { g.laser = 3; } }
  ];

  function $(id) { return document.getElementById(id); }
  var els = {};
  ['play', 'start', 'board', 'hud-mode', 'hud-mode-name', 'hud-mode-sub', 'scoreboard',
   'stat-score', 'stat-round', 'stat-mult', 'stat-lives',
   'target-num', 'sum-num', 'sum-line', 'sum-fill', 'patience-wrap', 'patience-fill',
   'message', 'effects', 'btn-undo', 'btn-clear', 'btn-peek', 'btn-hint', 'btn-pounce',
   'treats-peek', 'treats-hint', 'btn-pause', 'btn-sound', 'btn-fullscreen', 'btn-play', 'record',
   'overlay', 'ov-title', 'ov-name', 'ov-text', 'actions', 'bonus-choices',
   'ov-primary', 'ov-secondary', 'ov-tertiary', 'live'].forEach(function (id) { els[id] = $(id); });

  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* ---------- storage ---------- */
  function load(key, fallback) {
    try { var v = localStorage.getItem(LS + key); return v === null ? fallback : JSON.parse(v); }
    catch (e) { return fallback; }
  }
  function save(key, value) { try { localStorage.setItem(LS + key, JSON.stringify(value)); } catch (e) { /* private mode */ } }

  /* ---------- rng (seedable for tests/screenshots) ---------- */
  var rngState = (Math.random() * 4294967296) >>> 0;
  function rand() {
    rngState = (rngState + 0x6D2B79F5) >>> 0;
    var t = rngState;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function randInt(a, b) { return a + Math.floor(rand() * (b - a + 1)); }
  function pick(arr) { return arr[Math.floor(rand() * arr.length)]; }
  function shuffled(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(rand() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  /* ---------- sound (WebAudio, all from code) ---------- */
  var audio = null, muted = !!load('muted', false);
  function ensureAudio() {
    if (audio || muted) return;
    try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; }
    if (audio && audio.state === 'suspended') audio.resume();
  }
  function tone(freq, dur, type, vol, glideTo, delay) {
    if (!audio || muted) return;
    var t0 = audio.currentTime + (delay || 0);
    var o = audio.createOscillator(), g = audio.createGain();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (glideTo) o.frequency.exponentialRampToValueAtTime(glideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol || 0.12, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g); g.connect(audio.destination);
    o.start(t0); o.stop(t0 + dur + 0.05);
  }
  function sfx(name, n) {
    if (muted) return;
    ensureAudio();
    if (!audio) return;
    if (name === 'select') tone(420 + (n || 0) * 70, 0.09, 'triangle', 0.10);
    else if (name === 'deselect') tone(520 - (n || 0) * 40, 0.08, 'triangle', 0.07);
    else if (name === 'bad') tone(160, 0.16, 'square', 0.05, 120);
    else if (name === 'perfect') { tone(659, 0.14, 'triangle', 0.13); tone(880, 0.16, 'triangle', 0.13, null, 0.09); tone(1318, 0.22, 'sine', 0.11, null, 0.18); }
    else if (name === 'over') { tone(300, 0.2, 'triangle', 0.11, 190); }
    else if (name === 'meow') { tone(620, 0.28, 'sawtooth', 0.028, 880); tone(880, 0.22, 'sawtooth', 0.024, 540, 0.24); }
    else if (name === 'bonus') { tone(784, 0.14, 'triangle', 0.12); tone(1046, 0.2, 'triangle', 0.12, null, 0.1); }
    else if (name === 'over-game') { tone(392, 0.3, 'triangle', 0.12); tone(330, 0.3, 'triangle', 0.12, null, 0.24); tone(262, 0.45, 'triangle', 0.12, null, 0.48); }
    else if (name === 'click') tone(600, 0.06, 'triangle', 0.07);
  }

  /* ---------- game state ---------- */
  var G = null;
  var difficulty = load('difficulty', 'classic');
  if (!DIFFS[difficulty]) difficulty = 'classic';
  var tileEls = [];
  var focusIdx = 0;
  var dragging = false, dragMoved = false;
  var peekUntil = 0, hintChain = [], hintUntil = 0;
  var lastTick = 0, rafId = 0;

  function idx(r, c) { return r * N + c; }
  function rc(i) { return [Math.floor(i / N), i % N]; }
  function adjacent(a, b) {
    var A = rc(a), B = rc(b);
    return Math.abs(A[0] - B[0]) <= 1 && Math.abs(A[1] - B[1]) <= 1 && a !== b;
  }
  function neighbours(i) {
    var p = rc(i), out = [];
    for (var dr = -1; dr <= 1; dr++) for (var dc = -1; dc <= 1; dc++) {
      if (!dr && !dc) continue;
      var r = p[0] + dr, c = p[1] + dc;
      if (r >= 0 && r < N && c >= 0 && c < N) out.push(idx(r, c));
    }
    return out;
  }
  function newValue() {
    // Weighted 1..9, small numbers more common so chains stay interesting.
    var table = [1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4, 5, 5, 5, 6, 6, 7, 7, 8, 9];
    return pick(table);
  }

  function catCountFor(round) {
    var d = DIFFS[G.difficulty];
    return Math.min(d.maxCats, d.cats + Math.floor((round - 1) / d.catEvery));
  }
  function placeCats(keepOff) {
    var count = catCountFor(G.round);
    var spots = shuffled(G.tiles.map(function (_, i) { return i; })
      .filter(function (i) { return !keepOff || keepOff.indexOf(i) === -1; }));
    G.cats = {};
    for (var k = 0; k < count && k < spots.length; k++) G.cats[spots[k]] = k % CAT_COLORS.length;
  }

  /* A target is always reachable: it is the sum of a real neighbouring chain. */
  function makeTarget() {
    var d = DIFFS[G.difficulty];
    var len = randInt(d.path[0], d.path[1]);
    var chain = [randInt(0, N * N - 1)];
    while (chain.length < len) {
      var opts = neighbours(chain[chain.length - 1]).filter(function (i) { return chain.indexOf(i) === -1; });
      if (!opts.length) break;
      chain.push(pick(opts));
    }
    G.solution = chain;
    G.target = chain.reduce(function (s, i) { return s + G.tiles[i]; }, 0);
    G.chain = [];
    G.patienceLeft = d.patience;
    peekUntil = 0; hintChain = []; hintUntil = 0;
    if (G.laser > 0) { hintChain = chain.slice(); hintUntil = performance.now() + 2600; }
  }

  /* Find any exact chain (for Hint). Depth-first, capped. */
  function findSolution() {
    var target = G.target, tiles = G.tiles, found = null, budget = 60000;
    function dfs(chain, sum) {
      if (found || budget-- <= 0) return;
      if (sum === target && chain.length >= 2) { found = chain.slice(); return; }
      if (sum >= target || chain.length >= 8) return;
      var next = neighbours(chain[chain.length - 1]);
      for (var k = 0; k < next.length; k++) {
        var i = next[k];
        if (chain.indexOf(i) !== -1) continue;
        chain.push(i); dfs(chain, sum + tiles[i]); chain.pop();
        if (found) return;
      }
    }
    var starts = shuffled(tiles.map(function (_, i) { return i; }));
    for (var s = 0; s < starts.length && !found; s++) dfs([starts[s]], tiles[starts[s]]);
    return found || G.solution;
  }

  function chainSum() { return G.chain.reduce(function (s, i) { return s + G.tiles[i]; }, 0); }

  function startGame(diff, seed) {
    if (diff && DIFFS[diff]) difficulty = diff;
    if (typeof seed === 'number') rngState = seed >>> 0;
    save('difficulty', difficulty);
    G = {
      difficulty: difficulty, tiles: [], cats: {}, chain: [], target: 0, solution: [],
      score: 0, round: 1, lives: 9, mult: 1, streak: 0, treats: 1,
      feather: 0, bell: 0, laser: 0, blanket: false,
      state: 'playing', perfects: 0, overs: 0, bestChain: 0, patienceLeft: 0
    };
    for (var i = 0; i < N * N; i++) G.tiles.push(newValue());
    placeCats(null);
    makeTarget();
    els.start.classList.add('hidden');
    els.play.classList.remove('hidden');
    hideOverlay();
    els['hud-mode'].classList.remove('hidden');
    els.scoreboard.classList.remove('hidden');
    els['btn-pause'].classList.remove('hidden');
    setMessage('Make ' + G.target + ' with a chain of neighbours.', '');
    render();
    startLoop();
    announce('New game. Make ' + G.target + '.');
  }

  /* ---------- rendering ---------- */
  function catSvg(color) {
    return '<svg class="cat-face" viewBox="0 0 52 52" aria-hidden="true">' +
      '<path d="M14 20l-3-9 9 5zM38 20l3-9-9 5z" fill="' + color + '"/>' +
      '<circle cx="26" cy="29" r="15" fill="' + color + '"/>' +
      '<path d="M15 17l-1.5-4 4.5 2.5zM37 17l1.5-4-4.5 2.5z" fill="#ff8fa3"/>' +
      '<path d="M17 28q2.5 2.5 5 0M30 28q2.5 2.5 5 0" stroke="#4a2f1d" stroke-width="2" fill="none" stroke-linecap="round"/>' +
      '<path d="M24 33h4l-2 2.4z" fill="#ff6b8a"/>' +
      '<path d="M26 35.4q0 2.6-3.4 2.6M26 35.4q0 2.6 3.4 2.6" stroke="#4a2f1d" stroke-width="1.6" fill="none" stroke-linecap="round"/>' +
      '</svg>';
  }
  function buildBoard() {
    els.board.innerHTML = '';
    tileEls = [];
    for (var i = 0; i < N * N; i++) {
      (function (i) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'tile';
        b.dataset.i = i;
        b.addEventListener('pointerdown', function (e) {
          e.preventDefault();
          dragging = true; dragMoved = false;
          focusIdx = i;
          pressTile(i, false);
        });
        b.addEventListener('focus', function () { focusIdx = i; });
        els.board.appendChild(b);
        tileEls.push(b);
      })(i);
    }
    els.board.addEventListener('pointermove', function (e) {
      if (!dragging || !G || G.state !== 'playing') return;
      var el = document.elementFromPoint(e.clientX, e.clientY);
      if (el && el.classList && el.classList.contains('tile')) {
        var i = Number(el.dataset.i);
        if (G.chain[G.chain.length - 1] !== i) { dragMoved = true; pressTile(i, true); }
      }
    });
    window.addEventListener('pointerup', function () { dragging = false; });
  }

  function render() {
    if (!G) return;
    els['hud-mode-name'].textContent = DIFFS[G.difficulty].label;
    els['hud-mode-sub'].textContent = G.difficulty === 'cosy' ? 'No clock — take your time'
      : G.difficulty === 'spicy' ? 'Watch the cats\' patience' : 'Multiplier drains slowly';
    els['stat-score'].textContent = G.score.toLocaleString('en-GB');
    els['stat-round'].textContent = G.round;
    els['stat-mult'].textContent = '×' + G.mult.toFixed(1);
    els['stat-lives'].textContent = '♥ ' + G.lives;
    els['stat-lives'].setAttribute('aria-label', G.lives + (G.lives === 1 ? ' life' : ' lives'));
    els['target-num'].textContent = G.target;
    var sum = chainSum();
    els['sum-num'].textContent = sum;
    var cls = sum === G.target && G.chain.length ? 'exact' : (sum > G.target ? 'over' : '');
    els['sum-line'].className = cls;
    els['sum-fill'].className = cls;
    els['sum-fill'].style.width = Math.min(100, G.target ? sum / G.target * 100 : 0) + '%';
    var d = DIFFS[G.difficulty];
    els['patience-wrap'].classList.toggle('hidden', !d.patience);
    if (d.patience) els['patience-fill'].style.width = Math.max(0, G.patienceLeft / d.patience * 100) + '%';

    var now = performance.now();
    var reveal = now < peekUntil || G.feather > 0;
    var showHint = now < hintUntil;
    for (var i = 0; i < N * N; i++) {
      var b = tileEls[i], pos = G.chain.indexOf(i), isCat = G.cats[i] !== undefined;
      b.className = 'tile' + (isCat ? ' cat' : '') + (pos !== -1 ? ' selected' : '') +
        (showHint && hintChain.indexOf(i) !== -1 ? ' hinted' : '');
      var p = rc(i);
      if (isCat) {
        b.innerHTML = catSvg(CAT_COLORS[G.cats[i]]) +
          (reveal ? '<span class="cat-num">' + G.tiles[i] + '</span>' : '') +
          (pos !== -1 ? '<span class="order">' + (pos + 1) + '</span>' : '');
        b.setAttribute('aria-label', 'Row ' + (p[0] + 1) + ' column ' + (p[1] + 1) + ': a cat is hiding this number' +
          (reveal ? ', it is ' + G.tiles[i] : '') + (pos !== -1 ? ', in your chain at position ' + (pos + 1) : ''));
      } else {
        b.innerHTML = '<span>' + G.tiles[i] + '</span>' +
          (pos !== -1 ? '<span class="order">' + (pos + 1) + '</span>' : '');
        b.setAttribute('aria-label', 'Row ' + (p[0] + 1) + ' column ' + (p[1] + 1) + ': ' + G.tiles[i] +
          (pos !== -1 ? ', in your chain at position ' + (pos + 1) : ''));
      }
    }
    els['btn-undo'].disabled = !G.chain.length || G.state !== 'playing';
    els['btn-clear'].disabled = !G.chain.length || G.state !== 'playing';
    els['btn-peek'].disabled = G.treats < 1 || G.state !== 'playing' || !Object.keys(G.cats).length;
    els['btn-hint'].disabled = G.treats < 1 || G.state !== 'playing';
    els['treats-peek'].textContent = G.treats;
    els['treats-hint'].textContent = G.treats;
    var pounce = els['btn-pounce'];
    pounce.disabled = G.state !== 'playing' || G.chain.length < 2 || sum < G.target;
    pounce.className = cls;
    pounce.textContent = sum === G.target && G.chain.length >= 2 ? 'Purrfect pounce!'
      : sum > G.target ? 'Pounce (+' + (sum - G.target) + ' over)'
      : G.chain.length ? 'Need ' + (G.target - sum) + ' more' : 'Pounce!';

    var chips = [];
    if (G.feather > 0) chips.push('🪶 Feather toy · ' + G.feather);
    if (G.bell > 0) chips.push('🔔 Golden bell ×2 · ' + G.bell);
    if (G.laser > 0) chips.push('🔴 Laser pointer · ' + G.laser);
    if (G.blanket) chips.push('🧶 Cosy blanket ready');
    if (G.streak >= 2) chips.push('🔥 Perfect streak ' + G.streak);
    els.effects.innerHTML = chips.map(function (c) { return '<span class="effect-chip">' + c + '</span>'; }).join('');
  }

  function setMessage(text, cls) {
    els.message.textContent = text;
    els.message.className = cls || '';
  }
  function announce(text) { els.live.textContent = text; }

  /* ---------- play ---------- */
  function pressTile(i, fromDrag) {
    if (!G || G.state !== 'playing') return;
    ensureAudio();
    var pos = G.chain.indexOf(i);
    if (pos !== -1) {
      if (fromDrag) {
        // Dragging back over the previous tile undoes the last step.
        if (pos === G.chain.length - 2) { G.chain.pop(); sfx('deselect', G.chain.length); render(); }
        return;
      }
      G.chain = G.chain.slice(0, pos);
      sfx('deselect', G.chain.length);
      render();
      return;
    }
    if (G.chain.length && !adjacent(G.chain[G.chain.length - 1], i)) {
      if (!fromDrag) {
        sfx('bad');
        var b = tileEls[i];
        if (!reduced) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); }
        setMessage('Tiles must touch the last one in your chain — diagonals count.', 'bad');
      }
      return;
    }
    G.chain.push(i);
    sfx('select', G.chain.length);
    if (!reduced) { var el = tileEls[i]; el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop'); }
    render();
  }

  function submit() {
    if (!G || G.state !== 'playing' || G.chain.length < 2) return;
    var sum = chainSum();
    if (sum < G.target) { setMessage('You need ' + (G.target - sum) + ' more before you pounce.', 'bad'); sfx('bad'); return; }
    var over = sum - G.target;
    var catTiles = G.chain.filter(function (i) { return G.cats[i] !== undefined; }).length;
    var tilePoints = G.chain.reduce(function (s, i) {
      return s + G.tiles[i] * (G.cats[i] !== undefined ? 3 : 1);
    }, 0);
    var points = Math.round(tilePoints * G.chain.length * G.mult * (G.bell > 0 ? 2 : 1));
    G.bestChain = Math.max(G.bestChain, G.chain.length);
    var msg, cls;
    if (over === 0) {
      points += Math.round(G.target * 5 * G.mult);
      G.perfects++; G.streak++;
      G.mult = Math.min(5, G.mult + 0.5);
      if (G.streak % 3 === 0) { G.treats++; msg = 'Purrfect! +' + points + ' and a fish treat for the streak.'; }
      else msg = 'Purrfect sum! +' + points + (catTiles ? ' — the cat tile paid triple.' : '.');
      cls = 'good'; sfx('perfect');
      if (catTiles && rand() < 0.6) setTimeout(function () { sfx('meow'); }, 260);
    } else {
      G.overs++; G.streak = 0;
      G.mult = Math.max(1, G.mult - 0.5);
      var cost = Math.min(over, DIFFS[G.difficulty].overshootCap);
      if (G.blanket) { G.blanket = false; cost = 0; msg = 'Over by ' + over + ', but the cosy blanket saved your lives. +' + points + '.'; }
      else {
        G.lives -= cost;
        msg = 'Over by ' + over + ' — that costs ' + cost + (cost === 1 ? ' life' : ' lives') + '. +' + points + '.';
      }
      cls = 'bad'; sfx('over');
    }
    G.score += points;
    announce(msg);
    advanceRound(msg, cls);
  }

  function advanceRound(msg, cls) {
    // Used tiles grow by one (9 wraps to 1); a few neighbours get rerolled.
    var used = G.chain.slice();
    used.forEach(function (i) { G.tiles[i] = G.tiles[i] >= 9 ? 1 : G.tiles[i] + 1; });
    var near = {};
    used.forEach(function (i) { neighbours(i).forEach(function (j) { near[j] = true; }); });
    Object.keys(near).forEach(function (j) {
      if (used.indexOf(Number(j)) === -1 && rand() < 0.22) G.tiles[j] = newValue();
    });
    if (G.feather > 0) G.feather--;
    if (G.bell > 0) G.bell--;
    if (G.laser > 0) G.laser--;
    G.round++;
    if (G.lives <= 0) { G.lives = 0; render(); gameOver(); return; }
    placeCats(used);
    makeTarget();
    setMessage(msg + '  Next: make ' + G.target + '.', cls);
    render();
    if ((G.round - 1) % 5 === 0) offerBonus();
  }

  function patienceExpired() {
    G.streak = 0;
    G.mult = Math.max(1, G.mult - 0.5);
    G.lives -= 1;
    sfx('over');
    var msg = 'The cats lost patience — that costs 1 life.';
    announce(msg);
    G.chain = [];
    advanceRound(msg, 'bad');
  }

  function offerBonus() {
    G.state = 'bonus';
    var choices = shuffled(BONUSES).slice(0, 3);
    els['ov-title'].textContent = 'Round ' + G.round + ' · choose a treat';
    els['ov-name'].textContent = 'Catculus';
    els['ov-text'].textContent = 'The cats are pleased with you. Pick one:';
    els.actions.classList.add('hidden');
    var box = els['bonus-choices'];
    box.innerHTML = '';
    box.classList.remove('hidden');
    choices.forEach(function (bonus) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'pp-btn';
      b.dataset.bonus = bonus.id;
      b.innerHTML = bonus.name + '<small>' + bonus.text + '</small>';
      b.addEventListener('click', function () {
        bonus.apply(G);
        sfx('bonus');
        G.state = 'playing';
        hideOverlay();
        setMessage(bonus.name + ' chosen. Make ' + G.target + '.', 'good');
        announce(bonus.name + ' chosen.');
        render();
      });
      box.appendChild(b);
    });
    els.overlay.classList.remove('hidden');
    var first = box.querySelector('button');
    if (first) first.focus();
    render();
  }

  function gameOver() {
    G.state = 'over';
    sfx('over-game');
    var key = 'best-' + G.difficulty;
    var best = load(key, 0);
    var isBest = G.score > best;
    if (isBest) save(key, G.score);
    save('games', load('games', 0) + 1);
    els['ov-title'].textContent = 'Out of lives';
    els['ov-name'].textContent = 'Catculus';
    els['ov-text'].textContent =
      'Score ' + G.score.toLocaleString('en-GB') + (isBest ? ' — a new best on ' + DIFFS[G.difficulty].label + '!' : ' · best ' + Math.max(best, G.score).toLocaleString('en-GB')) +
      '\nRounds ' + (G.round - 1) + ' · purrfect sums ' + G.perfects + ' · longest chain ' + G.bestChain + ' tiles.';
    showPanel('Play again', 'Change difficulty', 'Main menu');
    announce('Game over. Score ' + G.score + '.');
    updateRecord();
  }

  /* ---------- overlay / pause ---------- */
  var overlayMode = null;
  function showPanel(primary, secondary, tertiary) {
    els['bonus-choices'].classList.add('hidden');
    els.actions.classList.remove('hidden');
    els['ov-primary'].textContent = primary;
    els['ov-secondary'].textContent = secondary;
    els['ov-tertiary'].textContent = tertiary;
    els.overlay.classList.remove('hidden');
    els['ov-primary'].focus();
  }
  function hideOverlay() {
    els.overlay.classList.add('hidden');
    els['bonus-choices'].classList.add('hidden');
    overlayMode = null;
  }
  function pauseGame() {
    if (!G || G.state !== 'playing') return;
    G.state = 'paused';
    overlayMode = 'pause';
    els['ov-title'].textContent = 'Paused';
    els['ov-name'].textContent = 'Catculus';
    els['ov-text'].textContent = 'Score ' + G.score.toLocaleString('en-GB') + ' · round ' + G.round + ' · make ' + G.target + '. The cats are napping.';
    showPanel('Resume', 'Restart', 'Main menu');
    render();
  }
  function resumeGame() {
    if (!G || G.state !== 'paused') return;
    G.state = 'playing';
    hideOverlay();
    render();
  }
  function toMenu() {
    if (G) G.state = 'menu';
    hideOverlay();
    els.play.classList.add('hidden');
    els.start.classList.remove('hidden');
    els['hud-mode'].classList.add('hidden');
    els.scoreboard.classList.add('hidden');
    els['btn-pause'].classList.add('hidden');
    updateRecord();
    els['btn-play'].focus();
  }

  /* ---------- loop: multiplier drain + spicy patience ---------- */
  function startLoop() {
    if (rafId) return;
    lastTick = performance.now();
    var step = function (now) {
      rafId = requestAnimationFrame(step);
      var dt = Math.min(0.1, (now - lastTick) / 1000);
      lastTick = now;
      if (!G || G.state !== 'playing') return;
      var d = DIFFS[G.difficulty], dirty = false;
      if (d.drain && G.mult > 1) {
        G.mult = Math.max(1, G.mult - d.drain * dt);
        dirty = true;
      }
      if (d.patience) {
        G.patienceLeft -= dt;
        dirty = true;
        if (G.patienceLeft <= 0) { patienceExpired(); return; }
      }
      if ((peekUntil && now > peekUntil) || (hintUntil && now > hintUntil)) {
        peekUntil = 0; hintUntil = 0; hintChain = []; dirty = true;
      }
      if (dirty) render();
    };
    rafId = requestAnimationFrame(step);
  }

  /* ---------- controls ---------- */
  function updateSoundBtn() {
    els['btn-sound'].setAttribute('aria-pressed', String(!muted));
    els['btn-sound'].setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  }
  function updateRecord() {
    var best = load('best-' + difficulty, 0);
    els.record.textContent = best > 0
      ? 'Best on ' + DIFFS[difficulty].label + ': ' + best.toLocaleString('en-GB') + ' · ' + load('games', 0) + ' games played'
      : 'Exact sums raise your multiplier. Going over costs lives — you have nine.';
  }
  function syncDiffButtons() {
    document.querySelectorAll('[data-diff]').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.diff === difficulty));
    });
    updateRecord();
  }

  document.querySelectorAll('[data-diff]').forEach(function (b) {
    b.addEventListener('click', function () {
      difficulty = b.dataset.diff;
      save('difficulty', difficulty);
      sfx('click');
      syncDiffButtons();
      b.blur();
    });
  });
  els['btn-play'].addEventListener('click', function () { ensureAudio(); sfx('click'); startGame(); this.blur(); });
  els['btn-pause'].addEventListener('click', function () { pauseGame(); this.blur(); });
  els['btn-sound'].addEventListener('click', function () {
    muted = !muted;
    save('muted', muted);
    updateSoundBtn();
    if (!muted) { ensureAudio(); sfx('click'); }
    this.blur();
  });
  els['btn-undo'].addEventListener('click', function () {
    if (G && G.state === 'playing' && G.chain.length) { G.chain.pop(); sfx('deselect', G.chain.length); render(); }
    this.blur();
  });
  els['btn-clear'].addEventListener('click', function () {
    if (G && G.state === 'playing') { G.chain = []; sfx('deselect', 0); render(); }
    this.blur();
  });
  els['btn-peek'].addEventListener('click', function () {
    if (!G || G.state !== 'playing' || G.treats < 1) return;
    G.treats--; peekUntil = performance.now() + 2500;
    sfx('meow');
    setMessage('The cats lift their tails for a moment…', '');
    render(); this.blur();
  });
  els['btn-hint'].addEventListener('click', function () {
    if (!G || G.state !== 'playing' || G.treats < 1) return;
    G.treats--;
    hintChain = findSolution();
    hintUntil = performance.now() + 2200;
    sfx('bonus');
    setMessage('Follow the golden tiles — that chain makes ' + G.target + '.', 'good');
    render(); this.blur();
  });
  els['btn-pounce'].addEventListener('click', function () { submit(); this.blur(); });

  els['ov-primary'].addEventListener('click', function () {
    if (!G) return;
    if (G.state === 'paused') resumeGame();
    else if (G.state === 'over') startGame(G.difficulty);
  });
  els['ov-secondary'].addEventListener('click', function () {
    if (!G) return;
    if (G.state === 'over') toMenu();
    else startGame(G.difficulty);
  });
  els['ov-tertiary'].addEventListener('click', function () { toMenu(); });

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
    var inPlay = G && !els.play.classList.contains('hidden');
    if (e.key === 'm' || e.key === 'M') {
      if (!e.metaKey && !e.ctrlKey) els['btn-sound'].click();
      return;
    }
    if (!inPlay) return;
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      if (G.state === 'playing') { e.preventDefault(); pauseGame(); }
      else if (G.state === 'paused') { e.preventDefault(); resumeGame(); }
      return;
    }
    if (G.state !== 'playing') return;
    var p = rc(focusIdx), moved = true;
    if (e.key === 'ArrowUp') p[0] = Math.max(0, p[0] - 1);
    else if (e.key === 'ArrowDown') p[0] = Math.min(N - 1, p[0] + 1);
    else if (e.key === 'ArrowLeft') p[1] = Math.max(0, p[1] - 1);
    else if (e.key === 'ArrowRight') p[1] = Math.min(N - 1, p[1] + 1);
    else moved = false;
    if (moved) {
      e.preventDefault();
      focusIdx = idx(p[0], p[1]);
      tileEls[focusIdx].focus();
      return;
    }
    if (e.key === ' ' && document.activeElement && document.activeElement.classList.contains('tile')) {
      e.preventDefault();
      pressTile(focusIdx, false);
    } else if (e.key === 'Enter' && document.activeElement && document.activeElement.classList.contains('tile')) {
      e.preventDefault();
      submit();
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      if (G.chain.length) { G.chain.pop(); sfx('deselect', G.chain.length); render(); }
    } else if (e.key === 'h' || e.key === 'H') {
      els['btn-hint'].click();
    }
  });

  document.addEventListener('visibilitychange', function () {
    if (document.hidden && G && G.state === 'playing') pauseGame();
  });

  /* ---------- fullscreen: red button inside the game, menu included ----------
     iPhone Safari has no element fullscreen: the button stays hidden.
     If the request is refused (iframe without allowfullscreen) it hides. */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { els['btn-fullscreen'].setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) els['btn-fullscreen'].classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  els['btn-fullscreen'].addEventListener('click', function () {
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { els['btn-fullscreen'].classList.add('hidden'); });
    } catch (err) { els['btn-fullscreen'].classList.add('hidden'); }
    this.blur();
  });

  /* ---------- boot ---------- */
  buildBoard();
  syncDiffButtons();
  updateSoundBtn();
  updateRecord();

  /* Small public API for automated checks and screenshot recipes. */
  window.Catculus = {
    start: function (diff, seed) { startGame(diff, seed); },
    snapshot: function () {
      if (!G) return null;
      return {
        difficulty: G.difficulty, state: G.state, tiles: G.tiles.slice(),
        cats: Object.keys(G.cats).map(Number), chain: G.chain.slice(),
        target: G.target, sum: chainSum(), score: G.score, round: G.round,
        lives: G.lives, mult: G.mult, treats: G.treats, streak: G.streak,
        perfects: G.perfects, solution: G.solution.slice()
      };
    },
    press: function (i) { pressTile(i, false); },
    playSolution: function () {
      if (!G) return;
      G.chain = [];
      findSolution().forEach(function (i) { pressTile(i, false); });
    },
    submit: submit,
    pause: pauseGame,
    resume: resumeGame,
    chooseBonus: function (n) {
      var btns = els['bonus-choices'].querySelectorAll('button');
      if (btns[n || 0]) btns[n || 0].click();
    }
  };
})();
