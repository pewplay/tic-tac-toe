'use strict';
/* Tic Tac Toe by PewPlay — original turn-based match.
   Modes: vs Computer (Easy random, Normal blocks with the odd mistake,
   Hard is a perfect minimax that never loses; play X or O),
   2 players on one device, Online (common lobby, host arbitrates moves).
   First to 3 round wins takes the match; the starter alternates every
   round so neither mark keeps the first-move edge. Turn-based: no
   realtime netcode, moves are validated by the host.
   Zero-bar HUD on a paper board (chalkboard in dark theme): mode panel
   top-left, big X/O rounds scoreboard top-centre with the turn side
   tinted, red fullscreen top-right, mini ping bottom-left online
   only. Tap a square to play: no touch buttons. */
(function () {
  var GAME_ID = 'tic-tac-toe';
  var TARGET = 3;
  var LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];

  var startEl = document.getElementById('start');
  var stageEl = document.getElementById('stage');
  var overlayEl = document.getElementById('overlay');
  var hudModeEl = document.getElementById('hud-mode');
  var scoreEl = document.getElementById('scoreboard');
  var pingEl = document.getElementById('ping');
  var pingMs = document.getElementById('ping-ms');
  var resultEl = document.getElementById('result');
  var hintEl = document.getElementById('hint');
  var boardEl = document.getElementById('board');
  var nextBtn = document.getElementById('btn-next');
  var recordEl = document.getElementById('record');
  var reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var cells = [];
  for (var ci = 0; ci < 9; ci++) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'cell';
    b.dataset.i = String(ci);
    b.innerHTML = '<svg aria-hidden="true"><use href="#i-x"/></svg>';
    boardEl.appendChild(b);
    cells.push(b);
  }

  function store(k, v) {
    try {
      if (v === undefined) return localStorage.getItem(GAME_ID + ':' + k);
      localStorage.setItem(GAME_ID + ':' + k, v);
    } catch (e) { return null; }
  }
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ---------- rules (board holds slot 0/1, or -1 for empty) ---------- */
  function lineOf(board) {
    for (var i = 0; i < LINES.length; i++) {
      var L = LINES[i], v = board[L[0]];
      if (v >= 0 && v === board[L[1]] && v === board[L[2]]) return L;
    }
    return null;
  }
  function winnerOf(board) {
    var L = lineOf(board);
    return L ? board[L[0]] : -1;
  }
  function empties(board) {
    var out = [];
    for (var i = 0; i < 9; i++) if (board[i] < 0) out.push(i);
    return out;
  }

  /* ---------- computer opponent ---------- */
  function minimax(board, turn, me, depth) {
    var w = winnerOf(board);
    if (w === me) return 10 - depth;
    if (w >= 0) return depth - 10;
    var free = empties(board);
    if (!free.length) return 0;
    var best = turn === me ? -99 : 99;
    for (var i = 0; i < free.length; i++) {
      board[free[i]] = turn;
      var s = minimax(board, 1 - turn, me, depth + 1);
      board[free[i]] = -1;
      best = turn === me ? Math.max(best, s) : Math.min(best, s);
    }
    return best;
  }
  function bestMove(board, me) {
    var free = empties(board), bestScore = -99, best = [];
    for (var i = 0; i < free.length; i++) {
      board[free[i]] = me;
      var s = minimax(board, 1 - me, me, 0);
      board[free[i]] = -1;
      if (s > bestScore) { bestScore = s; best = [free[i]]; }
      else if (s === bestScore) best.push(free[i]);
    }
    return best[(Math.random() * best.length) | 0];
  }
  function winningCell(board, slot) {
    var free = empties(board);
    for (var i = 0; i < free.length; i++) {
      board[free[i]] = slot;
      var w = winnerOf(board) === slot;
      board[free[i]] = -1;
      if (w) return free[i];
    }
    return -1;
  }
  function aiMove(board, me, lvl) {
    var free = empties(board);
    if (!free.length) return -1;
    var rnd = function () { return free[(Math.random() * free.length) | 0]; };
    if (lvl === 2) return bestMove(board.slice(), me);
    if (lvl === 0) return rnd();
    // Normal: win, block, centre, corner — but blunders 1 time in 5.
    if (Math.random() < 0.2) return rnd();
    var c = winningCell(board.slice(), me);
    if (c >= 0) return c;
    c = winningCell(board.slice(), 1 - me);
    if (c >= 0) return c;
    if (board[4] < 0) return 4;
    var corners = [0, 2, 6, 8].filter(function (i) { return board[i] < 0; });
    if (corners.length) return corners[(Math.random() * corners.length) | 0];
    return rnd();
  }

  /* ---------- sound (generated, no files) ---------- */
  var audio = null, muted = store('muted') === '1';
  function beep(freq, dur, type, vol, slideTo) {
    if (muted) return;
    try {
      if (!audio) audio = new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      var o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
      o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(vol || 0.1, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(audio.destination); o.start(t); o.stop(t + dur + 0.02);
    } catch (e) { /* no audio */ }
  }
  var sClick = function () { beep(520, 0.06, 'triangle', 0.06); };
  var sX = function () { beep(660, 0.09, 'triangle', 0.08, 880); };
  var sO = function () { beep(440, 0.09, 'sine', 0.09, 560); };
  var sWin = function () { [523, 659, 784].forEach(function (f, i) { setTimeout(function () { beep(f, 0.22, 'triangle', 0.09); }, i * 110); }); };
  var sLose = function () { beep(330, 0.3, 'triangle', 0.09, 196); };
  var sDraw = function () { beep(440, 0.16, 'sine', 0.08); };

  /* ---------- state ---------- */
  var mode = 'cpu';               // cpu | duo | online
  var level = clamp(parseInt(store('level') || '1', 10) || 0, 0, 2);
  var humanMark = clamp(parseInt(store('mark') || '0', 10) || 0, 0, 1); // 0 = play X
  var playing = false, paused = false, panelOpen = false;
  var S = null;
  var timers = [];
  var counted = false;

  /* online */
  var room = null, mySlot = 0, stateSeq = 0, appliedSeq = 0;
  var againMe = false, againPeer = false;
  var lastPeerSeen = 0, lastPeerBeat = 0, beatTimer = 0, waitingShown = false, hiddenSince = 0;

  function after(sec, fn) { timers.push({ t: sec, fn: fn }); }
  function symbolOf(slot) { return slot === S.xSlot ? 'X' : 'O'; }
  function names() {
    if (mode === 'cpu') return ['You', 'CPU'];
    if (mode === 'duo') return ['Player 1', 'Player 2'];
    return mySlot === 0 ? ['You', 'Rival'] : ['Rival', 'You'];
  }
  function resetMatch(xSlot) {
    S = {
      round: 1, scores: [0, 0], draws: 0, streaks: [0, 0],
      board: [-1,-1,-1,-1,-1,-1,-1,-1,-1],
      xSlot: xSlot, starter: xSlot, turn: xSlot,
      phase: 'play', winLine: null, lastMove: -1, roundWinner: -2,
      over: false, winner: -1
    };
    counted = false; timers = [];
  }
  function myTurn() {
    if (!playing || !S || S.over || paused || panelOpen || S.phase !== 'play') return false;
    if (mode === 'cpu') return S.turn === 0;
    if (mode === 'online') return S.turn === mySlot;
    return true;
  }

  /* ---------- rendering ---------- */
  function updateUI() {
    if (!S) return;
    var n = names();
    var xSlot = S.xSlot, oSlot = 1 - S.xSlot;
    document.getElementById('hud-mode-name').textContent =
      mode === 'cpu' ? 'vs Computer' : mode === 'duo' ? '2 Players' : 'Online';
    document.getElementById('hud-mode-sub').textContent =
      mode === 'cpu' ? ['Easy', 'Normal', 'Hard'][level] + ' · you play ' + symbolOf(0)
      : mode === 'duo' ? 'X vs O · first to ' + TARGET + ' rounds'
      : 'You play ' + symbolOf(mySlot) + ' · first to ' + TARGET + ' rounds';
    document.getElementById('sb-name-x').textContent = n[xSlot];
    document.getElementById('sb-name-o').textContent = n[oSlot];
    document.getElementById('sb-score-x').textContent = S.scores[xSlot];
    document.getElementById('sb-score-o').textContent = S.scores[oSlot];
    document.getElementById('sb-side-x').classList.toggle('turn', !S.over && S.phase === 'play' && S.turn === xSlot);
    document.getElementById('sb-side-o').classList.toggle('turn', !S.over && S.phase === 'play' && S.turn === oSlot);
    document.getElementById('hud-turn').textContent = S.over ? 'Match over' :
      S.phase === 'end' ? 'Round ' + S.round + ' over' :
      symbolOf(S.turn) + ' to move · round ' + S.round;
    document.getElementById('hud-draws').textContent = 'Draws ' + S.draws;
    var scoreLine = n[0] + ' ' + symbolOf(0) + ' ' + S.scores[0] + ' — ' + S.scores[1] + ' ' + symbolOf(1) + ' ' + n[1];
    scoreEl.setAttribute('aria-label', scoreLine);
    var can = myTurn();
    cells.forEach(function (cell, i) {
      var v = S.board[i];
      var row = (i / 3 | 0) + 1, col = (i % 3) + 1;
      cell.classList.toggle('playable', can && v < 0);
      cell.classList.toggle('last', i === S.lastMove && S.phase === 'play');
      cell.classList.toggle('win', !!(S.winLine && S.winLine.indexOf(i) >= 0));
      cell.disabled = !(can && v < 0);
      if (v >= 0) {
        cell.innerHTML = '<svg class="mark" aria-hidden="true"><use href="#i-' + symbolOf(v).toLowerCase() + '"/></svg>';
        cell.setAttribute('aria-label', 'Row ' + row + ' column ' + col + ', ' + symbolOf(v));
      } else {
        cell.innerHTML = '<svg class="ghost" aria-hidden="true"><use href="#i-' + symbolOf(S.turn).toLowerCase() + '"/></svg>';
        cell.setAttribute('aria-label', 'Row ' + row + ' column ' + col + ', empty');
      }
    });
    nextBtn.classList.toggle('hidden', !(mode !== 'online' && S.phase === 'end' && !S.over));
    hintEl.textContent = hintText();
    stageEl.setAttribute('aria-label', 'Tic Tac Toe board. ' + scoreLine + '. ' + resultEl.textContent);
  }
  function hintText() {
    if (!S || S.over) return '';
    if (S.phase === 'end') return mode === 'online' ? 'Next round in a moment…' : 'Press Enter for the next round';
    if (mode === 'cpu') return S.turn === 0 ? 'Your move — tap a square (keys 1–9)' : 'CPU is thinking…';
    if (mode === 'duo') return names()[S.turn] + ' (' + symbolOf(S.turn) + '), tap a square';
    return S.turn === mySlot ? 'Your move — tap a square (keys 1–9)' : 'Waiting for your rival…';
  }

  /* ---------- moves (shared by every mode) ---------- */
  function applyMove(slot, i) {
    if (!S || S.phase !== 'play' || S.over || S.turn !== slot || S.board[i] >= 0) return false;
    S.board[i] = slot;
    S.lastMove = i;
    if (symbolOf(slot) === 'X') sX(); else sO();
    var line = lineOf(S.board);
    if (line) { endRound(slot, line); return true; }
    if (!empties(S.board).length) { endRound(-1, null); return true; }
    S.turn = 1 - S.turn;
    updateUI();
    if (mode === 'cpu' && S.turn === 1 && playing) {
      after(reduced ? 0.15 : 0.45, function () {
        if (mode === 'cpu' && playing && S.phase === 'play' && S.turn === 1) {
          applyMove(1, aiMove(S.board, 1, level));
        }
      });
    }
    return true;
  }
  function endRound(winner, line) {
    S.phase = 'end';
    S.winLine = line;
    S.roundWinner = winner;
    if (winner >= 0) {
      S.scores[winner]++;
      S.streaks[winner]++;
      S.streaks[1 - winner] = 0;
    } else S.draws++;
    if (Math.max(S.scores[0], S.scores[1]) >= TARGET) {
      S.over = true;
      S.winner = S.scores[0] > S.scores[1] ? 0 : 1;
    }
    resultEl.textContent = roundText(winner);
    var youWon = mode === 'duo' ? null : (mode === 'cpu' ? winner === 0 : winner === mySlot);
    if (winner < 0) sDraw(); else if (youWon || mode === 'duo') sWin(); else sLose();
    if (mode === 'cpu') {
      var best = parseInt(store('bestStreak') || '0', 10) || 0;
      if (S.streaks[0] > best) store('bestStreak', String(S.streaks[0]));
    }
    updateUI();
    if (S.over) after(1.1, matchOver);
    else if (mode !== 'online') nextBtn.focus();
  }
  function roundText(winner) {
    var n = names();
    if (winner < 0) return 'Full board — round drawn.';
    if (mode === 'duo') return symbolOf(winner) + ' wins the round — ' + n[winner] + ' scores!';
    var you = mode === 'cpu' ? winner === 0 : winner === mySlot;
    return symbolOf(winner) + ' wins the round — ' + (you ? 'you score!' : (mode === 'cpu' ? 'CPU scores.' : 'rival scores.'));
  }
  function nextRound() {
    if (!S || S.over || S.phase !== 'end') return;
    S.round++;
    S.board = [-1,-1,-1,-1,-1,-1,-1,-1,-1];
    S.starter = 1 - S.starter;          // starter alternates every round
    S.turn = S.starter;
    S.phase = 'play';
    S.winLine = null;
    S.lastMove = -1;
    S.roundWinner = -2;
    resultEl.textContent = '';
    updateUI();
    if (mode === 'cpu' && S.turn === 1) {
      after(reduced ? 0.15 : 0.45, function () {
        if (mode === 'cpu' && playing && S.phase === 'play' && S.turn === 1) {
          applyMove(1, aiMove(S.board, 1, level));
        }
      });
    }
  }
  function matchOver() {
    var n = names();
    var youWon = mode === 'duo' ? null : (mode === 'cpu' ? S.winner === 0 : S.winner === mySlot);
    if (mode === 'cpu' && !counted) {
      counted = true;
      var k = youWon ? 'wins' : 'losses';
      store(k, String((parseInt(store(k) || '0', 10) || 0) + 1));
      updateRecord();
    }
    if (youWon) sWin();
    var title = mode === 'duo' ? n[S.winner] + ' wins the match!' :
      youWon ? 'You win the match!' : (mode === 'cpu' ? 'CPU wins the match' : 'Rival wins the match');
    showPanel('Match over', title + '  ' + S.scores[0] + ' — ' + S.scores[1] +
      (S.draws ? ' · ' + S.draws + ' drawn' : '') +
      (mode === 'online' ? '\nPlay again if your rival agrees too — marks swap.' : ''),
      'Play again', function () { hidePanel(); if (mode === 'online') requestRematch(); else startLocal(mode); },
      'Main menu', openMenu);
  }
  function humanMove(i) {
    if (!myTurn() || S.board[i] >= 0) return;
    if (mode === 'online') {
      if (room.isHost) { if (applyMove(0, i)) { broadcast(); hostAfterRound(); } }
      else sendToHost({ k: 'move', cell: i, round: S.round });
      return;
    }
    applyMove(S.turn, i);
  }

  /* ---------- online: host arbitrates ---------- */
  function sendToHost(msg) {
    if (!room.sendDirect(msg, { reliable: true })) room.send(msg.k, msg);
  }
  function snapshot() {
    return {
      seq: ++stateSeq, round: S.round, scores: S.scores, draws: S.draws,
      streaks: S.streaks, board: S.board, xSlot: S.xSlot, starter: S.starter,
      turn: S.turn, phase: S.phase, winLine: S.winLine, lastMove: S.lastMove,
      roundWinner: S.roundWinner, over: S.over, winner: S.winner
    };
  }
  function broadcast() { if (room) room.replaceState(snapshot()); }
  function hostReceiveMove(cell, round) {
    if (!room || !room.isHost || round !== S.round) return;
    if (applyMove(1, cell)) { broadcast(); hostAfterRound(); }
  }
  function hostAfterRound() {
    if (mode !== 'online' || !room || S.phase !== 'end' || S.over) return;
    after(3.4, function () {           // host advances both screens together
      if (mode !== 'online' || !room || S.over || S.phase !== 'end') return;
      nextRound();
      broadcast();
    });
  }
  function applySnapshot(snap) {
    if (!snap || snap.seq <= appliedSeq) return;
    if (room && room.isHost) { appliedSeq = snap.seq; return; }  // host is authoritative
    appliedSeq = snap.seq;
    var wasOver = S.over, prevPhase = S.phase, prevMoves = S.board.filter(function (v) { return v >= 0; }).length;
    S.round = snap.round; S.scores = snap.scores.slice(); S.draws = snap.draws;
    S.streaks = snap.streaks.slice(); S.board = snap.board.slice();
    S.xSlot = snap.xSlot; S.starter = snap.starter; S.turn = snap.turn;
    S.phase = snap.phase; S.winLine = snap.winLine || null; S.lastMove = snap.lastMove;
    S.roundWinner = snap.roundWinner; S.over = snap.over; S.winner = snap.winner;
    var moves = S.board.filter(function (v) { return v >= 0; }).length;
    if (moves > prevMoves && S.lastMove >= 0) {
      if (symbolOf(S.board[S.lastMove]) === 'X') sX(); else sO();
    }
    if (S.phase === 'end' && prevPhase !== 'end') {
      resultEl.textContent = roundText(S.roundWinner);
      if (S.roundWinner < 0) sDraw();
      else if (S.roundWinner === mySlot) sWin(); else sLose();
    }
    if (S.phase === 'play') resultEl.textContent = '';
    if (!snap.over && panelOpen && againMe) hidePanel();   // rematch started: close before updateUI, else cells stay disabled
    updateUI();
    if (snap.over && !wasOver) after(1.1, matchOver);
    if (!snap.over) { againMe = false; againPeer = false; }
  }
  function requestRematch() {
    againMe = true;
    if (room) { if (!room.sendDirect({ k: 'again' }, { reliable: true })) room.send('again', { k: 'again' }); }
    showPanel('Match over', 'Waiting for your rival to accept the rematch…', 'Waiting…', function () {}, 'Leave match', openMenu);
    checkRematch();
  }
  function checkRematch() {
    if (!room || !room.isHost || !againMe || !againPeer) return;
    againMe = false; againPeer = false;
    hidePanel();
    resetMatch(1 - S.xSlot);            // marks swap for the rematch
    resultEl.textContent = '';
    broadcast();
    updateUI();
  }
  function startOnline(r) {
    room = r; mode = 'online'; mySlot = r.isHost ? 0 : 1;
    playing = true; paused = false; againMe = false; againPeer = false;
    stateSeq = 0; appliedSeq = 0; waitingShown = false;
    lastPeerSeen = performance.now(); lastPeerBeat = 0; beatTimer = 0;
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden'); hudModeEl.classList.remove('hidden'); scoreEl.classList.remove('hidden');
    document.getElementById('btn-pause').classList.remove('hidden');
    hidePanel();
    resetMatch(0);                      // host is X in the first match
    resultEl.textContent = '';
    updateUI();
    if (r.isHost) broadcast();
    r.on('state', function (s) { lastPeerSeen = performance.now(); if (s) applySnapshot(s); });
    r.on('event', function (e) {
      if (e.mine) return;
      lastPeerSeen = performance.now();
      if (e.type === 'move') hostReceiveMove(e.d.cell, e.d.round);
      else if (e.type === 'again') { againPeer = true; checkRematch(); }
    });
    r.on('direct-message', function (msg) {
      lastPeerSeen = performance.now();
      if (msg.k === 'move') hostReceiveMove(msg.cell, msg.round);
      else if (msg.k === 'again') { againPeer = true; checkRematch(); }
    });
    r.on('players-data', function (all) {
      Object.keys(all || {}).forEach(function (uid) {
        if (uid !== r.uid && all[uid] && all[uid].t && all[uid].t !== lastPeerBeat) {
          lastPeerBeat = all[uid].t; lastPeerSeen = performance.now();
        }
      });
    });
    r.on('player-left', function () { leftAlone('Your rival left the match.'); });
    r.on('closed', function (ev) { if (ev && ev.reason !== 'left') leftAlone('The match was closed.'); });
  }
  function leftAlone(text) {
    if (!playing || mode !== 'online') return;
    showPanel('Online', text, 'Main menu', openMenu, 'Main menu', openMenu);
  }
  function leaveOnline() {
    if (room) { var r = room; room = null; try { r.leave(); } catch (e) {} }
  }

  /* ---------- screens ---------- */
  var primaryFn = null, secondaryFn = null;
  function showPanel(eyebrow, text, primary, pf, secondary, sf) {
    document.getElementById('ov-title').textContent = eyebrow;
    document.getElementById('ov-text').textContent = text;
    var p = document.getElementById('ov-primary'), s = document.getElementById('ov-secondary');
    p.textContent = primary; s.textContent = secondary;
    primaryFn = pf; secondaryFn = sf;
    /* pp-sec-dup: niente secondo pulsante uguale al primo */
    document.getElementById('ov-secondary').style.display = (!secondary || secondary === primary) ? 'none' : '';
    overlayEl.classList.remove('hidden'); panelOpen = true;
    p.focus();
  }
  function hidePanel() { overlayEl.classList.add('hidden'); panelOpen = false; paused = false; }
  document.getElementById('ov-primary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (primaryFn) primaryFn(); });
  document.getElementById('ov-secondary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (secondaryFn) secondaryFn(); });

  function startLocal(m) {
    leaveOnline();
    mode = m; playing = true; paused = false;
    startEl.classList.add('hidden');
    stageEl.classList.remove('hidden'); hudModeEl.classList.remove('hidden'); scoreEl.classList.remove('hidden');
    document.getElementById('btn-pause').classList.remove('hidden');
    hidePanel();
    resetMatch(m === 'cpu' ? (humanMark === 0 ? 0 : 1) : 0);
    resultEl.textContent = '';
    updateUI();
    if (mode === 'cpu' && S.turn === 1) {
      after(reduced ? 0.15 : 0.45, function () {
        if (mode === 'cpu' && playing && S.phase === 'play' && S.turn === 1) {
          applyMove(1, aiMove(S.board, 1, level));
        }
      });
    }
  }
  function openMenu() {
    leaveOnline();
    playing = false; paused = false; timers = [];
    hidePanel();
    stageEl.classList.add('hidden'); hudModeEl.classList.add('hidden'); scoreEl.classList.add('hidden');
    pingEl.classList.add('hidden');
    document.getElementById('btn-pause').classList.add('hidden');
    startEl.classList.remove('hidden');
    updateRecord();
  }
  function updateRecord() {
    var w = parseInt(store('wins') || '0', 10) || 0, l = parseInt(store('losses') || '0', 10) || 0;
    var best = parseInt(store('bestStreak') || '0', 10) || 0;
    recordEl.textContent = (w + l || best)
      ? 'Against the computer: ' + w + ' match win' + (w === 1 ? '' : 's') + ' · ' + l + ' loss' + (l === 1 ? '' : 'es') +
        (best ? ' · best round streak ★' + best : '')
      : '';
  }
  function pauseGame() {
    if (!playing || panelOpen || (S && S.over)) return;
    if (mode === 'online') {
      showPanel('Paused', 'Online matches keep going — your rival can still move.', 'Resume', hidePanel, 'Leave match', openMenu);
    } else {
      paused = true;
      showPanel('Paused', names()[0] + ' ' + symbolOf(0) + ' ' + S.scores[0] + ' — ' + S.scores[1] + ' ' + symbolOf(1) + ' ' + names()[1] + ' · Round ' + S.round,
        'Resume', hidePanel, 'Main menu', openMenu);
    }
  }

  /* ---------- input ---------- */
  cells.forEach(function (cell, i) {
    cell.addEventListener('click', function () { cell.blur(); humanMove(i); });
  });
  nextBtn.addEventListener('click', function () { nextBtn.blur(); sClick(); nextRound(); });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      if (fsElement()) return;   // Esc leaves fullscreen, no pause
      if (panelOpen && paused) { hidePanel(); e.preventDefault(); return; }
      if (playing && !panelOpen) { pauseGame(); e.preventDefault(); }
      return;
    }
    if ((e.key === 'Enter' || e.key === ' ') && mode !== 'online' && S && S.phase === 'end' && !S.over && !panelOpen) {
      if (e.target && e.target.tagName === 'BUTTON') return;   // native button activation
      e.preventDefault(); nextRound(); return;
    }
    if (/^[1-9]$/.test(e.key) && myTurn()) { e.preventDefault(); humanMove(+e.key - 1); return; }
    var arrows = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 };
    if (e.key in arrows && playing && !panelOpen) {
      var cur = cells.indexOf(document.activeElement);
      if (cur >= 0) {
        var nxt = clamp(cur + arrows[e.key], 0, 8);
        if (e.key === 'ArrowLeft' && cur % 3 === 0) nxt = cur;
        if (e.key === 'ArrowRight' && cur % 3 === 2) nxt = cur;
        cells[nxt].focus();
        e.preventDefault();
      }
    }
  });

  function segGroup(selector, current, apply) {
    document.querySelectorAll(selector).forEach(function (b) {
      var val = +(b.dataset.level !== undefined ? b.dataset.level : b.dataset.mark);
      b.setAttribute('aria-pressed', String(val === current));
      b.classList.toggle('on', val === current);
      b.addEventListener('click', function () {
        apply(val); sClick();
        document.querySelectorAll(selector).forEach(function (x) {
          var xv = +(x.dataset.level !== undefined ? x.dataset.level : x.dataset.mark);
          x.classList.toggle('on', xv === val);
          x.setAttribute('aria-pressed', String(xv === val));
        });
        b.blur();
      });
    });
  }
  segGroup('.seg-btn.lvl', level, function (v) { level = v; store('level', String(v)); });
  segGroup('.seg-btn.mark', humanMark, function (v) { humanMark = v; store('mark', String(v)); });
  document.getElementById('btn-cpu').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('cpu'); });
  document.getElementById('btn-duo').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('duo'); });
  document.getElementById('btn-online').addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Tic Tac Toe', onReady: startOnline, onCancel: openMenu });
  });
  document.getElementById('btn-pause').addEventListener('click', function (e) { e.currentTarget.blur(); pauseGame(); });
  var soundBtn = document.getElementById('btn-sound');
  function syncSound() { soundBtn.setAttribute('aria-pressed', String(!muted)); soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on'); }
  soundBtn.addEventListener('click', function (e) { e.currentTarget.blur(); muted = !muted; store('muted', muted ? '1' : '0'); syncSound(); if (!muted) sClick(); });
  syncSound(); updateRecord();

  /* fullscreen: red button inside the game, also in the menu.
     iPhone Safari has no element fullscreen: button hidden.
     If the request is refused (iframe without allowfullscreen) it hides. */
  var btnFs = document.getElementById('btn-fullscreen');
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });

  /* mini ping bottom-left, online only; relay shown honestly */
  var pingAt = 0;
  function syncPing(now) {
    if (!playing || mode !== 'online' || !room) { pingEl.classList.add('hidden'); return; }
    pingEl.classList.remove('hidden');
    if (now - pingAt < 2000 || !room.netStats) return;
    pingAt = now;
    try {
      room.netStats().then(function (st) {
        if (!playing || mode !== 'online') return;
        if (st && st.rtt != null) {
          pingMs.textContent = st.rtt + ' ms';
          pingEl.className = st.rtt <= 100 ? '' : st.rtt <= 200 ? 'warn' : 'bad';
        } else {
          pingMs.textContent = 'relay';
          pingEl.className = 'warn';
        }
      }).catch(function () { /* keep last reading */ });
    } catch (err) { /* keep last reading */ }
  }

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenSince = performance.now();
      if (playing && mode !== 'online' && !panelOpen && !(S && S.over)) pauseGame();
    } else hiddenSince = 0;
  });
  window.addEventListener('pagehide', leaveOnline);

  /* ---------- main loop (timers + online heartbeat) ---------- */
  var last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    syncPing(now);
    var dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (playing && (!paused || mode === 'online')) {
      for (var i = timers.length - 1; i >= 0; i--) {
        timers[i].t -= dt;
        if (timers[i].t <= 0) { var fn = timers[i].fn; timers.splice(i, 1); fn(); }
      }
    }
    if (mode === 'online' && room && playing) {
      beatTimer -= dt;
      if (beatTimer <= 0) { beatTimer = 2; try { room.setMine({ t: Date.now() }); } catch (e) {} }
      var silent = (now - lastPeerSeen) / 1000;
      if (silent > 30 && S && !S.over) { leftAlone('Your rival lost the connection or closed the game.'); lastPeerSeen = now; }
      else if (silent > 9 && !panelOpen && S && !S.over && !waitingShown) {
        waitingShown = true;
        showPanel('Online', 'Waiting for your rival…', 'Keep waiting', hidePanel, 'Leave match', openMenu);
      }
      if (silent <= 9) waitingShown = false;
      if (hiddenSince && now - hiddenSince > 15000) openMenu();
    }
  }
  resetMatch(0);
  playing = false;
  requestAnimationFrame(frame);
})();
