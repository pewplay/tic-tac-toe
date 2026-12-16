// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// tic-tac-toe online relay, finto Firebase semantica RTDB vera, diretto off.
// Match completo (primo a 3 round) + rivincita doppio consenso (ospite accetta per primo,
// segni scambiati, ospite X primo) giocata fino in fondo con click veri sulle celle.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
let errCount = 0;
function logErr(s) { errCount++; if (logs.length < 25) logs.push(s); }

(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 900, height: 760 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => {
    delete window.RTCPeerConnection;
    try { localStorage.setItem('tic-tac-toe:muted', '1'); } catch (e) {}
  });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logErr(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logErr(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(2500);

  const dom = p => p.evaluate(() => {
    const cells = [...document.querySelectorAll('#board .cell')];
    return {
      score: document.getElementById('scoreboard').getAttribute('aria-label'),
      round: document.getElementById('hud-turn').textContent,
      draws: document.getElementById('hud-draws').textContent,
      result: document.getElementById('result').textContent,
      hint: document.getElementById('hint').textContent,
      panel: !document.getElementById('overlay').classList.contains('hidden'),
      panelTitle: document.getElementById('ov-title').textContent,
      panelText: document.getElementById('ov-text').textContent,
      primary: document.getElementById('ov-primary').textContent,
      board: cells.map(c => { const m = /, ([XO])$/.exec(c.getAttribute('aria-label') || ''); return m ? m[1] : '.'; }).join(''),
      enabled: cells.map(c => !c.disabled),
      win: cells.map((c, i) => c.classList.contains('win') ? i : -1).filter(i => i >= 0),
    };
  });
  const slim = d => JSON.stringify({ score: d.score, round: d.round, hint: d.hint, board: d.board, enabled: d.enabled.filter(Boolean).length, panel: d.panel, primary: d.primary });
  console.log('join HOST', slim(await dom(host)));
  console.log('join GUEST', slim(await dom(guest)));
  console.log('errors at join', errCount); logs.slice(0, 5).forEach(l => console.log(l));

  // X vince ogni round: X gioca 0,1,2; O gioca 3,4,8. Ordine secondo starter.
  async function playMatch(label, timeoutMs) {
    const t0 = Date.now();
    let moves = 0, roundsSeen = new Set(), stuck = 0, lastSig = '', disabledTurn = null;
    while (Date.now() - t0 < timeoutMs) {
      const h = await dom(host), g = await dom(guest);
      if (h.panel && g.panel && h.round === 'Match over' && g.round === 'Match over') {
        console.log(label, 'ms', Date.now() - t0, 'moves', moves, 'rounds', [...roundsSeen].join(','));
        console.log(label, 'HOST', slim(h), '|', h.panelText.replace(/\n/g, ' / '));
        console.log(label, 'GUEST', slim(g), '|', g.panelText.replace(/\n/g, ' / '));
        return { h, g, moves };
      }
      const hTurn = !h.panel && /^Your move/.test(h.hint);
      const gTurn = !g.panel && /^Your move/.test(g.hint);
      if (hTurn || gTurn) {
        const page = hTurn ? host : guest;
        const d = hTurn ? h : g;
        const mark = /^([XO]) to move/.exec(d.round)[1];
        const plan = mark === 'X' ? [0, 1, 2] : [3, 4, 8];
        const cell = plan.find(i => d.board[i] === '.');
        if (cell === undefined) { console.log(label, 'NO CELL', slim(d)); return null; }
        if (!d.enabled[cell]) {
          if (!disabledTurn) {
            disabledTurn = { who: hTurn ? 'host' : 'guest', mark, cell, hint: d.hint, round: d.round, score: d.score, enabled: d.enabled };
            console.log(label, 'DISABLED-TURN', JSON.stringify(disabledTurn));
          }
          if (++stuck > 40) { console.log(label, 'STUCK disabled cells moves', moves, slim(h), slim(g)); return { stuck: true, disabledTurn, h, g, moves }; }
          await sleep(250);
          continue;
        }
        roundsSeen.add(d.round.replace(/.*round /, ''));
        await page.click('#board .cell[data-i="' + cell + '"]');
        moves++;
        await sleep(350);
        continue;
      }
      const sig = JSON.stringify([h.score, h.round, h.board, h.panel, g.score, g.round, g.board, g.panel]);
      if (sig === lastSig) { if (++stuck > 200) { console.log(label, 'STUCK moves', moves, slim(h), slim(g)); return null; } }
      else { stuck = 0; lastSig = sig; }
      await sleep(200);
    }
    console.log(label, 'TIMEOUT moves', moves, slim(await dom(host)), slim(await dom(guest)));
    return null;
  }

  const m1 = await playMatch('match1', 180000);
  let m2 = null, rematchStarted = false, guestEnabledAtRematch = null;
  if (m1 && !m1.stuck) {
    await guest.click('#ov-primary'); // guest accetta per primo
    await sleep(800);
    const gWait = await dom(guest);
    console.log('rematch guest waiting panel:', gWait.panel, '|', gWait.panelText.replace(/\n/g, ' / '), '| primary', gWait.primary);
    await host.click('#ov-primary');
    for (let i = 0; i < 80 && !rematchStarted; i++) {
      const h = await dom(host), g = await dom(guest);
      rematchStarted = !h.panel && !g.panel
        && /0 — 0/.test(h.score) && /0 — 0/.test(g.score)
        && h.round === 'X to move · round 1' && g.round === h.round
        && /^Your move/.test(g.hint) && /^Waiting/.test(h.hint)
        && h.board === '.........' && g.board === h.board;
      if (rematchStarted) guestEnabledAtRematch = g.enabled.filter(Boolean).length;
      if (!rematchStarted) await sleep(300);
    }
    console.log('rematch started (guest X first, 0-0):', rematchStarted, 'guest enabled cells', guestEnabledAtRematch,
      slim(await dom(host)), slim(await dom(guest)), 'errors', errCount);
    if (rematchStarted) m2 = await playMatch('match2', 180000);
  }

  const ok = !!(m1 && m2 && !m1.stuck && !m2.stuck && rematchStarted
    && guestEnabledAtRematch === 9
    && m1.h.board === m1.g.board && m2.h.board === m2.g.board
    && /3 — 0/.test(m1.h.score) && /0 — 3/.test(m2.h.score));
  console.log('complete:', ok,
    'm1 score', m1 && m1.h.score, 'moves', m1 && m1.moves,
    'm2 score', m2 && m2.h.score, 'moves', m2 && m2.moves,
    'm2 stuck', !!(m2 && m2.stuck));
  console.log('ERRORS', errCount);
  logs.slice(0, 20).forEach(l => console.log(l));
  await browser.close();
  server.close();
  process.exit(ok && errCount === 0 ? 0 : 1);
})().catch(e => { console.error('FATAL', e); logs.slice(0, 20).forEach(l => console.log(l)); process.exit(2); });
