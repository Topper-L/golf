import { test, expect } from '@playwright/test';
import fs from 'fs';
import zlib from 'zlib';

const shotDir = '/workspace/2026-10-29-build';
const artDir = '/opt/cursor/artifacts';
fs.mkdirSync(shotDir, { recursive: true });
fs.mkdirSync(artDir, { recursive: true });

async function shot(page, name, opts) {
  const file = name + '.png';
  const fullPage = !!(opts && opts.fullPage);
  await page.screenshot({ path: shotDir + '/' + file, fullPage });
  await page.screenshot({ path: artDir + '/' + file, fullPage });
}

async function stitchShots(name, buffers) {
  const pngs = buffers.map(decodePng);
  const gap = 16;
  const width = Math.max(...pngs.map(p => p.width));
  const height = pngs.reduce((n, p) => n + p.height, 0) + gap * (pngs.length - 1);
  const canvas = Buffer.alloc(width * height * 4, 0);
  canvas.fill(231); // #e7efe6 page background, filled per channel below
  for (let i = 0; i < canvas.length; i += 4) {
    canvas[i] = 231; canvas[i + 1] = 239; canvas[i + 2] = 230; canvas[i + 3] = 255;
  }
  let y = 0;
  pngs.forEach(p => {
    const x0 = Math.floor((width - p.width) / 2);
    for (let row = 0; row < p.height; row++) {
      const src = p.rgba.subarray(row * p.width * 4, (row + 1) * p.width * 4);
      src.copy(canvas, ((y + row) * width + x0) * 4);
    }
    y += p.height + gap;
  });
  const file = encodePng(width, height, canvas);
  fs.writeFileSync(shotDir + '/' + name + '.png', file);
  fs.writeFileSync(artDir + '/' + name + '.png', file);
}

function decodePng(buf) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (!buf.subarray(0, 8).equals(sig)) throw new Error('not a png');
  let width = 0, height = 0, bitDepth = 8, colorType = 6;
  const idat = [];
  let o = 8;
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const type = buf.toString('ascii', o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    o += 12 + len;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) throw new Error('unsupported png');
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const rgba = Buffer.alloc(width * height * 4);
  let src = 0;
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[src++];
    const row = Buffer.from(raw.subarray(src, src + stride));
    src += stride;
    for (let i = 0; i < stride; i++) {
      const left = i >= bpp ? row[i - bpp] : 0;
      const up = prev[i];
      const ul = i >= bpp ? prev[i - bpp] : 0;
      if (filter === 1) row[i] = (row[i] + left) & 255;
      else if (filter === 2) row[i] = (row[i] + up) & 255;
      else if (filter === 3) row[i] = (row[i] + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) row[i] = (row[i] + paeth(left, up, ul)) & 255;
    }
    for (let x = 0; x < width; x++) {
      const s = x * bpp;
      const d = (y * width + x) * 4;
      rgba[d] = row[s];
      rgba[d + 1] = row[s + 1];
      rgba[d + 2] = row[s + 2];
      rgba[d + 3] = bpp === 4 ? row[s + 3] : 255;
    }
    prev = row;
  }
  return { width, height, rgba };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const chunks = [chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))];
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ...chunks]);
}

function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type), data])) >>> 0, 0);
  crc.copy(out, 8 + data.length);
  return out;
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c;
}

function parOf() {
  return [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
}

async function blankRound(page) {
  await page.evaluate(() => {
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    amounts = {};
    holePlayers = [];
    holeScores = [];
    holeMarks = [];
    roundStop = null;
    quitChoice = '';
    holeNo = 0;
    startAt = 0;
    playedThru = -1;
    ninesPlayed = null;
    playoffs = {};
    applyJunkTypes(null);
    quickScores = false;
    roundId = '';
    try { localStorage.removeItem('golf-card'); localStorage.removeItem('round-setup'); localStorage.removeItem('golf-rounds'); } catch (e) {}
    draw();
  });
}

async function twoPlayer(page, opts) {
  const o = opts || {};
  await page.evaluate((o) => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    const tl = { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: o.tlHcp || '0', box: false };
    const ns = { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: o.nsHcp || '0', box: false };
    players = [tl, ns];
    holePlayers = [
      { id: 'TL', name: tl.name, tee: 'Blue', hcp: tl.hcp, box: false },
      { id: 'NS', name: ns.name, tee: 'Blue', hcp: ns.hcp, box: false }
    ];
    const fill = (fn) => pars.map((p, h) => fn(p, h));
    holeScores = [
      fill((p, h) => (o.tl && o.tl[h] != null ? o.tl[h] : p)),
      fill((p, h) => (o.ns && o.ns[h] != null ? o.ns[h] : p))
    ];
    (o.tlBlank || []).forEach(h => { holeScores[0][h] = null; });
    (o.nsBlank || []).forEach(h => { holeScores[1][h] = null; });
    if (o.nsAllBlankNine === 0 || o.nsAllBlankNine === 1) {
      const holes = o.nsAllBlankNine === 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [9, 10, 11, 12, 13, 14, 15, 16, 17];
      holes.forEach(h => { holeScores[1][h] = null; });
    }
    if (o.tlAllBlankNine === 0 || o.tlAllBlankNine === 1) {
      const holes = o.tlAllBlankNine === 0 ? [0, 1, 2, 3, 4, 5, 6, 7, 8] : [9, 10, 11, 12, 13, 14, 15, 16, 17];
      holes.forEach(h => { holeScores[0][h] = null; });
    }
    holeMarks = holePlayers.map(() => freshMarks());
    if (o.mark) {
      o.mark.forEach(m => {
        const i = holePlayers.findIndex(p => p.id === m.id);
        if (i < 0) return;
        holeMarks[i][m.h] = Object.assign(blankMark(), m.fields || {});
      });
    }
    const bet = {
      on: true, first: o.first == null ? 10 : o.first, second: o.second == null ? 10 : o.second,
      overall: o.overall == null ? 10 : o.overall, press: o.press == null ? 0 : o.press,
      pressFront: o.press == null ? 0 : o.press, pressBack: o.press == null ? 0 : o.press,
      pressDown: o.pressDown == null ? 2 : o.pressDown, autoPress: o.autoPress !== false,
      maxPresses: null, player: { TL: o.junk == null ? 5 : o.junk, NS: o.junk == null ? 5 : o.junk },
      offers: [], mp18: false, mp: 0
    };
    amounts = { 'TL vs NS': bet };
    applyJunkTypes(o.junkTypes || null);
    quickScores = false;
    roundStop = null;
    quitChoice = '';
    holeNo = o.hole == null ? 0 : o.hole;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    playoffs = {};
    roundId = 't-' + Math.random().toString(36).slice(2);
    syncPlayedNines();
    draw();
    showScreen(o.screen || 'score');
    drawHole();
  }, o);
}

test.beforeEach(async ({ page }) => {
  page.on('dialog', dialog => dialog.accept());
  const errors = [];
  page.on('pageerror', err => errors.push(String(err)));
  page._pageErrors = errors;
  await page.goto('/');
  await page.waitForSelector('#newRound');
});

test.afterEach(async ({ page }) => {
  expect(page._pageErrors, page._pageErrors.join('\n')).toEqual([]);
});

test('setup junk defaults, plus handicap, and score dots stay aligned', async ({ page }) => {
  await page.locator('#newRound').click();
  await page.locator('#newRoundYes').click();
  await page.getByRole('button', { name: 'Add player' }).click();
  await expect(page.locator('#junkSetup')).toBeVisible();
  await expect(page.locator('button[data-junk-toggle="birdie"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('button[data-junk-toggle="eagle"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('input[data-junk-amt="birdie"]')).toHaveValue('3');
  await expect(page.locator('input[data-junk-amt="eagle"]')).toHaveValue('6');
  await expect(page.locator('button[data-junk-step="1"][data-junk-amt="eagle"]')).toBeVisible();
  await expect(page.locator('button[data-junk-toggle="sandy"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('button[data-junk-toggle="greenie"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('button[data-junk-toggle="chip"]')).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('button[data-junk-toggle="poley"]')).toContainText('Off');
  await expect(page.locator('#junkSetup')).toContainText('Putt > flagstick');
  await expect(page.locator('#junkSetup')).not.toContainText('Polie');
  await expect(page.locator('#junkSetup')).not.toContainText('Barkie');
  await expect(page.locator('#quickScores')).not.toBeChecked();
  await expect(page.locator('button[data-plus]')).toHaveCount(0);
  const hcp = page.locator('.hcpval').first();
  await expect(hcp).toHaveText('—');
  await page.locator('button[data-hcp-step="-1"]').first().click();
  await expect(hcp).toHaveText('+1');
  await page.locator('button[data-hcp-step="-1"]').first().click();
  await expect(hcp).toHaveText('+2');
  await page.locator('button[data-hcp-step="1"]').first().click();
  await expect(hcp).toHaveText('+1');
  const scroll = await page.locator('#players').evaluate(el => {
    const scroller = el.parentElement;
    return { scrollWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth };
  });
  await page.evaluate(m => { window.__setupScroll = m; }, scroll);
  await page.locator('#junkSetup').scrollIntoViewIfNeeded();
  await shot(page, 'setup-junk-plus');
  await page.locator('button[data-junk-step="1"][data-junk-amt="birdie"]').click();
  await expect(page.locator('input[data-junk-amt="birdie"]')).toHaveValue('4');
  await expect(page.locator('input[data-junk-amt="eagle"]')).toHaveValue('8');
  expect(await page.evaluate(() => junkTypes.eagle.amt)).toBeNull();
  await page.locator('button[data-junk-step="1"][data-junk-amt="eagle"]').click();
  await expect(page.locator('input[data-junk-amt="eagle"]')).toHaveValue('9');
  expect(await page.evaluate(() => junkTypes.eagle.amt)).toBe(9);
  await twoPlayer(page, { tlHcp: '+2', nsHcp: '14', hole: 7, tl: { 7: 5 }, ns: { 7: 5 }, screen: 'score' });
  await expect(page.locator('#holeTitle')).toContainText('SI 11');
  await expect(page.locator('.sname .meta').first()).toHaveText('HCP +2 · Blue');
  await expect(page.locator('.sname .meta').nth(1)).toHaveText('HCP 14 · Blue');
  const dots = await page.locator('.teedot').evaluateAll(els => els.map(el => ({ text: el.textContent, width: el.getBoundingClientRect().width })));
  expect(dots[0].text).toBe('');
  expect(dots[1].text).toContain('•');
  expect(dots[0].width).toBe(dots[1].width);
  const align = await page.locator('.srow').evaluateAll(rows => rows.slice(0, 2).map(row => {
    const score = row.querySelector('.score').getBoundingClientRect();
    const dot = row.querySelector('.teedot').getBoundingClientRect();
    return Math.abs((score.top + score.bottom) / 2 - (dot.top + dot.bottom) / 2);
  }));
  expect(align[0]).toBeLessThan(2);
  expect(align[1]).toBeLessThan(2);
  console.log('setup player scroller', scroll);
  await expect(page.locator('.grid.on')).toHaveCount(0);
  await expect(page.locator('.srels')).toHaveCount(0);
  await page.locator('.sname').first().evaluate(el => {
    const y = el.getBoundingClientRect().top + window.scrollY - 64;
    window.scrollTo(0, Math.max(0, y));
  });
  for (const dir of [shotDir, artDir]) {
    await page.screenshot({ path: dir + '/score-dots.png', clip: { x: 0, y: 56, width: 390, height: 280 } });
  }
});

test('junk sheet multi-select, 5-some box, and settle sums to zero', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    const raw = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '5', box: true },
      { name: 'Ned Green', initials: 'NG', tee: 'Blue', hcp: '8', box: true },
      { name: 'Larry Brown', initials: 'LB', tee: 'Blue', hcp: '10', box: false },
      { name: 'Amy Chen', initials: 'AC', tee: 'Blue', hcp: '12', box: false },
      { name: 'Dana Kim', initials: 'DK', tee: 'Blue', hcp: '14', box: false }
    ];
    players = raw;
    holePlayers = raw.map(p => ({ id: p.initials, name: p.name, tee: p.tee, hcp: p.hcp, box: p.box }));
    holeScores = holePlayers.map(() => pars.slice());
    holeScores[0][0] = 3;
    holeMarks = holePlayers.map(() => freshMarks());
    draw();
    const names = matchNames();
    amounts = {};
    names.team.forEach(name => {
      const player = {};
      holePlayers.forEach(p => { player[p.id] = 3; });
      amounts[name] = { on: true, first: 10, second: 10, overall: 20, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: true, player: player, offers: [], mp18: false, mp: 0 };
    });
    names.side.forEach(name => {
      amounts[name] = { on: false, first: 0, second: 0, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: {}, offers: [] };
    });
    junkTypes.chip.on = true;
    roundStop = null;
    holeNo = 2;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    roundId = 'five';
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  await expect(page.locator('.banner')).toHaveCount(3);
  await expect(page.locator('.b-primary').first()).toContainText(/thru/i);
  const primarySize = await page.locator('.b-primary').first().evaluate(el => getComputedStyle(el).fontSize);
  await page.locator('#fontUp').click();
  const bigger = await page.locator('.b-primary').first().evaluate(el => getComputedStyle(el).fontSize);
  expect(parseFloat(bigger)).toBeGreaterThan(parseFloat(primarySize));
  await page.locator('#fontDown').click();
  await page.locator('.junkbtn').first().click();
  await expect(page.locator('#junkSheet')).toBeVisible();
  await expect(page.locator('#junkSheetTitle')).toContainText('TL');
  await expect(page.locator('#junkSheet')).toContainText('Birdie/Eagle auto from gross score');
  const chip = page.locator('button[data-count-type="chip"][data-count-step="1"]');
  const sandyUp = page.locator('button[data-count-type="sandy"][data-count-step="1"]');
  await expect(chip).toBeEnabled();
  await sandyUp.click();
  await chip.click();
  await expect(page.locator('button[data-sheet-type="greenie"]')).toBeVisible();
  await shot(page, 'junk-sheet');
  await page.locator('#junkSheetDone').click();
  await expect(page.locator('#junkSheet')).toBeHidden();
  await expect(page.locator('.jbadge').first()).toHaveText('2');
  await expect(page.locator('#scores .schips')).toHaveCount(0);
  const holeBefore = await page.locator('#holeTitle').innerText();
  await page.locator('.sline .step').first().click();
  await expect(page.locator('#holeTitle')).toHaveText(holeBefore);
  await page.locator('#tabbar button[data-screen="junk"]').click();
  await expect(page.locator('#junkSummary')).toContainText('$0');
  await expect(page.locator('#junkSummary')).not.toContainText('No junk yet');
  await page.locator('#tabbar button[data-screen="settle"]').click();
  await expect(page.locator('button[data-settle-view="both"]')).toHaveClass(/on/);
  await expect(page.locator('.settle-pot')).toContainText('puts in');
  await expect(page.locator('.settle-pot')).toContainText('takes');
  await expect(page.locator('.settle-why')).toBeVisible();
  await expect(page.locator('.whyline').first()).toContainText('pay');
  const balance = await page.locator('.potbal').getAttribute('data-pot-in');
  const out = await page.locator('.potbal').getAttribute('data-pot-out');
  expect(balance).toBe(out);
  const nets = await page.locator('[data-net]').evaluateAll(els => els.map(el => Number(el.getAttribute('data-net'))));
  const sum = Math.round(nets.reduce((n, v) => n + v, 0) * 100) / 100;
  expect(Math.abs(sum)).toBeLessThan(0.02);
  const lines = await page.locator('.whyline').allInnerTexts();
  lines.forEach(line => {
    const parts = line.split(' pay ');
    expect(parts.length).toBe(2);
    const left = parts[0].replace(/^\d+\s·\s/, '').split('+');
    const right = parts[1].split(' ')[0].split('+');
    left.forEach(id => expect(right).not.toContain(id));
    const box = ['TL', 'NG'];
    const leftBox = left.filter(id => box.indexOf(id) >= 0).length;
    const rightBox = right.filter(id => box.indexOf(id) >= 0).length;
    expect(leftBox === 0 || rightBox === 0).toBeTruthy();
  });
  await expect(page.locator('.settleup')).toHaveCount(0);
  await shot(page, 'settle-both');
  await page.locator('button[data-player-fold="TL"]').click();
  await expect(page.locator('#fold-TL')).toBeVisible();
  await expect(page.locator('#fold-TL')).toContainText('Junk');
});

test('press rows use P1 and P2', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.slice(), pars.slice()];
    for (let h = 0; h < 4; h++) holeScores[0][h] = pars[h] + 1;
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = {
      'TL vs NS': { on: true, first: 10, second: 10, overall: 10, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: true, player: { TL: 0, NS: 0 }, offers: [], mp18: false, mp: 0 }
    };
    applyJunkTypes(null);
    roundStop = null;
    holeNo = 3;
    startAt = 0;
    playedThru = 3;
    ninesPlayed = null;
    roundId = 'press';
    syncPlayedNines();
    showScreen('standing');
    drawHole();
  });
  const headers = await page.locator('#cardStanding .pressgrid th').allInnerTexts();
  expect(headers).toContain('Match');
  expect(headers).toContain('1st');
  expect(headers).toContain('2nd');
  expect(headers).toContain('P1');
  expect(headers).toContain('P2');
  expect(headers.some(t => /^P\d{2}$/.test(t.trim()) || /^P[3-9]$/.test(t.trim()))).toBeFalsy();
  const pressStarts = await page.locator('#cardStanding .pstart').allInnerTexts();
  expect(pressStarts[0]).not.toMatch(/^P\d+$/);
  expect(pressStarts[1]).not.toMatch(/^P\d+$/);
  const pressMarks = await page.locator('#cardStanding .pstart').evaluateAll(els => els.map(el => ({
    as: /AS/.test(el.textContent || ''),
    tri: /[▲▼]/.test(el.textContent || '')
  })));
  expect(pressMarks[0].tri || pressMarks[0].as).toBeTruthy();
  expect(pressMarks[1].tri || pressMarks[1].as).toBeTruthy();
  await shot(page, 'press-rows');
  await page.getByRole('button', { name: 'Score', exact: true }).click();
  await expect(page.locator('.banner').first()).toBeVisible();
  await expect(page.locator('.b-primary').first()).toContainText('1st 9');
  await expect(page.locator('#presses')).toHaveCount(1);
  await page.locator('.banner').first().click();
  await expect(page.locator('#statusSheet')).toBeVisible();
  await expect(page.locator('#statusBody')).toContainText('P1 (A) hole');
  await shot(page, 'banner-press');
});

test('banner colors for up, down, and all square', async ({ page }) => {
  await twoPlayer(page, { tl: { 0: 3 }, ns: { 0: 5 }, junk: 0, first: 10, second: 0, overall: 0 });
  await expect(page.locator('.b-primary').first()).toContainText('▲1');
  await expect(page.locator('.b-primary').first()).toContainText(/thru/i);
  await expect(page.locator('#barTeams')).toHaveText('TL v NS');
  await shot(page, 'banner-up');
  await shot(page, 'match-arrows');
  await twoPlayer(page, { tl: { 0: 6 }, ns: { 0: 4 }, junk: 0, first: 10, second: 0, overall: 0 });
  await expect(page.locator('.b-primary').first()).toContainText('▼1');
  await expect(page.locator('.b-primary .dn').first()).toContainText('▼1');
  await shot(page, 'banner-dn');
  await twoPlayer(page, { junk: 0, first: 10, second: 0, overall: 0 });
  await expect(page.locator('.b-primary').first()).toContainText('AS');
  await shot(page, 'banner-as');
});

test('did not play a whole nine voids that nine and overall', async ({ page }) => {
  await twoPlayer(page, {
    junk: 0,
    first: 10,
    second: 10,
    overall: 10,
    tlAllBlankNine: 0,
    tl: {},
    ns: {}
  });
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    for (let h = 0; h < 9; h++) holeScores[0][h] = null;
    for (let h = 0; h < 18; h++) holeScores[1][h] = pars[h];
    for (let h = 9; h < 18; h++) holeScores[0][h] = pars[h] + 1;
    drawHole();
  });
  const state = await page.evaluate(() => {
    const ids = ['TL', 'NS'];
    return {
      front: segmentVoid(ids, 0),
      back: segmentVoid(ids, 1),
      roll: lastSettle.roll,
      warn: missedEntryWarnings()
    };
  });
  expect(state.front).toBeTruthy();
  expect(state.back).toBeFalsy();
  expect(state.warn).toEqual([]);
  expect(state.roll.TL).toBe(-10);
  expect(state.roll.NS).toBe(10);
  expect(Math.abs(state.roll.TL + state.roll.NS)).toBeLessThan(0.001);
  await page.getByRole('button', { name: 'Settle', exact: true }).click();
  await expect(page.locator('.settle-why')).toContainText('pay');
  await expect(page.locator('#settle .miss-warn')).toHaveCount(0);
  await shot(page, 'na-void-nine');
});

test('a missed hole warns and does not void', async ({ page }) => {
  await twoPlayer(page, { junk: 0, first: 10, second: 10, overall: 10, tl: { 0: 3 } });
  await page.evaluate(() => {
    holeScores[1][5] = null;
    holeNo = 5;
    drawHole();
  });
  const state = await page.evaluate(() => ({
    front: segmentVoid(['TL', 'NS'], 0),
    warn: missedEntryWarnings(),
    roll: lastSettle.roll
  }));
  expect(state.front).toBeFalsy();
  expect(state.warn.join(' ')).toContain('NS missing hole 6');
  expect(state.roll.TL).toBe(20);
  expect(state.roll.NS).toBe(-20);
  await page.getByRole('button', { name: 'Card', exact: true }).click();
  await expect(page.locator('#cardWarn')).toContainText('NS missing hole 6');
  await shot(page, 'missed-hole-card');
  await page.getByRole('button', { name: 'Settle', exact: true }).click();
  await expect(page.locator('#settle .miss-warn')).toContainText('NS missing hole 6');
  await shot(page, 'missed-hole-settle');
});

test('undo and clear hole return a score to blank', async ({ page }) => {
  await twoPlayer(page, { junk: 0, tlBlank: [0], nsBlank: [0], hole: 0, first: 0, second: 0, overall: 0 });
  await page.locator('.sline .score').first().click();
  await expect(page.locator('.sline .score').first()).toHaveText('4');
  await expect(page.locator('#holeTitle')).toContainText('Hole 1');
  await page.evaluate(() => undoScore());
  await expect(page.locator('.sline .score').first()).toHaveText('');
  await page.locator('.sline .score').first().click();
  await page.evaluate(() => document.getElementById('clearHole').click());
  await expect(page.locator('.sline .score').first()).toHaveText('');
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    for (let h = 0; h < 18; h++) {
      holeScores[0][h] = pars[h];
      holeScores[1][h] = pars[h];
    }
    for (let h = 9; h < 18; h++) holeScores[1][h] = null;
    amounts['TL vs NS'].first = 10;
    amounts['TL vs NS'].second = 10;
    amounts['TL vs NS'].overall = 10;
    for (let h = 0; h < 9; h++) holeScores[0][h] = pars[h] - (h === 0 ? 1 : 0);
    drawHole();
  });
  let roll = await page.evaluate(() => lastSettle.roll.TL);
  expect(roll).toBe(10);
  await page.evaluate(() => {
    for (let h = 9; h < 18; h++) holeScores[0][h] = null;
    drawHole();
  });
  const after = await page.evaluate(() => ({ tl: lastSettle.roll.TL, ns: lastSettle.roll.NS, front: segmentVoid(['TL', 'NS'], 0), back: segmentVoid(['TL', 'NS'], 1) }));
  expect(after.front).toBeFalsy();
  expect(after.back).toBeFalsy();
  expect(after.tl).toBe(10);
  expect(after.ns).toBe(-10);
});

test('quit round save and discard', async ({ page }) => {
  await twoPlayer(page, { junk: 0, tl: { 0: 3 }, first: 10, second: 10, overall: 10 });
  await page.evaluate(() => showScreen('gate'));
  await page.locator('#quitRound').click();
  await expect(page.locator('#quitPanel')).toContainText('Save & quit');
  await expect(page.locator('#quitPanel')).toContainText('Discard');
  await shot(page, 'quit-choices');
  await page.locator('button[data-quit="asis"]').click();
  await page.locator('button[data-quit="apply"]').click();
  await page.evaluate(() => showScreen('score'));
  await expect(page.locator('#scoreStop')).toContainText('as they stand');
  await page.getByRole('button', { name: 'Settle', exact: true }).click();
  let nets = await page.locator('[data-net]').evaluateAll(els => els.map(el => Number(el.getAttribute('data-net'))));
  expect(nets.some(n => n !== 0)).toBeTruthy();
  expect(Math.abs(nets.reduce((a, b) => a + b, 0))).toBeLessThan(0.02);
  await page.getByRole('button', { name: 'Score', exact: true }).click();
  await page.evaluate(() => showScreen('gate'));
  await page.locator('#resumeRound').click();
  await expect(page.locator('#quitRound')).toBeVisible();
  await page.evaluate(() => showScreen('gate'));
  await page.locator('#quitRound').click();
  await page.locator('button[data-quit="cancel"]').click();
  await page.locator('button[data-quit="apply"]').click();
  await page.evaluate(() => showScreen('settle'));
  nets = await page.locator('[data-net]').evaluateAll(els => els.map(el => Number(el.getAttribute('data-net'))));
  expect(nets.length === 0 || nets.every(n => n === 0)).toBeTruthy();
  await expect(page.locator('#settle')).toContainText('cancelled');
});

test('payout regression stays zero-sum and matches the old unit math', async ({ page }) => {
  await twoPlayer(page, {
    junk: 5,
    first: 10,
    second: 10,
    overall: 10,
    tl: { 0: 3 },
    ns: { 0: 4 }
  });
  let roll = await page.evaluate(() => lastSettle.roll);
  expect(roll.TL).toBe(25);
  expect(roll.NS).toBe(-25);
  await page.evaluate(() => {
    holeScores[0][0] = 2;
    drawHole();
  });
  roll = await page.evaluate(() => lastSettle.roll);
  expect(await page.evaluate(() => junkTypes.eagle.amt)).toBeNull();
  expect(roll.TL).toBe(30);
  expect(roll.NS).toBe(-30);
  await page.evaluate(() => {
    holeScores[0][0] = 4;
    holeMarks[0][1] = { KP: 0, Birdie: 0, Junk: 2 };
    drawHole();
  });
  const migrated = await page.evaluate(() => ({ other: holeMarks[0][1].other, on: junkTypes.other.on, roll: lastSettle.roll }));
  expect(migrated.other).toBe(2);
  expect(migrated.on).toBeTruthy();
  expect(migrated.roll.TL).toBe(10);
  expect(migrated.roll.NS).toBe(-10);
  const odd = await page.evaluate(() => paySentence(['LB', 'AC'], ['TL', 'NG'], -0.5));
  expect(odd).toContain('total');
  expect(odd).not.toContain('each');
  const even = await page.evaluate(() => paySentence(['LB', 'AC'], ['TL', 'NG'], -10));
  expect(even).toContain('each');
  const one = await page.evaluate(() => paySentence(['TL'], ['NS'], -20));
  expect(one).toBe('NS pay TL $20');
});

test('legacy saved round maps generic junk to Other', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    const marks = [0, 1].map(() => Array.from({ length: 18 }, () => ({ KP: 0, Birdie: 0, Junk: 0 })));
    marks[0][0].Junk = 2;
    const round = {
      id: 'legacy-1',
      auto: false,
      course: 'Wood Ranch',
      when: '2024-06-01T12:00:00',
      name: 'Legacy junk',
      players: [
        { id: 'TL', name: 'Topper Larsen', tee: 'Blue', hcp: '0', box: false },
        { id: 'NS', name: 'Ned S', tee: 'Blue', hcp: '0', box: false }
      ],
      scores: [pars.slice(), pars.slice()],
      marks: marks,
      amounts: {
        'TL vs NS': { on: true, first: 0, second: 0, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: true, player: { TL: 5, NS: 5 }, offers: [] }
      },
      hole: 0,
      startAt: 0,
      playedThru: 17
    };
    localStorage.setItem('golf-rounds', JSON.stringify([round]));
    localStorage.removeItem('golf-card');
    localStorage.removeItem('round-setup');
  });
  await page.reload();
  await page.waitForSelector('button.round-open');
  await page.locator('button.round-open').click();
  await expect(page.locator('#holeTitle')).toBeVisible();
  const loaded = await page.evaluate(() => ({
    other: holeMarks[0][0].other,
    junk: holeMarks[0][0].Junk,
    on: junkTypes.other.on,
    roll: lastSettle.roll
  }));
  expect(loaded.other).toBe(2);
  expect(loaded.junk == null).toBeTruthy();
  expect(loaded.on).toBeTruthy();
  expect(loaded.roll.TL).toBe(10);
  expect(loaded.roll.NS).toBe(-10);
  await page.locator('#tabbar button[data-screen="junk"]').click();
  await page.locator('#junkSummary button[data-junk-player="TL"]').click();
  await expect(page.locator('#junkSummary')).toContainText('Other');
  await shot(page, 'legacy-junk');
});

test('stacked setup players fit five across without sideways scroll', async ({ page }) => {
  await page.evaluate(() => {
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '5', box: true, junk: 3 },
      { name: 'Ned Green', initials: 'NG', tee: 'White', hcp: '+2', box: false, junk: 3 },
      { name: 'Amy Chen', initials: 'AC', tee: 'Gold', hcp: '12', box: false, junk: 5 },
      { name: 'Larry Brown', initials: 'LB', tee: 'Blue', hcp: '10', box: false, junk: 3 },
      { name: 'Dana Kim', initials: 'DK', tee: 'Red', hcp: '14', box: false, junk: 3 }
    ];
    amounts = {};
    draw();
    showScreen('setup');
  });
  await expect(page.locator('.pcard')).toHaveCount(5);
  await expect(page.locator('.hcpval').nth(1)).toHaveText('+2');
  const fits = () => page.evaluate(() => {
    const el = document.getElementById('players');
    const pageWider = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    const cardWider = [...el.querySelectorAll('.pcard')].some(row => row.scrollWidth > row.clientWidth + 1);
    return { pageWider: pageWider, cardWider: cardWider, listWider: el.scrollWidth > el.clientWidth + 1 };
  });
  const columns = () => page.locator('.pcard').first().evaluate(card => {
    const box = sel => {
      const n = card.querySelector(sel);
      const r = n.getBoundingClientRect();
      const style = getComputedStyle(n);
      return { left: r.left, right: r.right, top: r.top, width: r.width, height: r.height, border: style.borderTopWidth, background: style.backgroundColor };
    };
    const name = box('.name');
    const init = box('.initials');
    const hcp = box('.hcpstep');
    const tee = box('.tee');
    const x = box('.remove');
    const flag = box('.box');
    const junk = box('.pjunk');
    const num = box('.hcpval');
    const junkNum = box('.pjunk input');
    const betNum = document.querySelector('#bets .amt input');
    const betBorder = betNum ? getComputedStyle(betNum).borderTopWidth : '0px';
    return { name, init, hcp, tee, x, flag, junk, num, junkNum, betBorder };
  });
  let fit = await fits();
  expect(fit).toEqual({ pageWider: false, cardWider: false, listWider: false });
  let col = await columns();
  expect(Math.abs(col.flag.left - col.init.left)).toBeLessThan(2);
  expect(Math.abs(col.flag.width - col.init.width)).toBeLessThan(2);
  expect(Math.abs(col.junk.left - col.hcp.left)).toBeLessThan(2);
  expect(Math.abs(col.junk.width - col.hcp.width)).toBeLessThan(2);
  expect(Math.abs(col.x.right - col.name.right)).toBeLessThan(2);
  expect(col.tee.right).toBeLessThanOrEqual(col.x.left + 1);
  expect(col.num.border).toBe('0px');
  expect(col.junkNum.border).toBe('0px');
  expect(col.betBorder).toBe('0px');
  [col.name, col.init, col.tee, col.x, col.flag].forEach(item => {
    expect(item.height).toBeGreaterThanOrEqual(44);
  });
  expect(Math.abs(col.name.top - col.init.top)).toBeLessThan(2);
  expect(Math.abs(col.tee.top - col.flag.top)).toBeLessThan(2);
  expect(Math.abs(col.tee.top - col.x.top)).toBeLessThan(2);
  const hcpMid = await page.locator('.pcard').nth(1).evaluate(card => {
    const num = card.querySelector('.hcpval').getBoundingClientRect();
    const btn = card.querySelector('.hcpstep button').getBoundingClientRect();
    return {
      delta: Math.abs((num.top + num.bottom) / 2 - (btn.top + btn.bottom) / 2),
      inset: num.top - btn.top
    };
  });
  expect(hcpMid.delta).toBeLessThan(2);
  expect(hcpMid.inset).toBeGreaterThan(4);
  await page.evaluate(() => { document.documentElement.setAttribute('data-font', '3'); });
  fit = await fits();
  expect(fit).toEqual({ pageWider: false, cardWider: false, listWider: false });
  col = await columns();
  expect(Math.abs(col.flag.left - col.init.left)).toBeLessThan(2);
  expect(Math.abs(col.junk.left - col.hcp.left)).toBeLessThan(2);
  expect(Math.abs(col.x.right - col.name.right)).toBeLessThan(2);
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-font', '1');
    const tabs = document.getElementById('tabbar');
    if (tabs) tabs.style.visibility = 'hidden';
  });
  await page.locator('#players').screenshot({ path: shotDir + '/setup-stacked-v2.png' });
  await page.locator('#players').screenshot({ path: artDir + '/setup-stacked-v2.png' });
  await page.locator('#players').screenshot({ path: shotDir + '/setup-hcp.png' });
  await page.locator('#players').screenshot({ path: artDir + '/setup-hcp.png' });
  await page.locator('.pcard').nth(4).locator('button[data-pjunk-step="1"]').click();
  const after = await page.evaluate(() => {
    const name = Object.keys(amounts).find(n => amounts[n] && amounts[n].player && amounts[n].player.DK != null);
    return { junk: players[4].junk, match: name ? amounts[name].player.DK : null };
  });
  expect(after.junk).toBe(4);
  expect(after.match).toBe(4);
  await page.locator('.pcard').nth(4).locator('button.remove').click();
  await expect(page.locator('.pcard')).toHaveCount(4);
});

test('score tee name stays fully readable at a larger font', async ({ page }) => {
  await twoPlayer(page, { tlHcp: '5', nsHcp: '14', hole: 0, screen: 'score' });
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-font', '3');
    holePlayers[0].tee = 'White tournament';
    holePlayers[1].tee = 'Blue/White';
    players[0].tee = 'White tournament';
    players[1].tee = 'Blue/White';
    drawHole();
  });
  await expect(page.locator('.sname').first()).toContainText('White tournament');
  await expect(page.locator('.sname').nth(1)).toContainText('Blue/White');
  const fit = await page.locator('.sname').evaluateAll(els => els.slice(0, 2).map(el => ({
    text: el.textContent,
    wider: el.scrollWidth > el.clientWidth + 1,
    pageWider: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1
  })));
  expect(fit[0].wider).toBeFalsy();
  expect(fit[1].wider).toBeFalsy();
  expect(fit[0].pageWider).toBeFalsy();
});

test('eagle amount is editable and still defaults to twice the birdie', async ({ page }) => {
  await twoPlayer(page, { junk: 4, first: 0, second: 0, overall: 0, tl: { 0: 2 }, ns: { 0: 4 } });
  let roll = await page.evaluate(() => lastSettle.roll);
  expect(roll.TL).toBe(8);
  expect(roll.NS).toBe(-8);
  roll = await page.evaluate(() => {
    junkTypes.eagle.amt = 7;
    drawHole();
    return lastSettle.roll;
  });
  expect(roll.TL).toBe(7);
  expect(roll.NS).toBe(-7);
  const legacy = await page.evaluate(() => {
    applyJunkTypes(null);
    const saved = { birdie: { on: true, amt: null }, sandy: { on: true, amt: null } };
    applyJunkTypes(saved);
    holeScores[0][0] = 2;
    drawHole();
    return { amt: junkTypes.eagle.amt, roll: lastSettle.roll };
  });
  expect(legacy.amt).toBeNull();
  expect(legacy.roll.TL).toBe(8);
  expect(legacy.roll.NS).toBe(-8);
});

test('Greenie/KP on a bogey does not pay and the carry moves on', async ({ page }) => {
  await twoPlayer(page, {
    junk: 5,
    first: 0,
    second: 0,
    overall: 0,
    hole: 2,
    tl: { 2: 4, 6: 3 },
    ns: { 2: 4, 6: 3 },
    mark: [
      { id: 'TL', h: 2, fields: { KP: 1 } },
      { id: 'NS', h: 6, fields: { KP: 1 } }
    ]
  });
  const carried = await page.evaluate(() => ({
    bogey: kpPays(0, 2),
    par: kpPays(1, 6),
    counts: kpForMatch(['TL', 'NS']),
    roll: lastSettle.roll
  }));
  expect(carried.bogey).toBeFalsy();
  expect(carried.par).toBeTruthy();
  expect(carried.counts.TL).toBe(0);
  expect(carried.counts.NS).toBe(2);
  expect(carried.roll.NS).toBe(10);
  expect(carried.roll.TL).toBe(-10);
  await page.locator('.junkbtn').first().click();
  await expect(page.locator('button[data-sheet-type="greenie"]')).toHaveClass(/on/);
  await expect(page.locator('#junkSheetHint')).toBeVisible();
  await expect(page.locator('#junkSheetHint')).toContainText('does not pay');
  const closerBogey = await page.evaluate(() => {
    holeMarks[0][2] = Object.assign(blankMark(), { KP: 1 });
    holeMarks[1][2] = Object.assign(blankMark(), { KP: 2 });
    holeScores[0][2] = 4;
    holeScores[1][2] = 3;
    holeMarks[0][6] = blankMark();
    holeMarks[1][6] = blankMark();
    holeScores[0][6] = 3;
    holeScores[1][6] = 3;
    drawHole();
    return { counts: kpForMatch(['TL', 'NS']), roll: lastSettle.roll };
  });
  expect(closerBogey.counts.TL).toBe(0);
  expect(closerBogey.counts.NS).toBe(1);
  expect(closerBogey.roll.NS).toBe(5);
  expect(closerBogey.roll.TL).toBe(-5);
  await page.evaluate(() => { holeNo = 2; junkSheetPlayer = 1; paintJunkSheet(); });
  await expect(page.locator('#junkSheetHint')).toBeHidden();
});

async function showSetup(page) {
  await page.evaluate(() => showScreen('setup'));
}

test('betting setup is created, renamed, and still last-used after reload', async ({ page }) => {
  await showSetup(page);
  await page.locator('#dFirst').fill('10');
  await page.locator('#dSecond').fill('10');
  await page.locator('#dOverall').fill('10');
  await page.locator('#dPressF').fill('10');
  await page.locator('#dPressB').fill('10');
  await page.evaluate(() => { setupBox = true; paintSetupFlags(); });
  await page.locator('#setupSaveAs').click();
  await page.locator('#setupNameInput').fill("Andy's setup");
  await page.locator('#setupNotesInput').fill('Wood Ranch Saturday');
  await page.locator('#setupSaveConfirm').click();
  await expect(page.locator('#setupList')).toContainText("Andy's setup");
  await expect(page.locator('#setupList')).toContainText('Last used');
  await expect(page.locator('#dBox')).toHaveCount(0);
  await expect(page.locator('#setupList')).toContainText('$10 Nassau · auto 2-down presses · $3 junk · box on');
  await expect(page.locator('#setupList')).toContainText('Wood Ranch Saturday');
  await expect(page.locator('#saveDefault')).toHaveCount(0);
  await page.locator('#bettingSetup').evaluate(el => {
    const y = el.getBoundingClientRect().top + window.scrollY - 64;
    window.scrollTo(0, Math.max(0, y));
  });
  await shot(page, 'setup-picker');
  await page.locator('#setupManage').click();
  await page.locator('[data-manage-name]').fill("Andy's weekend");
  await page.locator('#setupManageDone').click();
  await expect(page.locator('#setupList')).toContainText("Andy's weekend");
  await page.reload();
  await showSetup(page);
  await expect(page.locator('#setupList')).toContainText("Andy's weekend");
  await expect(page.locator('#setupList .tag')).toContainText('Last used');
  await expect(page.locator('#dFirst')).toHaveValue('10');
  expect(await page.evaluate(() => bettingSetups.find(s => s.name === "Andy's weekend").box)).toBe(true);
  expect(await page.evaluate(() => setupBox)).toBe(false);
});

test('deleting the last-used setup falls back, then blanks the amounts', async ({ page }) => {
  await showSetup(page);
  await page.locator('#dFirst').fill('10');
  await page.locator('#dSecond').fill('10');
  await page.locator('#dOverall').fill('10');
  await page.locator('#setupSaveAs').click();
  await page.locator('#setupNameInput').fill('Andys');
  await page.locator('#setupSaveConfirm').click();
  await page.locator('#dFirst').fill('5');
  await page.locator('#dSecond').fill('5');
  await page.locator('#dOverall').fill('5');
  await page.locator('#setupSaveAs').click();
  await page.locator('#setupNameInput').fill('Neals');
  await page.locator('#setupSaveConfirm').click();
  await page.locator('#setupManage').click();
  await page.locator('button[data-setup-delete]').nth(1).click();
  await expect(page.locator('#setupList')).toContainText('Andys');
  await expect(page.locator('#setupList')).not.toContainText('Neals');
  await expect(page.locator('#dFirst')).toHaveValue('10');
  await expect(page.locator('#setupList .tag')).toContainText('Last used');
  await page.locator('#setupManage').click();
  await page.locator('button[data-setup-delete]').click();
  await expect(page.locator('#setupList')).toContainText('No Betting Setups');
  await expect(page.locator('#dFirst')).toHaveValue('0');
  await expect(page.locator('#dOverall')).toHaveValue('0');
  await expect(page.locator('#dJunk')).toHaveValue('0');
});

test('a picked setup fills every match; changes update or save as without storing player junk', async ({ page }) => {
  await page.evaluate(() => {
    showScreen('setup');
    players = [
      { id: 'GS', name: 'Gina Smith', initials: 'GS', tee: 'Blue', hcp: '5', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '8', box: false }
    ];
    amounts = {};
    ['dFirst', 'dSecond'].forEach(id => { document.getElementById(id).value = '10'; });
    document.getElementById('dOverall').value = '20';
    document.getElementById('dPressF').value = '10';
    document.getElementById('dPressB').value = '10';
    document.getElementById('dJunk').value = '3';
    draw();
  });
  await page.locator('#setupSaveAs').click();
  await page.locator('#setupNameInput').fill("Andy's setup");
  await page.locator('#setupSaveConfirm').click();
  await page.locator('button.grow').click();
  await expect(page.locator('#bets input[data-f="first"]').first()).toHaveValue('10');
  await expect(page.locator('#bets input[data-f="overall"]').first()).toHaveValue('20');
  const first = page.locator('#bets input[data-f="first"]').first();
  await first.fill('5');
  await first.dispatchEvent('input');
  await expect(page.locator('.hint').first()).toContainText("Changed from Andy's setup");
  await expect(page.locator('#setupUpdate')).toContainText("Update");
  await page.evaluate(() => { setPlayerJunk(0, 0.5); draw(); });
  await expect(page.locator('#players .pov')).toHaveCount(0);
  await expect(page.locator('#players')).not.toContainText('GS $0.50');
  await expect(page.locator('.povchip').first()).toHaveText('GS $0.50');
  await expect(page.locator('.matchcard.changed').first()).toBeVisible();
  await page.locator('#betSetupPanel').evaluate(el => {
    const y = el.getBoundingClientRect().top + window.scrollY - 64;
    window.scrollTo(0, Math.max(0, y));
  });
  await shot(page, 'setup-bets');
  const savedBase = await page.evaluate(() => bettingSetups.find(s => s.name === "Andy's setup").first);
  expect(savedBase).toBe(10);
  await page.locator('#setupSaveAs2').click();
  await page.locator('#setupNameInput').fill('Side setup');
  await page.locator('#setupSaveConfirm').click();
  const afterSave = await page.evaluate(() => ({
    count: bettingSetups.length,
    andy: bettingSetups.find(s => s.name === "Andy's setup").first,
    stored: JSON.stringify(bettingSetups)
  }));
  expect(afterSave.count).toBe(2);
  expect(afterSave.andy).toBe(10);
  expect(afterSave.stored).not.toContain('0.5');
  await page.locator('button.grow', { hasText: "Andy's setup" }).click();
  await page.locator('#dFirst').fill('8');
  await page.locator('#dFirst').dispatchEvent('input');
  await page.locator('#setupUpdate').click();
  expect(await page.evaluate(() => bettingSetups.find(s => s.name === "Andy's setup").first)).toBe(8);
});

test('re-apply confirms before a changed match is reset', async ({ page }) => {
  await page.evaluate(() => {
    showScreen('setup');
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '1', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '2', box: false }
    ];
    amounts = {};
    ['dFirst', 'dSecond', 'dOverall'].forEach(id => { document.getElementById(id).value = '10'; });
    draw();
  });
  await page.locator('#setupSaveAs').click();
  await page.locator('#setupNameInput').fill('Even');
  await page.locator('#setupSaveConfirm').click();
  const first = page.locator('#bets input[data-f="first"]').first();
  await first.fill('4');
  await first.dispatchEvent('input');
  await expect(page.locator('.hint')).toContainText('Changed from Even');
  await page.evaluate(() => { window.confirm = () => false; });
  await page.locator('button.grow').click();
  await expect(first).toHaveValue('4');
  await page.evaluate(() => { window.confirm = () => true; });
  await page.locator('button.grow').click();
  await expect(first).toHaveValue('10');
});

test('share link adds, replaces, or keeps both, and drops the query', async ({ page }) => {
  await showSetup(page);
  await page.locator('#dFirst').fill('10');
  await page.locator('#dSecond').fill('10');
  await page.locator('#dOverall').fill('10');
  await page.locator('#dJunk').fill('3');
  await page.evaluate(() => { setupBox = true; paintSetupFlags(); });
  await page.locator('#setupSaveAs').click();
  await page.locator('#setupNameInput').fill("Andy's setup");
  await page.locator('#setupNotesInput').fill('Wood Ranch Saturday');
  await page.locator('#setupSaveConfirm').click();
  await page.locator('#setupShare').click();
  const url = await page.locator('#setupLink').innerText();
  expect(url).toContain('https://topper-l.github.io/golf/?setup=');
  await shot(page, 'setup-share');
  const payload = new URL(url).searchParams.get('setup');
  const decoded = await page.evaluate(raw => JSON.stringify(decodeSetupParam(raw)), payload);
  expect(decoded).toContain("Andy's setup");
  expect(decoded).not.toContain('Topper');
  await page.evaluate(() => { bettingSetups = []; selectedSetupId = ''; lastUsedSetupId = ''; saveBettingSetups(); });
  await page.goto('/?setup=' + encodeURIComponent(payload));
  await expect(page.locator('#setupSheet')).toContainText("Andy's setup");
  await expect(page.locator('#setupSheet')).toContainText('$10 Nassau');
  await expect(page.locator('#setupSheet')).toContainText('Wood Ranch Saturday');
  await page.locator('#setupAdd').click();
  expect(page.url()).not.toContain('setup=');
  await expect(page.locator('#setupList')).toContainText("Andy's setup");
  await page.goto('/?setup=' + encodeURIComponent(payload));
  await expect(page.locator('#setupReplace')).toBeVisible();
  await expect(page.locator('#setupKeep')).toBeVisible();
  const before = await page.evaluate(() => bettingSetups.length);
  await page.locator('#setupSheet').getByRole('button', { name: 'Cancel' }).click();
  expect(page.url()).not.toContain('setup=');
  expect(await page.evaluate(() => bettingSetups.length)).toBe(before);
  await page.goto('/?setup=' + encodeURIComponent(payload));
  await page.locator('#setupKeep').click();
  expect(await page.evaluate(() => bettingSetups.length)).toBe(before + 1);
  await page.goto('/?setup=' + encodeURIComponent(payload));
  await page.locator('#setupReplace').click();
  expect(await page.evaluate(() => bettingSetups.filter(s => s.name === "Andy's setup").length)).toBe(before + 1);
});

test('set to $0 clears the round and leaves the saved setup alone', async ({ page }) => {
  await showSetup(page);
  await page.evaluate(() => {
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '1', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '2', box: false }
    ];
    amounts = {};
    draw();
  });
  await page.locator('#dFirst').fill('9');
  await page.locator('#dSecond').fill('9');
  await page.locator('#dOverall').fill('9');
  await page.locator('#setupSaveAs').click();
  await page.locator('#setupNameInput').fill('Nines');
  await page.locator('#setupSaveConfirm').click();
  await page.locator('button.grow').click();
  await page.locator('#noMoney').click();
  await expect(page.locator('#dFirst')).toHaveValue('0');
  await expect(page.locator('#bets input[data-f="first"]').first()).toHaveValue('0');
  expect(await page.evaluate(() => bettingSetups.find(s => s.name === 'Nines').first)).toBe(9);
  await expect(page.locator('#setupUpdate')).toBeVisible();
});

test('an old Set Default blob becomes the last-used Betting Setup', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('bet-default', JSON.stringify({ first: '7', second: '7', overall: '7', press: '0', pressDown: '2', junk: '2', pct: '100' }));
    localStorage.removeItem('golf-setups');
  });
  await page.reload();
  await showSetup(page);
  await expect(page.locator('#setupList')).toContainText('Previous default');
  await expect(page.locator('#setupList')).toContainText('Last used');
  await expect(page.locator('#dFirst')).toHaveValue('7');
  await expect(page.locator('#dJunk')).toHaveValue('2');
  expect(await page.evaluate(() => localStorage.getItem('bet-default'))).toBeNull();
});

test('a player junk override shows on the match and in settle details', async ({ page }) => {
  await twoPlayer(page, { junk: 3, first: 0, second: 0, overall: 0, tl: { 0: 3 }, ns: { 0: 4 } });
  await page.evaluate(() => {
    document.getElementById('dJunk').value = '3';
    players[0].initials = 'GS';
    players[0].junk = 0.5;
    holePlayers[0].initials = 'GS';
    const bet = amounts['TL vs NS'];
    bet.player.TL = 0.5;
    draw();
    settle();
  });
  await showSetup(page);
  await expect(page.locator('#players .pov')).toHaveCount(0);
  await expect(page.locator('#players')).not.toContainText('GS $0.50');
  await expect(page.locator('.povchip').first()).toContainText('GS $0.50');
  await expect(page.locator('.matchcard').first()).toContainText('Changed');
  await expect(page.locator('.settle-math')).toContainText('GS $0.50');
  const sum = await page.evaluate(() => {
    const roll = lastSettle.roll;
    return Math.round(Object.keys(roll).reduce((n, id) => n + roll[id], 0) * 100) / 100;
  });
  expect(sum).toBe(0);
});

test('applying a betting setup keeps settle nets at zero', async ({ page }) => {
  await twoPlayer(page, { junk: 5, first: 10, second: 10, overall: 10, tl: { 0: 3 }, ns: { 0: 5 } });
  const sum = await page.evaluate(() => {
    showScreen('setup');
    document.getElementById('dFirst').value = '10';
    document.getElementById('dSecond').value = '10';
    document.getElementById('dOverall').value = '10';
    document.getElementById('dJunk').value = '5';
    const s = addSetupFromForm('Nassau day', '');
    pickSetup(s.id);
    settle();
    const roll = lastSettle.roll;
    return Math.round(((roll.TL || 0) + (roll.NS || 0)) * 100) / 100;
  });
  expect(sum).toBe(0);
  expect(await page.evaluate(() => bettingSetups[0].name)).toBe('Nassau day');
});

test('card dots align, match line is original only, and arrows follow the number', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '18', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: p.hcp, box: false }));
    holeScores = [pars.slice(), pars.slice()];
    for (let h = 0; h < 9; h++) holeScores[1][h] = pars[h] + 1;
    for (let h = 9; h < 18; h++) { holeScores[0][h] = null; holeScores[1][h] = null; }
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs NS': { on: true, first: 10, second: 10, overall: 10, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, NS: 0 }, offers: [], mp18: false, mp: 0 } };
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 8;
    ninesPlayed = null;
    roundId = 'card-line';
    cardPick = 'TL';
    cardMatchName = 'TL vs NS';
    syncPlayedNines();
    showScreen('card');
    drawHole();
  });
  await expect(page.locator('#card table.scorecard .mcell')).toHaveCount(0);
  await expect(page.locator('#cardMatchLine')).toContainText('1st 9');
  await expect(page.locator('#cardMatchLine')).toContainText('Overall');
  await expect(page.locator('#cardMatchLine')).not.toContainText('2nd 9');
  await expect(page.locator('#cardMatchLine .up').first()).toContainText('▲');
  const align = await page.locator('#card table.scorecard tr').nth(1).locator('.stack').evaluateAll(stacks => stacks.slice(-2).map(stack => {
    const num = stack.querySelector('.num, .shape');
    const dots = stack.querySelector('.dots');
    const nr = num.getBoundingClientRect();
    const dr = dots.getBoundingClientRect();
    return { bottom: nr.bottom, dots: dr.height, empty: dots.textContent === '' };
  }));
  expect(align[0].dots).toBe(align[1].dots);
  expect(align.some(row => row.empty)).toBeTruthy();
  expect(align.some(row => !row.empty)).toBeTruthy();
  expect(Math.abs(align[0].bottom - align[1].bottom)).toBeLessThan(2);
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    for (let h = 9; h < 18; h++) {
      holeScores[0][h] = pars[h];
      holeScores[1][h] = pars[h] + 1;
    }
    playedThru = 17;
    drawHole();
  });
  const line = await page.locator('#cardMatchLine').innerText();
  expect(line).toContain('1st 9');
  expect(line).toContain('2nd 9');
  expect(line).toContain('Overall');
  expect(line).not.toMatch(/↑\d|↓\d/);
  await shot(page, 'card-matchline');
  await page.evaluate(() => {
    amounts['TL vs NS'].first = 0;
    amounts['TL vs NS'].second = 0;
    amounts['TL vs NS'].overall = 10;
    drawHole();
  });
  const only = await page.locator('#cardMatchLine').innerText();
  expect(only.startsWith('Overall')).toBeTruthy();
  expect(only).not.toContain('1st 9');
  await page.getByRole('button', { name: 'Match', exact: true }).click();
  await page.locator('#cardStanding').evaluate(el => {
    const y = el.getBoundingClientRect().top + window.scrollY - 70;
    window.scrollTo(0, Math.max(0, y));
  });
  const standing = await page.locator('#cardStanding').innerText();
  expect(standing).not.toMatch(/↑\d|↓\d/);
  const standingOrder = await page.locator('#cardStanding b.up, #cardStanding b.dn').evaluateAll(nodes => nodes.length > 0 && nodes.every(n => /^[▲▼]\d+$/.test((n.textContent || '').trim())));
  expect(standingOrder).toBeTruthy();
  await shot(page, 'standing-arrows');
});

test('score actions keep their size and the press list is gone', async ({ page }) => {
  await twoPlayer(page, { junk: 0, first: 10, second: 0, overall: 0, hole: 0, screen: 'score' });
  await page.evaluate(() => {
    holeScores[0][0] = null;
    holeScores[1][0] = null;
    drawHole();
  });
  await expect(page.locator('#postReady')).toHaveCount(0);
  await expect(page.locator('#presses')).toHaveCount(1);
  const boxes = () => page.locator('#scoreActions button').evaluateAll(els => els.filter(el => !el.hidden).map(el => {
    const parent = el.parentElement.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return { id: el.id, x: Math.round(r.x - parent.x), y: Math.round(r.y - parent.y), w: Math.round(r.width), h: Math.round(r.height) };
  }));
  const before = await boxes();
  expect(before.map(b => b.id)).toEqual(['shorthandToggle', 'parRest', 'openPress', 'post']);
  expect(new Set(before.map(b => b.y)).size).toBe(1);
  await page.locator('#scoreActions').evaluate(el => {
    const y = el.getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo(0, Math.max(0, y));
  });
  await shot(page, 'score-actions-before');
  await page.evaluate(() => {
    holeScores[0][0] = 4;
    holeScores[1][0] = 5;
    drawHole();
  });
  const after = await boxes();
  expect(after).toEqual(before);
  await expect(page.locator('#post')).toHaveClass(/ready/);
  const width = await page.locator('#post').evaluate(el => el.getBoundingClientRect().width);
  const row = await page.locator('#scoreActions').evaluate(el => el.getBoundingClientRect().width);
  expect(width).toBeLessThan(row * 0.7);
  await page.locator('#scoreActions').evaluate(el => {
    const y = el.getBoundingClientRect().top + window.scrollY - 80;
    window.scrollTo(0, Math.max(0, y));
  });
  await shot(page, 'score-actions-after');
});

test('banner collapses eight presses to plus five and expands in place', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { name: 'Ned S', initials: 'ZT', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.map(p => p + 1), pars.slice()];
    for (let h = 9; h < 18; h++) { holeScores[0][h] = null; holeScores[1][h] = null; }
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs ZT': { on: true, first: 10, second: 10, overall: 10, press: 5, pressFront: 5, pressBack: 5, pressDown: 1, autoPress: true, pressMode: 'auto', player: { TL: 0, ZT: 0 }, offers: [], mp18: false, mp: 0 } };
    roundStop = null;
    holeNo = 8;
    startAt = 0;
    playedThru = 8;
    ninesPlayed = null;
    roundId = 'eight-press';
    bannerOpen = {};
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  const count = await page.evaluate(() => bannerPresses(simulateMatch('TL vs ZT', ['TL'], ['ZT']), 0).length);
  expect(count).toBe(8);
  const collapsed = await page.locator('.banner').first().innerText();
  expect(collapsed).toContain('1st 9:');
  expect(collapsed).toContain('thru 9');
  expect(collapsed).toMatch(/P1 (AS|▲\d+|▼\d+)/);
  expect(collapsed).toMatch(/P8 (AS|▲\d+|▼\d+)/);
  expect(collapsed).not.toContain('1 of 1');
  expect(collapsed).not.toContain('Overall');
  expect(collapsed).not.toContain('2nd 9');
  await shot(page, 'banner-collapsed');
  await page.locator('.banner').first().click();
  await expect(page.locator('#statusSheet')).toBeVisible();
  const open = await page.locator('#statusBody').innerText();
  expect(open).toContain('P1 (A) hole 2');
  expect(open).toContain('P8 (A) hole 9');
  expect(open).toContain('1st 9:');
  await shot(page, 'banner-expanded');
  await page.locator('#statusSheetDone').click();
  await expect(page.locator('#statusSheet')).toBeHidden();
  await expect(page.locator('.b-full')).toHaveCount(0);
});

test('score page keeps the round box below the rows and the rows above the fold', async ({ page }) => {
  const fit = () => page.evaluate(() => {
    window.scrollTo(0, 0);
    const junk = document.querySelector('#scores .srow:last-child .junkbtn');
    const banner = document.querySelector('.banner');
    const bar = document.getElementById('tabbar').getBoundingClientRect();
    const jr = junk.getBoundingClientRect();
    const br = banner.getBoundingClientRect();
    return {
      players: document.querySelectorAll('#scores .srow').length,
      bannerTop: br.top,
      junkBottom: jr.bottom,
      limit: bar.top,
      fits: br.top >= 0 && jr.bottom <= bar.top + 1
    };
  });
  await twoPlayer(page, { junk: 0, first: 10, second: 10, overall: 10, screen: 'score' });
  await expect(page.locator('#scoreHint')).toBeHidden();
  await expect(page.locator('#holeView #roundDetail, #holeView .autosave-note, #holeView #quitRound')).toHaveCount(0);
  await expect(page.locator('header.topbar')).toBeHidden();
  await expect(page.locator('#screen-gate #quitRound')).toHaveCount(1);
  await expect(page.locator('#screen-gate .autosave-note')).toHaveText('Rounds automatically save when scores are entered.');
  const order = await page.evaluate(() => {
    const scores = document.getElementById('scores').getBoundingClientRect().top;
    const actions = document.getElementById('scoreActions').getBoundingClientRect().top;
    return { scores, actions };
  });
  expect(order.actions).toBeGreaterThan(order.scores);
  const two = await fit();
  expect(two.fits).toBeTruthy();
  await shot(page, 'score-top-2');
  await page.evaluate(() => {
    holeScores.forEach(row => row.fill(null));
    drawHole();
  });
  await expect(page.locator('#scoreHint')).toBeVisible();
  await expect(page.locator('#scoreHint')).toHaveText('− and + set the score. X is a pickup.');
  await page.evaluate(() => { holeScores[0][0] = 4; holeScores[1][0] = 5; drawHole(); });
  await expect(page.locator('#scoreHint')).toBeHidden();
  const weights = await page.evaluate(() => {
    setFont(0);
    const el = document.querySelector('.b-primary');
    const read = () => parseFloat(getComputedStyle(el).fontSize);
    const small = read();
    setFont(1);
    const mid = read();
    setFont(3);
    const big = read();
    setFont(0);
    return { small, mid, big, html: document.getElementById('scoreStatus').innerText };
  });
  expect(weights.small).toBeLessThan(weights.mid);
  expect(weights.mid).toBeLessThan(weights.big);
  expect(weights.mid).toBe(13);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'banner-a-minus');
  await page.evaluate(() => { setFont(3); window.scrollTo(0, 0); });
  await shot(page, 'banner-a-plus');
  await page.evaluate(() => setFont(1));
  await page.evaluate(() => showScreen('gate'));
  await expect(page.locator('#savedList .round-item')).toHaveCount(1);
  let confirmed = false;
  await page.evaluate(() => { window.confirm = () => false; });
  await page.locator('[data-del]').click();
  await expect(page.locator('#savedList .round-item')).toHaveCount(1);
  await page.evaluate(() => { window.confirm = (msg) => { window.__deleteAsk = msg; return true; }; });
  await page.locator('[data-del]').click();
  confirmed = await page.evaluate(() => window.__deleteAsk || '');
  expect(confirmed).toContain('Delete');
  await expect(page.locator('#screen-gate')).toBeVisible();
  await expect(page.locator('#savedList .round-item')).toHaveCount(0);
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    const raw = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '5', box: false },
      { name: 'Ned Green', initials: 'NG', tee: 'White', hcp: '8', box: false },
      { name: 'Amy Chen', initials: 'AC', tee: 'Gold', hcp: '12', box: false },
      { name: 'Dana Kim', initials: 'DK', tee: 'Red', hcp: '14', box: false }
    ];
    players = raw;
    draw();
    holePlayers = raw.map(p => ({ id: p.initials, name: p.name, tee: p.tee, hcp: p.hcp, box: false }));
    holeScores = raw.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs NG': { on: true, first: 10, second: 10, overall: 10, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: false, pressMode: 'manual', player: { TL: 0, NG: 0, AC: 0, DK: 0 }, offers: [{ from: 2, by: 'a', status: 'yes' }], mp18: false, mp: 0 } };
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    roundId = 'four';
    syncPlayedNines();
    showScreen('score');
    drawHole();
    window.scrollTo(0, 0);
  });
  const four = await fit();
  expect(four.players).toBe(4);
  expect(four.fits).toBeTruthy();
  await expect(page.locator('.ptag').first()).toContainText('P1');
  const fourLine = await page.locator('#scoreStatus .b-line').first().evaluate(el => el.scrollHeight <= el.clientHeight + 1);
  expect(fourLine).toBeTruthy();
  await shot(page, 'score-top-4');
});

test('card shapes share a center line and the columns fill the card', async ({ page }) => {
  await twoPlayer(page, { tl: { 0: 5, 4: 3 }, ns: { 0: 4, 4: 5 }, junk: 0, first: 10, second: 10, overall: 10, screen: 'card' });
  await page.evaluate(() => { holeScores[0][9] = 'X'; drawHole(); });
  await expect(page.locator('#card .nine-lab').nth(0)).toContainText('1st 9');
  await expect(page.locator('#card .nine-lab').nth(1)).toContainText('2nd 9');
  await expect(page.locator('#card table.grand')).toContainText('Tot');
  await expect(page.locator('#card col.cgap')).toHaveCount(0);
  await expect(page.locator('#card .shape.par').first()).toBeVisible();
  await expect(page.locator('#card .shape.x').first()).toBeVisible();
  const align = await page.locator('#card table.scorecard').first().locator('tr').nth(1).evaluate(row => {
    const shapes = [...row.querySelectorAll('.shape')].map(el => el.getBoundingClientRect());
    const mids = shapes.map(r => (r.top + r.bottom) / 2);
    const table = row.closest('table').getBoundingClientRect();
    const last = row.querySelector('td:last-child').getBoundingClientRect();
    return { spread: Math.max(...mids) - Math.min(...mids), gap: table.right - last.right };
  });
  expect(align.spread).toBeLessThan(2);
  expect(align.gap).toBeLessThan(4);
  const nineWrap = await page.locator('#card .nine-lab').first().evaluate(el => el.scrollWidth - el.clientWidth);
  expect(nineWrap).toBeLessThanOrEqual(1);
  await page.evaluate(() => {
    document.getElementById('tabbar').style.visibility = 'hidden';
    document.querySelector('.topbar').style.position = 'relative';
  });
  await shot(page, 'card-both-nines', { fullPage: true });
  await page.evaluate(() => setFont(3));
  const aplus = await page.locator('#card table.scorecard').first().locator('tr').nth(1).evaluate(row => {
    const shapes = [...row.querySelectorAll('.shape')];
    const mids = shapes.map(el => { const r = el.getBoundingClientRect(); return (r.top + r.bottom) / 2; });
    const box = shapes[2].getBoundingClientRect();
    const table = row.closest('table').getBoundingClientRect();
    const last = row.querySelector('td:last-child').getBoundingClientRect();
    return { spread: Math.max(...mids) - Math.min(...mids), square: Math.abs(box.width - box.height), gap: table.right - last.right };
  });
  expect(aplus.spread).toBeLessThan(2);
  expect(aplus.square).toBeLessThan(2);
  expect(aplus.gap).toBeLessThan(4);
  await shot(page, 'card-aplus', { fullPage: true });
  await page.evaluate(() => {
    setFont(1);
    document.getElementById('tabbar').style.visibility = '';
    document.querySelector('.topbar').style.position = '';
    showScreen('standing');
    window.scrollTo(0, 0);
  });
  await expect(page.locator('#cardStanding .matchlab').first()).toContainText('Match');
  await expect(page.locator('#cardStanding .ordlab').first()).toContainText('1st');
  await expect(page.locator('#cardStanding .ordlab').nth(1)).toContainText('2nd');
  await shot(page, 'match-table', { fullPage: true });
  await page.evaluate(() => { setFont(3); window.scrollTo(0, 0); });
  await shot(page, 'match-aplus', { fullPage: true });
});

test('junk counts pay per tap and undo restores them', async ({ page }) => {
  await twoPlayer(page, { junk: 3, first: 0, second: 0, overall: 0, tl: { 0: 4 }, ns: { 0: 4 }, screen: 'score' });
  await page.evaluate(() => { junkTypes.chip.on = true; });
  await page.locator('.junkbtn').first().click();
  await page.locator('button[data-count-type="sandy"][data-count-step="1"]').click();
  await page.locator('button[data-count-type="sandy"][data-count-step="1"]').click();
  await page.locator('button[data-count-type="chip"][data-count-step="1"]').click();
  await expect(page.locator('.jcount-val').first()).toHaveText('2');
  await expect(page.locator('.jcount').filter({ hasText: 'Chip-in' }).locator('.jcount-val')).toHaveText('1');
  await shot(page, 'junk-sandy-chip');
  await page.locator('#junkSheetDone').click();
  await expect(page.locator('#scores .schips, #scores .schips-pay')).toHaveCount(0);
  await expect(page.locator('.jbadge').first()).toHaveText('3');
  const paid = await page.evaluate(() => lastSettle.roll.TL);
  expect(paid).toBe(9);
  await page.evaluate(() => undoScore());
  await expect(page.locator('.jbadge').first()).toHaveText('2');
  const afterUndo = await page.evaluate(() => holeMarks[0][0].chip);
  expect(afterUndo).toBe(0);
  await page.evaluate(() => { sandyRule = 'updown'; holeScores[0][0] = 5; holeMarks[0][0].sandy = 2; drawHole(); });
  expect(await page.evaluate(() => lastSettle.roll.TL)).toBe(0);
  await page.evaluate(() => { holeScores[0][0] = 4; drawHole(); });
  expect(await page.evaluate(() => lastSettle.roll.TL)).toBe(3);
});

test('sandy rule is saved on a Betting Setup and in the share link', async ({ page }) => {
  await page.evaluate(() => showScreen('setup'));
  const rule = page.locator('#sandyRule');
  const each = rule.locator('button[data-sandy-rule="each"]');
  const updown = rule.locator('button[data-sandy-rule="updown"]');
  await expect(rule).toBeVisible();
  await expect(rule).toContainText('Sandy rule');
  await expect(each).toHaveClass(/on/);
  await expect(updown).not.toHaveClass(/on/);
  await page.locator('.sandy-block').scrollIntoViewIfNeeded();
  const eachShot = await page.locator('.sandy-block').screenshot();
  await updown.click();
  await expect(updown).toHaveClass(/on/);
  await expect(each).not.toHaveClass(/on/);
  const upShot = await page.locator('.sandy-block').screenshot();
  await stitchShots('setup-sandy-rule', [eachShot, upShot]);
  await page.locator('button[data-junk-toggle="sandy"]').click();
  await expect(rule).toHaveCount(0);
  await page.locator('button[data-junk-toggle="sandy"]').click();
  await expect(updown).toHaveClass(/on/);
  await page.locator('#setupSaveAs').click();
  await page.locator('#setupNameInput').fill('Sandy day');
  await page.locator('#setupSaveConfirm').click();
  const saved = await page.evaluate(() => bettingSetups.find(s => s.name === 'Sandy day').sandyRule);
  expect(saved).toBe('updown');
  await page.locator('#setupShare').click();
  const url = await page.locator('#setupLink').innerText();
  const payload = new URL(url).searchParams.get('setup');
  const decoded = await page.evaluate(raw => decodeSetupParam(raw).sandyRule, payload);
  expect(decoded).toBe('updown');
});

test('a pickup loses the hole unless both sides pick up, and counts as net double bogey', async ({ page }) => {
  await twoPlayer(page, { junk: 0, first: 10, second: 0, overall: 0, tl: { 0: 4 }, ns: { 0: 4 }, screen: 'score' });
  const pickup = await page.evaluate(() => {
    holeScores[0][0] = 'X';
    const ids = ['TL', 'NS'];
    const one = { a: sideNet(['TL'], 0, ids), b: sideNet(['NS'], 0, ids) };
    holeScores[1][0] = 'X';
    const both = { a: sideNet(['TL'], 0, ids), b: sideNet(['NS'], 0, ids) };
    holeScores[0][0] = 'X';
    holeScores[1][0] = 4;
    const ghin = { gross: countedScore(0, 0), net: countedScore(0, 0) - ownStrokes(0, 0), expect: netDoubleBogey(0, 0) };
    return { one, both, ghin };
  });
  expect(pickup.one.a).toBeGreaterThan(pickup.one.b);
  expect(pickup.both.a).toBe(pickup.both.b);
  expect(pickup.ghin.gross).toBe(pickup.ghin.expect);
  expect(pickup.ghin.net).toBe(6);
  const team = await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    players = [
      { name: 'A', initials: 'TL', tee: 'Blue', hcp: '0', box: true },
      { name: 'B', initials: 'NG', tee: 'Blue', hcp: '0', box: true },
      { name: 'C', initials: 'AC', tee: 'Blue', hcp: '0', box: false },
      { name: 'D', initials: 'DK', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: p.box }));
    holeScores = holePlayers.map(() => pars.slice());
    holeScores[0][0] = 'X';
    holeScores[1][0] = 'X';
    holeScores[2][0] = 4;
    holeScores[3][0] = 5;
    const box = ['TL', 'NG'];
    const opp = ['AC', 'DK'];
    const ids = box.concat(opp);
    return { box: sideNet(box, 0, ids), opp: sideNet(opp, 0, ids) };
  });
  expect(team.box).toBeGreaterThan(team.opp);
});

test('start 5 counts thru in play order and holds the open nine until it finishes', async ({ page }) => {
  const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
  await page.evaluate((pars) => {
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.map(() => null), pars.map(() => null)];
    for (let h = 4; h <= 17; h++) {
      holeScores[0][h] = pars[h];
      holeScores[1][h] = pars[h];
    }
    holeScores[0][6] = pars[6] + 1;
    holeScores[0][7] = pars[7] + 1;
    holeScores[0][8] = pars[8] + 1;
    holeScores[0][9] = pars[9] - 1;
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = {
      'TL vs NS': {
        on: true, first: 10, second: 10, overall: 10, press: 10, pressFront: 10, pressBack: 10,
        pressDown: 2, autoPress: true, pressMode: 'auto', player: { TL: 0, NS: 0 }, offers: [], mp18: false, mp: 0
      }
    };
    applyJunkTypes(null);
    ['birdie', 'eagle', 'sandy', 'greenie', 'chip', 'poley', 'sharkie', 'other'].forEach(id => { junkTypes[id].on = false; });
    roundStop = null;
    holeNo = 17;
    startAt = 4;
    playedThru = 13;
    ninesPlayed = null;
    roundId = 'shotgun-5';
    bannerOpen = {};
    syncPlayedNines();
    showScreen('score');
    drawHole();
  }, pars);
  const mid = await page.evaluate(() => {
    const sim = simulateMatch('TL vs NS', ['TL'], ['NS']);
    const press = sim.legs.find(l => l.kind === 'press' && l.auto);
    return {
      thru: thruNumber(),
      front: sim.legs.find(l => l.kind === 'nine' && l.seg === 0).score,
      back: sim.legs.find(l => l.kind === 'nine' && l.seg === 1).score,
      from: press && press.from,
      holes: press && press.holes.map(h => h + 1),
      press: press && press.score,
      roll: lastSettle.roll
    };
  });
  expect(mid.thru).toBe(14);
  expect(mid.from).toBe(9);
  expect(mid.holes).toEqual([9, 1, 2, 3, 4]);
  expect(mid.front).toBe(-3);
  expect(mid.press).toBe(-1);
  expect(mid.back).toBe(1);
  expect(mid.roll.TL).toBe(10);
  expect(mid.roll.NS).toBe(-10);
  await expect(page.locator('.banner').first()).toContainText('thru 14');
  await expect(page.locator('.banner').first()).not.toContainText('thru 18');
  await expect(page.locator('.banner')).toContainText('1st 9');
  await expect(page.locator('.banner')).not.toContainText('Overall');
  await page.locator('.banner').scrollIntoViewIfNeeded();
  await shot(page, 'start5-banner');
  await page.evaluate(() => { showScreen('settle'); });
  await page.locator('button[data-player-fold="TL"]').click();
  await expect(page.locator('#fold-TL')).toContainText('1st 9 in progress');
  await expect(page.locator('#fold-TL')).toContainText('Press from 9 (A) in progress');
  await expect(page.locator('#fold-TL')).toContainText('Overall in progress');
  await expect(page.locator('#fold-TL')).toContainText('2nd 9');
  await expect(page.locator('#fold-TL')).not.toContainText('1st 9 −');
  await expect(page.locator('#fold-TL')).not.toContainText('1st 9 +');
  const standing = await page.evaluate(() => document.getElementById('cardStanding').innerText);
  expect(standing).toContain('+$10');
  expect(standing).toContain('thru 14');
  const shared = await page.evaluate(() => shareText());
  expect(shared).toContain('thru 14');
  expect(shared).toContain('in progress');
  expect(shared).not.toContain('thru 18');
  await shot(page, 'start5-settle-mid');
  await page.evaluate((pars) => {
    [0, 1, 2, 3].forEach(h => {
      holeScores[0][h] = pars[h] - 1;
      holeScores[1][h] = pars[h];
    });
    settleOpen.TL = true;
    drawHole();
    showScreen('settle');
  }, pars);
  const done = await page.evaluate(() => {
    const sim = simulateMatch('TL vs NS', ['TL'], ['NS']);
    const press = sim.legs.find(l => l.kind === 'press' && l.auto);
    return { thru: thruNumber(), front: sim.legs.find(l => l.kind === 'nine' && l.seg === 0).score, press: press.score, roll: lastSettle.roll };
  });
  expect(done.thru).toBe(18);
  expect(done.front).toBe(1);
  expect(done.press).toBe(3);
  const presses = await page.evaluate(() => simulateMatch('TL vs NS', ['TL'], ['NS']).legs.filter(l => l.kind === 'press').map(l => ({ from: l.from, score: l.score })));
  expect(presses).toEqual([{ from: 9, score: 3 }, { from: 4, score: 1 }]);
  expect(done.roll.TL).toBe(50);
  expect(done.roll.NS).toBe(-50);
  await expect(page.locator('#fold-TL')).not.toContainText('in progress');
  await expect(page.locator('#fold-TL')).toContainText('1st 9');
  await expect(page.locator('#fold-TL')).toContainText('Overall');
  await expect(page.locator('#fold-TL')).toContainText('Press from 9 (A)');
  await shot(page, 'start5-settle-final');
});

test('start 13 does not pay Overall while the 1st 9 is still open', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.map(() => null), pars.map(() => null)];
    for (let h = 0; h <= 8; h++) {
      holeScores[0][h] = pars[h];
      holeScores[1][h] = pars[h];
    }
    for (let h = 12; h <= 17; h++) {
      holeScores[0][h] = pars[h];
      holeScores[1][h] = pars[h];
    }
    holeScores[0][0] = pars[0] + 1;
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs NS': { on: true, first: 10, second: 10, overall: 10, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, NS: 0 }, offers: [], mp18: false, mp: 0 } };
    applyJunkTypes(null);
    ['birdie', 'eagle', 'sandy', 'greenie'].forEach(id => { junkTypes[id].on = false; });
    roundStop = null;
    holeNo = 8;
    startAt = 12;
    playedThru = 14;
    ninesPlayed = null;
    roundId = 'shotgun-13';
    syncPlayedNines();
    showScreen('settle');
    drawHole();
  });
  const state = await page.evaluate(() => {
    const holes = holesOfNine(0).map(h => h + 1);
    return { thru: thruNumber(), first: holes, roll: lastSettle.roll, head: nineHead(0).replace(/<[^>]+>/g, '') };
  });
  expect(state.thru).toBe(15);
  expect(state.first).toEqual([13, 14, 15, 16, 17, 18, 10, 11, 12]);
  expect(state.head).toContain('1st 9');
  expect(state.roll.TL).toBe(-10);
  expect(state.roll.NS).toBe(10);
  await page.locator('button[data-player-fold="TL"]').click();
  await expect(page.locator('#fold-TL')).toContainText('1st 9 in progress');
  await expect(page.locator('#fold-TL')).toContainText('Overall in progress');
  await expect(page.locator('#fold-TL')).toContainText('2nd 9');
});

test('start 1 still pays a finished nine and an early closeout', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.slice(), pars.slice()];
    holeScores[0][0] = 3;
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs NS': { on: true, first: 10, second: 10, overall: 10, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, NS: 0 }, offers: [], mp18: false, mp: 0 } };
    applyJunkTypes(null);
    ['birdie', 'eagle', 'sandy', 'greenie'].forEach(id => { junkTypes[id].on = false; });
    roundStop = null;
    holeNo = 17;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    roundId = 'start-1';
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  const full = await page.evaluate(() => ({ thru: thruNumber(), roll: lastSettle.roll }));
  expect(full.thru).toBe(18);
  expect(full.roll.TL).toBe(20);
  expect(full.roll.NS).toBe(-20);
  await page.evaluate(() => {
    for (let h = 9; h < 18; h++) { holeScores[0][h] = null; holeScores[1][h] = null; }
    drawHole();
  });
  const nine = await page.evaluate(() => ({ thru: thruNumber(), roll: lastSettle.roll }));
  expect(nine.thru).toBe(9);
  expect(nine.roll.TL).toBe(10);
  expect(nine.roll.NS).toBe(-10);
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    holeScores = [pars.slice(), pars.slice()];
    for (let h = 15; h < 18; h++) { holeScores[0][h] = null; holeScores[1][h] = null; }
    [0, 1, 2, 14].forEach(h => { holeScores[0][h] = pars[h] - 1; });
    amounts['TL vs NS'].mp18 = true;
    amounts['TL vs NS'].mp = 20;
    drawHole();
    showScreen('settle');
  });
  const closed = await page.evaluate(() => {
    const mp = matchPlay('TL vs NS', ['TL'], ['NS']);
    return { closed: mp.closed && mp.closed.remain, roll: lastSettle.roll.TL };
  });
  expect(closed.closed).toBe(3);
  expect(closed.roll).toBe(50);
  await page.locator('button[data-player-fold="TL"]').click();
  await expect(page.locator('#fold-TL')).toContainText('Overall');
  await expect(page.locator('#fold-TL')).not.toContainText('Overall in progress');
  await expect(page.locator('#fold-TL')).not.toContainText('2nd 9 in progress');
});

test('a setup handicap change updates the open round without another apply step', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '4', box: false },
      { name: 'Ned Green', initials: 'NG', tee: 'White', hcp: '+1', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: p.tee, hcp: p.hcp, box: false }));
    holeScores = [pars.slice(), pars.slice()];
    holeScores[0][0] = 5;
    holeMarks = holePlayers.map(() => freshMarks());
    holeMarks[0][0] = Object.assign(blankMark(), { sandy: 2 });
    amounts = { 'TL vs NG': { on: true, first: 10, second: 10, overall: 10, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 3, NG: 3 }, offers: [], mp18: false, mp: 0 } };
    applyJunkTypes(null);
    ['birdie', 'eagle', 'sandy', 'greenie', 'chip', 'poley', 'sharkie', 'other'].forEach(id => { junkTypes[id].on = false; });
    roundStop = null;
    holeNo = 15;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    roundId = 'hcp-sync';
    cardPick = 'TL';
    cardMatchName = 'TL vs NG';
    const archive = [{ id: 'old-hcp', auto: false, players: [{ id: 'TL', name: 'Topper Larsen', tee: 'Blue', hcp: '4', box: false }], scores: [pars.slice()], marks: [[]], when: '2020-01-01T12:00:00', course: 'Wood Ranch' }];
    localStorage.setItem('golf-rounds', JSON.stringify(archive));
    syncPlayedNines();
    draw();
    saveCard();
    persistSetup();
    showScreen('card');
    drawHole();
  });
  const before = await page.evaluate(() => ({
    header: document.querySelector('#card th.who').innerText,
    dot: document.querySelector('#card tr[data-hole="15"] td:nth-child(4) .dots').textContent,
    up: (function () {
      let score = 0;
      for (let h = 0; h < 18; h++) {
        const a = sideNet(['TL'], h, ['TL', 'NG']);
        const b = sideNet(['NG'], h, ['TL', 'NG']);
        score += a < b ? 1 : a > b ? -1 : 0;
      }
      return score;
    })(),
    gross: holeScores[0][0],
    sandy: holeMarks[0][0].sandy
  }));
  expect(before.header).toContain('HCP 4');
  expect(before.dot).toBe('');
  expect(before.up).toBe(4);
  await page.locator('#card tr[data-hole="15"]').evaluate(el => window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 180)));
  await shot(page, 'hcp-card-before');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await page.locator('button[data-hcp-step="1"]').first().click();
  await expect(page.locator('.hcpval').first()).toHaveText('5');
  await page.getByRole('button', { name: 'Card', exact: true }).click();
  await expect(page.locator('#card th.who').first()).toContainText('HCP 5');
  const afterStep = await page.evaluate(() => ({
    dot: document.querySelector('#card tr[data-hole="15"] td:nth-child(4) .dots').textContent,
    up: (function () {
      let score = 0;
      for (let h = 0; h < 18; h++) {
        const a = sideNet(['TL'], h, ['TL', 'NG']);
        const b = sideNet(['NG'], h, ['TL', 'NG']);
        score += a < b ? 1 : a > b ? -1 : 0;
      }
      return score;
    })(),
    gross: holeScores[0][0],
    sandy: holeMarks[0][0].sandy,
    bet: amounts['TL vs NG'].first,
    roundHcp: holePlayers[0].hcp,
    setupHcp: players[0].hcp
  }));
  expect(afterStep.dot).toBe('•');
  expect(afterStep.up).toBe(5);
  expect(afterStep.gross).toBe(5);
  expect(afterStep.sandy).toBe(2);
  expect(afterStep.bet).toBe(10);
  expect(afterStep.roundHcp).toBe('5');
  expect(afterStep.setupHcp).toBe('5');
  await page.locator('#card tr[data-hole="15"]').evaluate(el => window.scrollTo(0, Math.max(0, el.getBoundingClientRect().top + window.scrollY - 180)));
  await shot(page, 'hcp-card-after');
  await page.getByRole('button', { name: 'Match', exact: true }).click();
  const standingUps = await page.locator('#cardStanding b.up').allInnerTexts();
  expect(standingUps.some(t => t.includes('▲5'))).toBeTruthy();
  expect(standingUps.some(t => t.includes('▲4'))).toBeFalsy();
  await shot(page, 'hcp-match-after');
  await page.reload();
  await page.waitForSelector('#newRound');
  const reloaded = await page.evaluate(() => ({ round: holePlayers[0].hcp, setup: players[0].hcp }));
  expect(reloaded.round).toBe('5');
  expect(reloaded.setup).toBe('5');
  await page.locator('#resume').click();
  await page.getByRole('button', { name: 'Card', exact: true }).click();
  await expect(page.locator('#card th.who').first()).toContainText('HCP 5');
  expect(await page.locator('#card tr[data-hole="15"] td:nth-child(4) .dots').innerText()).toBe('•');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await page.locator('button[data-hcp-step="-1"]').first().click();
  await page.getByRole('button', { name: 'Card', exact: true }).click();
  await expect(page.locator('#card th.who').first()).toContainText('HCP 4');
  expect(await page.locator('#card tr[data-hole="15"] td:nth-child(4) .dots').innerText()).toBe('');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  const typed = page.locator('.hcpval').first();
  await typed.click();
  await typed.fill('5');
  await typed.blur();
  await expect(typed).toHaveText('5');
  await page.getByRole('button', { name: 'Settle', exact: true }).click();
  await page.getByRole('button', { name: 'Card', exact: true }).click();
  await expect(page.locator('#card th.who').first()).toContainText('HCP 5');
  expect(await page.locator('#card tr[data-hole="15"] td:nth-child(4) .dots').innerText()).toBe('•');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await typed.click();
  await typed.fill('+2');
  await typed.blur();
  await expect(typed).toHaveText('+2');
  await page.getByRole('button', { name: 'Score', exact: true }).click();
  await expect(page.locator('.sname .meta').first()).toContainText('HCP +2');
  const kept = await page.evaluate(() => {
    const old = JSON.parse(localStorage.getItem('golf-rounds')).find(r => r.id === 'old-hcp');
    return { oldHcp: old.players[0].hcp, gross: holeScores[0][0], sandy: holeMarks[0][0].sandy, order: holePlayers.map(p => p.id).join() };
  });
  expect(kept.oldHcp).toBe('4');
  expect(kept.gross).toBe(5);
  expect(kept.sandy).toBe(2);
  expect(kept.order).toBe('TL,NG');
  await page.evaluate(() => {
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '4', box: true },
      { name: 'Amy Chen', initials: 'AC', tee: 'Blue', hcp: '10', box: true },
      { name: 'Ned Green', initials: 'NG', tee: 'White', hcp: '+1', box: false },
      { name: 'Dana Kim', initials: 'DK', tee: 'Red', hcp: '12', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: p.tee, hcp: p.hcp, box: !!p.box }));
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    const bet = { on: true, first: 10, second: 10, overall: 10, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: false, player: { TL: 3, AC: 3, NG: 3, DK: 3 }, offers: [], mp18: false, mp: 0 };
    amounts = { 'TL vs NG': Object.assign({}, bet, { player: Object.assign({}, bet.player) }), 'Box (TL+AC) vs NG+DK': Object.assign({}, bet, { player: Object.assign({}, bet.player) }) };
    roundId = 'hcp-box';
    syncPlayedNines();
    draw();
    drawHole();
  });
  const boxBefore = await page.evaluate(() => ({
    indy: strokesReceived(['TL', 'NG'], 'TL'),
    box: strokesReceived(['TL', 'AC', 'NG', 'DK'], 'TL'),
    flags: holePlayers.map(p => p.box),
    press: amounts['Box (TL+AC) vs NG+DK'].pressFront
  }));
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await page.locator('.pcard').first().locator('button[data-hcp-step="1"]').click();
  const boxAfter = await page.evaluate(() => ({
    indy: strokesReceived(['TL', 'NG'], 'TL'),
    box: strokesReceived(['TL', 'AC', 'NG', 'DK'], 'TL'),
    flags: holePlayers.map(p => p.box),
    press: amounts['Box (TL+AC) vs NG+DK'].pressFront,
    ids: holePlayers.map(p => p.id).join()
  }));
  expect(boxAfter.indy).toBe(boxBefore.indy + 1);
  expect(boxAfter.box).toBe(boxBefore.box + 1);
  expect(boxAfter.flags).toEqual(boxBefore.flags);
  expect(boxAfter.press).toBe(boxBefore.press);
  expect(boxAfter.ids).toBe('TL,AC,NG,DK');
});

test('press start cells show status, including all square and not yet scored', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.slice(), pars.slice()];
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = {
      'TL vs NS': { on: true, first: 10, second: 0, overall: 0, press: 5, pressFront: 5, pressBack: 0, pressDown: 2, autoPress: false, manual: [1], player: { TL: 0, NS: 0 }, offers: [], mp18: false, mp: 0 }
    };
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 8;
    ninesPlayed = null;
    roundId = 'press-status';
    syncPlayedNines();
    showScreen('standing');
    drawHole();
  });
  const scored = await page.evaluate(() => {
    const sim = simulateMatch('TL vs NS', ['TL'], ['NS']);
    const leg = sim.legs.find(l => l.kind === 'press');
    const holes = holesOfNine(0);
    const boards = matchBoards();
    const text = html => {
      const m = String(html).match(/pstart[^>]*>(.*?)<\/td>/);
      return m ? m[1].replace(/<[^>]+>/g, '') : 'missing';
    };
    return {
      cell: leg.cells[leg.from - 1],
      grid: text(pressGridHtml(holes, sim, sim.bet)),
      table: text(matchTable(holes, boards)),
      paper: text(paperMatchRows(boards, holes, holesOfNine(1)))
    };
  });
  expect(scored.cell).toBe(0);
  expect(scored.grid).toBe('AS');
  expect(scored.table).toBe('AS');
  expect(scored.paper).toBe('AS');
  await expect(page.locator('#cardStanding .pressrow th').first()).toHaveText('P1');
  await expect(page.locator('#cardStanding .pstart').first()).toHaveText('AS');
  await shot(page, 'press-start-status');
  await page.evaluate(() => {
    holeScores[0][0] = null;
    holeScores[1][0] = null;
    drawHole();
  });
  const open = await page.evaluate(() => {
    const sim = simulateMatch('TL vs NS', ['TL'], ['NS']);
    const html = pressGridHtml(holesOfNine(0), sim, sim.bet);
    const m = html.match(/class="pstart"[^>]*>(.*?)<\/td>/);
    return m ? m[1] : 'missing';
  });
  expect(open).toBe('');
  await expect(page.locator('#cardStanding .pstart').first()).toHaveText('');
});

test('Tot numbers match the nine subtotals and the row fits four and five players', async ({ page }) => {
  const setup = (n) => page.evaluate((n) => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    const names = ['TL', 'NG', 'AC', 'DK', 'JL'];
    currentCourse = 'Wood Ranch';
    players = names.slice(0, n).map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: false }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs NG': { on: true, first: 10, second: 10, overall: 10, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: {}, offers: [], mp18: false, mp: 0 } };
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    roundId = 'tot-' + n;
    cardPick = 'all';
    syncPlayedNines();
    showScreen('card');
    drawHole();
  }, n);
  const measure = () => page.evaluate(() => {
    const size = el => el ? parseFloat(getComputedStyle(el).fontSize) : 0;
    const subNum = document.querySelector('#card tr.totrow:not(.grand) td.tot:last-child');
    const totNum = document.querySelector('#card tr.totrow.grand td.tot:last-child');
    const subLab = document.querySelector('#card tr.totrow:not(.grand) td.nine-lab');
    const totLab = document.querySelector('#card tr.totrow.grand td.nine-lab');
    const card = document.getElementById('card');
    const row = document.querySelector('#card tr.totrow.grand');
    return {
      sub: size(subNum),
      tot: size(totNum),
      subLab: size(subLab),
      totLab: size(totLab),
      overflow: card.scrollWidth > card.clientWidth + 1 || row.scrollWidth > card.clientWidth + 1,
      wrap: row.getBoundingClientRect().height > subNum.parentElement.getBoundingClientRect().height + 8
    };
  });
  await setup(4);
  let read = await measure();
  expect(read.tot).toBe(read.sub);
  expect(read.totLab).toBeLessThan(read.tot);
  expect(read.totLab).toBe(read.subLab);
  expect(read.overflow).toBeFalsy();
  await setup(5);
  read = await measure();
  expect(read.tot).toBe(read.sub);
  expect(read.overflow).toBeFalsy();
  await page.locator('#card tr.totrow.grand').scrollIntoViewIfNeeded();
  await shot(page, 'card-tot-rows');
});

test('Card shows the 1st 9, 2nd 9, and Tot rows with the right totals', async ({ page }) => {
  for (const n of [3, 4, 5]) {
    await page.evaluate((n) => {
      const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
      const names = ['TL', 'NG', 'AC', 'DK', 'JL'];
      currentCourse = 'Wood Ranch';
      players = names.slice(0, n).map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: false }));
      holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
      holeScores = holePlayers.map(() => pars.slice());
      holeMarks = holePlayers.map(() => freshMarks());
      amounts = { 'TL vs NG': { on: true, first: 10, second: 10, overall: 10, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: {}, offers: [], mp18: false, mp: 0 } };
      roundStop = null;
      holeNo = 0;
      startAt = 0;
      playedThru = 17;
      ninesPlayed = null;
      roundId = 'nines-' + n;
      cardPick = 'all';
      syncPlayedNines();
      showScreen('card');
      drawHole();
    }, n);
    await page.locator('#card tr.totrow.grand').evaluate(el => {
      const bar = document.getElementById('tabbar').getBoundingClientRect().height;
      const top = el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + bar + 12;
      window.scrollTo(0, Math.max(0, top));
    });
    const read = await page.evaluate(() => {
      const size = el => parseFloat(getComputedStyle(el).fontSize);
      return [...document.querySelectorAll('#card tr.totrow')].map(row => {
        const r = row.getBoundingClientRect();
        const hit = document.elementFromPoint(Math.min(window.innerWidth - 8, r.left + r.width / 2), r.top + r.height / 2);
        const nums = [...row.querySelectorAll('td.tot')].filter(td => !td.classList.contains('nine-lab') && !td.classList.contains('hgap'));
        return {
          label: row.querySelector('.nine-lab').innerText.replace(/\s+/g, ' ').trim(),
          nums: nums.map(td => td.innerText.trim()),
          size: size(nums[nums.length - 1]),
          labSize: size(row.querySelector('.nine-lab')),
          shown: r.top >= 0 && r.bottom <= window.innerHeight && hit && hit.closest('tr') === row
        };
      });
    });
    expect(read.map(row => row.label)).toEqual(['1st 9', '2nd 9', 'Tot']);
    expect(read[0].nums).toEqual(Array(n + 1).fill('36'));
    expect(read[1].nums).toEqual(Array(n + 1).fill('36'));
    expect(read[2].nums).toEqual(Array(n + 1).fill('72'));
    expect(read[0].size).toBe(read[1].size);
    expect(read[2].size).toBe(read[0].size);
    expect(read[0].labSize).toBeLessThan(read[0].size);
    expect(read[2].labSize).toBe(read[0].labSize);
    expect(read.every(row => row.shown)).toBe(true);
    if (n === 5) await shot(page, 'card-nines-tot');
  }
});

test('All Pars fills only blank scores, including a different tee par', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    courses['Wood Ranch'].parByTee = {
      Blue: pars.slice(),
      Red: pars.map((p, i) => i === 4 ? 5 : p)
    };
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Red', hcp: '0', box: false },
      { name: 'Amy Chen', initials: 'AC', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: p.tee, hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.map(() => null));
    holeScores[0][4] = 6;
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs NS': { on: true, first: 0, second: 0, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, NS: 0, AC: 0 }, offers: [], mp18: false, mp: 0 } };
    roundStop = null;
    holeNo = 4;
    startAt = 4;
    playedThru = 0;
    ninesPlayed = null;
    roundId = 'par-rest';
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  await expect(page.locator('#parRest')).toHaveText('All Pars');
  await expect(page.locator('#holeTitle')).toContainText('Hole 5');
  await shot(page, 'score-all-pars');
  await page.locator('#parRest').click();
  const filled = await page.evaluate(() => holeScores.map(row => row[4]));
  expect(filled).toEqual([6, 5, 4]);
  await page.evaluate(() => undoScore());
  const undone = await page.evaluate(() => holeScores.map(row => row[4]));
  expect(undone).toEqual([6, null, null]);
  await page.evaluate(() => { delete courses['Wood Ranch'].parByTee; });
});

test('a new round dates itself today and a saved round keeps its date', async ({ page }) => {
  await page.evaluate(() => {
    bettingSetups = [normalizeSetup({ id: 'day', name: 'Day', first: 7, second: 7, overall: 7, junk: 3 })];
    lastUsedSetupId = 'day';
    selectedSetupId = 'day';
    saveBettingSetups();
    roundDate = '2019-01-01';
    const input = document.getElementById('roundDate');
    if (input) input.value = '2019-01-01';
    persistSetup();
  });
  await page.locator('#newRound').click();
  await page.locator('#newRoundYes').click();
  const today = await page.evaluate(() => localDateStr());
  await expect(page.locator('#roundDate')).toHaveValue(today);
  await expect(page.locator('#dFirst')).toHaveValue('7');
  await page.locator('#roundDate').fill('2024-07-04');
  await page.locator('#roundDate').blur();
  expect(await page.evaluate(() => roundDate)).toBe('2024-07-04');
  await page.evaluate(() => {
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => Array(18).fill(null));
    holeMarks = holePlayers.map(() => freshMarks());
    roundDate = '2024-06-01';
    document.getElementById('roundDate').value = '2024-06-01';
    roundId = 'dated';
    startAt = 0;
    syncPlayedNines();
    saveCard();
    persistSetup();
  });
  await page.reload();
  await page.waitForSelector('#resume');
  expect(await page.evaluate(() => roundDate)).toBe('2024-06-01');
  await page.locator('#resume').click();
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await expect(page.locator('#roundDate')).toHaveValue('2024-06-01');
});

test('a fresh round leaves every match Off, and All Matches is an explicit tap', async ({ page }) => {
  await page.locator('#newRound').click();
  await page.locator('#newRoundYes').click();
  await page.evaluate(() => {
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '5', box: false },
      { name: 'Wes T', initials: 'WT', tee: 'Blue', hcp: '5', box: false }
    ];
    amounts = {};
    draw();
  });
  expect(await page.evaluate(() => amounts['TL vs WT'].on)).toBe(false);
  await expect(page.locator('.matchcard button[data-bet]')).toHaveText('Match Off');
  await page.evaluate(() => {
    players.push(
      { id: 'GS', name: 'Gina Smith', initials: 'GS', tee: 'Blue', hcp: '8', box: false },
      { id: 'LB', name: 'Lee Brown', initials: 'LB', tee: 'Blue', hcp: '10', box: false }
    );
    players[0].box = true;
    players[1].box = true;
    draw();
  });
  const flags = await page.evaluate(() => {
    const m = matchNames();
    return m.team.concat(m.side).map(name => !!(amounts[name] && amounts[name].on));
  });
  expect(flags.length).toBeGreaterThan(1);
  expect(flags.every(on => on === false)).toBe(true);
  await page.evaluate(() => startHole());
  expect(await page.evaluate(() => Object.keys(amounts).some(name => amounts[name] && amounts[name].on))).toBe(false);
  await page.evaluate(() => showScreen('setup'));
  await page.locator('#apply').click();
  const after = await page.evaluate(() => {
    const m = matchNames();
    const names = m.team.concat(m.side);
    return {
      anyOn: names.some(name => amounts[name] && amounts[name].on),
      first: names.every(name => amounts[name] && amounts[name].first === Number(document.getElementById('dFirst').value))
    };
  });
  expect(after.anyOn).toBe(false);
  expect(after.first).toBe(true);
});

test('only a tapped team match is charged after a Goldberg setup', async ({ page }) => {
  await page.evaluate(() => {
    showScreen('setup');
    ['dFirst', 'dSecond', 'dOverall', 'dPressF', 'dPressB'].forEach(id => { document.getElementById(id).value = '5'; });
    document.getElementById('dJunk').value = '2';
    addSetupFromForm('Goldberg 5', '');
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '5', box: false },
      { name: 'Wes T', initials: 'WT', tee: 'Blue', hcp: '5', box: false }
    ];
    amounts = {};
    draw();
  });
  expect(await page.evaluate(() => amounts['TL vs WT'].on)).toBe(false);
  await page.evaluate(() => {
    players.push(
      { id: 'GS', name: 'Gina Smith', initials: 'GS', tee: 'Blue', hcp: '8', box: false },
      { id: 'LB', name: 'Lee Brown', initials: 'LB', tee: 'Blue', hcp: '10', box: false },
      { id: 'EE', name: 'Player E', initials: 'EE', tee: 'Blue', hcp: '0', box: false }
    );
    players[0].box = true;
    players[1].box = true;
    draw();
    pickSetup(bettingSetups.find(s => s.name === 'Goldberg 5').id);
  });
  const ons = await page.evaluate(() => {
    const m = matchNames();
    return m.team.concat(m.side).filter(name => amounts[name] && amounts[name].on);
  });
  expect(ons).toEqual([]);
  await expect(page.locator('.matchcard[data-match="TL vs WT"] button[data-bet]')).toHaveText('Match Off');
  await expect(page.locator('.matchcard[data-match="TL vs WT"] .hint')).toHaveText('');
  const emptyPills = await page.locator('#bets .hint, #bets .povline, #bets [data-match-tag]').evaluateAll(els => els.filter(el => !el.textContent.trim()).map(el => el.getClientRects().length));
  expect(emptyPills.length).toBeGreaterThan(0);
  expect(emptyPills.every(n => n === 0)).toBe(true);
  const team = 'Box (TL+WT) vs GS+LB';
  await page.locator('.matchcard').filter({ hasText: team.replace(' vs ', ' v ') }).locator('button[data-bet]').click();
  await expect(page.locator('.matchcard[data-match="TL vs WT"] button[data-bet]')).toHaveText('Match Off');
  await page.locator('.matchcard').first().evaluate(el => {
    const y = el.getBoundingClientRect().top + window.scrollY - 64;
    window.scrollTo(0, Math.max(0, y));
  });
  await shot(page, 'setup-matches-off');
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: p.hcp, box: !!p.box }));
    holeScores = [pars.slice(), pars.map(p => p + 1), pars.slice(), pars.slice(), pars.slice()];
    holeMarks = holePlayers.map(() => freshMarks());
    holeNo = 0;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    roundStop = null;
    roundId = 'goldberg';
    syncPlayedNines();
    showScreen('settle');
    settle();
  });
  await expect(page.locator('.settle-match')).toHaveCount(1);
  await expect(page.locator('.settle-match')).toContainText(team.replace(' vs ', ' v '));
  await expect(page.locator('#settle')).not.toContainText('TL vs WT');
  await expect(page.locator('.whyline')).not.toContainText('TL pay WT');
  await expect(page.locator('.whyline')).not.toContainText('WT pay TL');
  await page.locator('button[data-settle-view="match"]').click();
  await expect(page.locator('.settle-pot')).toBeHidden();
  await expect(page.locator('.settle-match')).toBeVisible();
  await page.locator('button[data-settle-view="both"]').click();
  await expect(page.locator('.settle-pot')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'settle-match-sections');
});

test('a round with nothing On is scores only', async ({ page }) => {
  await page.evaluate(() => {
    const pars = [4, 5, 3, 4, 4, 5, 3, 4, 4, 4, 4, 4, 3, 4, 5, 4, 3, 5];
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    amounts = {};
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.map(p => p - 1), pars.slice()];
    holeMarks = holePlayers.map(() => freshMarks());
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    roundId = 'scores-only';
    syncPlayedNines();
    draw();
    startHole();
  });
  expect(await page.evaluate(() => amounts['TL vs NS'].on)).toBe(false);
  await expect(page.locator('#scores .score').first()).toBeVisible();
  await page.evaluate(() => { showScreen('card'); drawHole(); });
  await expect(page.locator('#card')).toContainText('TL');
  await expect(page.locator('#card .mcell')).toHaveCount(0);
  await page.evaluate(() => { showScreen('standing'); drawHole(); });
  await expect(page.locator('#cardStanding')).toContainText('No matches on');
  await page.evaluate(() => { showScreen('settle'); settle(); });
  await expect(page.locator('.settle-math')).toContainText('No money owed');
  await expect(page.locator('.settle-why')).toContainText('No matches on');
  await expect(page.locator('.settle-match')).toHaveCount(0);
  await expect(page.locator('.settle-pot')).toContainText('Even');
  const sum = await page.evaluate(() => {
    const roll = lastSettle.roll;
    return Math.round(Object.keys(roll).reduce((n, id) => n + roll[id], 0) * 100) / 100;
  });
  expect(sum).toBe(0);
});

test('Junk grid counts carried Greenie/KP the same way Settle does', async ({ page }) => {
  const setup = (tlWinsLast) => page.evaluate((tlWinsLast) => {
    const pars = courses['Wood Ranch'].par.slice();
    const ids = ['TL', 'GS', 'SC', 'LB', 'AM'];
    const names = ['Topper Larsen', 'Gina Smith', 'Sam Chen', 'Lee Brown', 'Amy Moore'];
    currentCourse = 'Wood Ranch';
    players = ids.map((id, i) => ({ id: id, name: names[i], initials: id, tee: 'Blue', hcp: '0', box: id === 'TL' || id === 'GS' }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    holeMarks[1][2].KP = 1;
    if (tlWinsLast) holeMarks[0][16].KP = 1;
    const player = {};
    ids.forEach(id => { player[id] = 3; });
    amounts = {
      'Box (TL+GS) vs SC+LB': { on: true, first: 0, second: 0, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: player, offers: [], mp18: false, mp: 0 }
    };
    junkTypes.greenie.on = true;
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    roundId = 'kp-carry';
    syncPlayedNines();
    showScreen('junk');
    drawHole();
    const box = ['TL', 'GS', 'SC', 'LB'];
    const counts = kpForMatch(box);
    const cell = id => {
      const row = document.querySelector('#junkSummary [data-junk-player="' + id + '"] .jtot');
      return row ? row.textContent : '';
    };
    const bet = amountFor('Box (TL+GS) vs SC+LB');
    return {
      tl: cell('TL'),
      gs: cell('GS'),
      counts: counts,
      settleTl: (counts.TL || 0) * typeStake('greenie', bet, 'TL'),
      detail: junkHoleItems(0, box).join(', ')
    };
  }, tlWinsLast);

  const carried = await setup(true);
  expect(carried.counts.TL).toBe(3);
  expect(carried.counts.GS).toBe(1);
  expect(carried.settleTl).toBe(9);
  expect(carried.tl).toBe('+$9');
  expect(carried.gs).toBe('+$3');
  expect(carried.detail).toContain('17 Greenie/KP ×3');
  await page.locator('#junkSummary').scrollIntoViewIfNeeded();
  await shot(page, 'junk-kp-after');

  const died = await setup(false);
  expect(died.counts.TL).toBe(0);
  expect(died.counts.GS).toBe(1);
  expect(died.settleTl).toBe(0);
  expect(died.tl).toBe('$0');
  expect(died.gs).toBe('+$3');
  expect(died.detail).not.toContain('Greenie/KP');
});

test('All Matches copies setup values, stays Off, and is green only while they match', async ({ page }) => {
  await page.evaluate(() => {
    showScreen('setup');
    document.getElementById('dFirst').value = '5';
    document.getElementById('dSecond').value = '5';
    document.getElementById('dOverall').value = '5';
    document.getElementById('dPressF').value = '4';
    document.getElementById('dPressB').value = '4';
    document.getElementById('dDown').value = '2';
    document.getElementById('dJunk').value = '3';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    amounts = { 'TL vs NS': { on: false, first: 0, second: 0, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 1, pressMode: 'auto', autoPress: true, player: { TL: 0, NS: 0 }, offers: [] } };
    draw();
  });
  const apply = page.locator('#apply');
  await expect(apply).not.toHaveClass(/\bon\b/);
  await apply.click();
  await expect(page.locator('.matchcard button[data-bet]')).toHaveText('Match Off');
  await expect(page.locator('#status')).toContainText('Matches stay as they are');
  await expect(page.locator('#bets input[data-f="first"]')).toHaveValue('5');
  await expect(page.locator('#bets input[data-f="pressDown"]')).toHaveValue('2');
  await expect(apply).toHaveClass(/\bon\b/);
  expect(await apply.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(31, 107, 69)');
  await apply.scrollIntoViewIfNeeded();
  await shot(page, 'all-matches-copied');
  await page.locator('#bets input[data-f="first"]').fill('9');
  await page.locator('#bets input[data-f="first"]').dispatchEvent('input');
  await expect(apply).not.toHaveClass(/\bon\b/);
});

test('every box match gets the setup Down of 2', async ({ page }) => {
  await page.evaluate(() => {
    showScreen('setup');
    currentCourse = 'Wood Ranch';
    ['dFirst', 'dSecond', 'dOverall', 'dPressF', 'dPressB'].forEach(id => { document.getElementById(id).value = '5'; });
    document.getElementById('dDown').value = '2';
    document.getElementById('dJunk').value = '3';
    const s = addSetupFromForm('Five down', '');
    players = ['TL', 'NG', 'AC', 'DK', 'JL'].map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: id === 'TL' || id === 'NG' }));
    amounts = {};
    draw();
    pickSetup(s.id);
    amounts[matchNames().team[0]].pressDown = 1;
    players.forEach(p => { p.box = false; });
    draw();
  });
  await page.locator('#apply').click();
  await page.evaluate(() => {
    players[0].box = true;
    players[1].box = true;
    draw();
  });
  let downs = await page.evaluate(() => matchNames().team.map(n => amounts[n].pressDown));
  expect(downs.length).toBe(3);
  expect(downs.every(n => n === 2)).toBe(true);
  await page.evaluate(() => {
    players.forEach(p => { p.box = false; });
    players[2].box = true;
    players[3].box = true;
    draw();
  });
  downs = await page.evaluate(() => matchNames().team.map(n => amounts[n].pressDown));
  expect(downs.length).toBeGreaterThan(0);
  expect(downs.every(n => n === 2)).toBe(true);
  await page.evaluate(() => { amounts[matchNames().team[1]].pressDown = 1; draw(); });
  await page.locator('#apply').click();
  downs = await page.evaluate(() => matchNames().team.map(n => amounts[n].pressDown));
  expect(downs.every(n => n === 2)).toBe(true);
  const ons = await page.evaluate(() => matchNames().team.some(n => amounts[n].on));
  expect(ons).toBe(false);
  const card = page.locator('#bets .matchcard').nth(1);
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator('input[data-f="pressDown"]')).toHaveValue('2');
  await shot(page, 'box-down-two');
});

test('Next hole on the last hole opens the Card', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs NS': { on: true, first: 0, second: 0, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, NS: 0 }, offers: [] } };
    roundStop = null;
    startAt = 0;
    holeNo = 16;
    playedThru = 17;
    ninesPlayed = null;
    roundId = 'next-card';
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  await page.locator('#post').click();
  await expect(page.locator('#holeTitle')).toContainText('Hole 18');
  await page.locator('#scores .score').first().click();
  await expect(page.locator('#holeTitle')).toBeVisible();
  await expect(page.locator('#post')).toHaveText('Finish');
  await page.locator('#post').click();
  await expect(page.locator('#screenTitle')).toHaveText('Settle');
  await expect(page.locator('#settle')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'next-hole-card');
  await page.evaluate(() => {
    startAt = 4;
    holeNo = 4;
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  await expect(page.locator('#holeTitle')).toContainText('Hole 5');
  await page.locator('#post').click();
  await expect(page.locator('#holeTitle')).toContainText('Hole 6');
  await page.evaluate(() => { holeNo = 3; drawHole(); });
  await expect(page.locator('#holeTitle')).toContainText('Hole 4');
  await expect(page.locator('#post')).toHaveText('Finish');
  await page.locator('#post').click();
  await expect(page.locator('#screenTitle')).toHaveText('Settle');
  await page.evaluate(() => { startAt = 9; holeNo = 8; syncPlayedNines(); showScreen('score'); drawHole(); });
  await expect(page.locator('#holeTitle')).toContainText('Hole 9');
  await expect(page.locator('#post')).toHaveText('Finish');
});

test('clear money history keeps scores and a later round counts', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    localStorage.setItem('golf-players', JSON.stringify([
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', hcp: '6', tee: 'Blue', used: Date.now(), uses: 4, net: -50 }
    ]));
    localStorage.setItem('golf-setups', JSON.stringify({
      list: [normalizeSetup({ id: 'g', name: 'Goldberg 5', first: 5, second: 5, overall: 5, junk: 2 })],
      lastUsedId: 'g',
      selectedId: 'g'
    }));
    localStorage.setItem('golf-rounds', JSON.stringify([{
      id: 'old-money',
      auto: false,
      course: 'Wood Ranch',
      when: '2026-06-01T12:00:00',
      savedAt: '2026-06-01T18:00:00.000Z',
      name: 'June money',
      players: [
        { id: 'TL', name: 'Topper Larsen', tee: 'Blue', hcp: '6', box: false },
        { id: 'WT', name: 'Wes T', tee: 'Blue', hcp: '8', box: false }
      ],
      scores: [pars.slice(), pars.map(p => p + 1)],
      marks: [[], []],
      amounts: { 'TL vs WT': { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, WT: 0 }, offers: [] } },
      nets: { 'Topper Larsen': -122, 'Wes T': 122 },
      ownerNet: '−$122',
      hole: 0,
      startAt: 0,
      playedThru: 17
    }]));
    loadBettingSetups();
    drawSaved();
    showScreen('setup');
    drawSavedPlayers();
  });
  await expect(page.locator('#playerList .phcp').first()).toContainText('−$122');
  await page.evaluate(() => showScreen('gate'));
  await expect(page.locator('#runningMoney')).toBeEmpty();
  await expect(page.locator('#yearTotals')).toContainText('−$122');
  await expect(page.locator('.rnet')).toContainText('−$122');
  await page.locator('#clearMoney').click();
  await expect(page.locator('#clearMoneyAsk')).toBeVisible();
  await page.locator('#clearMoneyAsk').scrollIntoViewIfNeeded();
  await shot(page, 'clear-money-confirm');
  await page.locator('#clearMoneyYes').click();
  await expect(page.locator('#runningMoney')).toBeEmpty();
  const kept = await page.evaluate(() => {
    const round = JSON.parse(localStorage.getItem('golf-rounds'))[0];
    const book = JSON.parse(localStorage.getItem('golf-players'))[0];
    const setups = JSON.parse(localStorage.getItem('golf-setups'));
    return {
      score: round.scores[0][0],
      other: round.scores[1][0],
      nets: round.nets,
      owner: round.ownerNet,
      bookNet: book.net,
      setup: setups.list[0].name,
      start: localStorage.getItem('golf-money-start')
    };
  });
  expect(kept.score).toBe(4);
  expect(kept.other).toBe(5);
  expect(kept.nets).toBeUndefined();
  expect(kept.owner).toBeUndefined();
  expect(kept.bookNet).toBeUndefined();
  expect(kept.setup).toBe('Goldberg 5');
  expect(kept.start).toBeTruthy();
  await page.evaluate(() => { showScreen('setup'); drawSavedPlayers(); });
  await expect(page.locator('#playerList .phcp').first()).toContainText('6');
  await expect(page.locator('#playerList .phcp').first()).not.toContainText('$');
  await page.locator('#playerList').scrollIntoViewIfNeeded();
  await shot(page, 'recent-after-clear');
  await page.evaluate(() => {
    const round = {
      id: 'after-clear',
      auto: false,
      course: 'Wood Ranch',
      when: localDateStr() + 'T12:00:00',
      savedAt: new Date().toISOString(),
      players: [{ id: 'TL', name: 'Topper Larsen', tee: 'Blue', hcp: '6', box: false }],
      scores: [courses['Wood Ranch'].par.slice()],
      nets: { 'Topper Larsen': 15 },
      ownerNet: '+$15'
    };
    const list = roundArchive();
    list.unshift(round);
    saveRoundArchive(list);
    rememberYearRound(round);
    showScreen('gate');
    drawSaved();
  });
  await expect(page.locator('#runningMoney')).toBeEmpty();
  await expect(page.locator('#yearTotals')).toContainText('+$15');
  await expect(page.locator('#yearTotals')).not.toContainText('122');
  const reopened = await page.evaluate(() => roundArchive().find(r => r.id === 'old-money').scores[1][0]);
  expect(reopened).toBe(5);
});

test('yearly totals keep a past year after rollover and after the archive drops a round', async ({ page }) => {
  await page.evaluate(() => {
    golfClock = '2026-11-21T15:00:00';
    const rounds = [{
      id: 'y2026',
      auto: false,
      when: '2026-08-01T12:00:00',
      savedAt: '2026-08-01T18:00:00.000Z',
      course: 'Wood Ranch',
      players: [{ id: 'TL', name: 'Topper Larsen' }],
      scores: [[4]],
      nets: { 'Topper Larsen': 40 }
    }];
    for (let i = 0; i < 20; i++) {
      rounds.push({
        id: 'y2025-' + i,
        auto: false,
        when: '2025-05-02T12:00:00',
        savedAt: '2025-05-02T18:00:00.000Z',
        course: 'Wood Ranch',
        players: [{ id: 'TL', name: 'Topper Larsen' }],
        scores: [[4]],
        nets: { 'Topper Larsen': -1 }
      });
    }
    localStorage.setItem('golf-rounds', JSON.stringify(rounds));
    syncYearTotalsFromArchive();
    saveRoundArchive(rounds.slice(0, 20));
    drawSaved();
  });
  await expect(page.locator('#runningMoney')).toBeEmpty();
  await expect(page.locator('#yearTotals [data-year="2026"]')).toContainText('+$40');
  await expect(page.locator('#yearTotals [data-year="2025"]')).toContainText('−$20');
  await page.evaluate(() => { golfClock = '2027-01-02T15:00:00'; drawSaved(); });
  await expect(page.locator('#runningMoney')).toBeEmpty();
  await expect(page.locator('#yearTotals [data-year="2026"]')).toContainText('+$40');
  await expect(page.locator('#yearTotals [data-year="2025"]')).toContainText('−$20');
  expect(await page.evaluate(() => roundArchive().filter(r => String(r.id).indexOf('y2025-') === 0).length)).toBe(19);
  await page.locator('#yearTotals').scrollIntoViewIfNeeded();
  await shot(page, 'yearly-totals');
});

test('Setup buttons, start hole, and the scoring row', async ({ page }) => {
  await page.evaluate(() => showScreen('setup'));
  const grid = page.locator('#amtActions');
  await grid.scrollIntoViewIfNeeded();
  const plain = await grid.locator('button:visible').evaluateAll(els => els.map(el => {
    const r = el.getBoundingClientRect();
    return { id: el.id, top: Math.round(r.top), h: Math.round(r.height) };
  }));
  expect(plain.map(b => b.id)).toEqual(['dPressMode', 'apply', 'noMoney']);
  expect(plain.every(b => b.h === 44)).toBeTruthy();
  expect(plain[0].top).toBe(plain[1].top);
  expect(plain[1].top).toBe(plain[2].top);
  await expect(page.locator('#dPressMode')).toHaveText('Auto Press');
  await expect(page.locator('#dPressMode')).toHaveClass(/\bon\b/);
  await shot(page, 'setup-actions');
  await page.evaluate(() => {
    document.getElementById('dFirst').value = '5';
    const s = addSetupFromForm('Batch', '');
    pickSetup(s.id);
    document.getElementById('dFirst').value = '7';
    document.getElementById('dFirst').dispatchEvent(new Event('input', { bubbles: true }));
  });
  const full = await grid.locator('button:visible').evaluateAll(els => els.map(el => el.id));
  expect(full).toContain('setupUpdate');
  expect(full).toContain('setupSaveAs2');
  expect(full).toHaveLength(5);
  await grid.scrollIntoViewIfNeeded();
  await shot(page, 'setup-actions-six');
  const start = await page.locator('#startHole').evaluate(el => Math.round(el.getBoundingClientRect().height));
  expect(start).toBeGreaterThanOrEqual(50);
  await expect(page.locator('#screen-setup')).not.toContainText('Any hole');
  await page.locator('.start-row').scrollIntoViewIfNeeded();
  await shot(page, 'start-and-date');
  await page.evaluate(() => {
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'NS', name: 'Ned S', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    draw();
    startHole();
    holeScores[0][0] = 4;
    drawHole();
    showScreen('setup');
  });
  const even = await page.locator('#bets .matchcard').first().evaluate(card => {
    const width = els => {
      const rows = new Map();
      els.forEach(el => {
        const r = el.getBoundingClientRect();
        const key = Math.round(r.top);
        if (!rows.has(key)) rows.set(key, []);
        rows.get(key).push(Math.round(r.width));
      });
      return [...rows.values()].every(ws => ws.length && Math.max(...ws) - Math.min(...ws) <= 1);
    };
    return {
      bets: width([...card.querySelectorAll('.brow .b')]),
      tools: width([...card.querySelectorAll('.matchtools > *')])
    };
  });
  expect(even.bets).toBeTruthy();
  expect(even.tools).toBeTruthy();
  await page.evaluate(() => { window.confirm = () => { window.__clearAsked = true; return false; }; });
  await page.locator('#clearAll').click();
  await expect(page.locator('#clearAll')).toHaveText('Clear all scores? Tap again');
  await expect(page.locator('#clearAll')).toHaveClass(/armed/);
  expect(await page.evaluate(() => holeScores[0][0])).toBe(4);
  expect(await page.evaluate(() => window.__clearAsked || false)).toBe(false);
  await page.locator('.setup-go').scrollIntoViewIfNeeded();
  await shot(page, 'clear-armed');
  await page.locator('#clearAll').click();
  expect(await page.evaluate(() => holeScores[0][0] == null)).toBeTruthy();
  await expect(page.locator('#clearAll')).toHaveText('Clear all scores');
  await page.evaluate(() => { holeScores[0][0] = 5; drawHole(); });
  await page.locator('#clearAll').click();
  await page.waitForTimeout(4200);
  await expect(page.locator('#clearAll')).toHaveText('Clear all scores');
  await expect(page.locator('#clearAll')).not.toHaveClass(/armed/);
  expect(await page.evaluate(() => holeScores[0][0])).toBe(5);
  await page.locator('.setup-go').scrollIntoViewIfNeeded();
  await shot(page, 'setup-go');
});

test('press limit defaults to no limit and one button cycles the mode', async ({ page }) => {
  await page.evaluate(() => {
    players = [
      { name: 'Alex', initials: 'AB', tee: 'Blue', hcp: '0', box: false },
      { name: 'Chris', initials: 'CD', tee: 'Blue', hcp: '0', box: false }
    ];
    draw();
    showScreen('setup');
  });
  const card = page.locator('#bets .matchcard').first();
  const mode = card.locator('button[data-press-setup]');
  await expect(mode).toHaveCount(1);
  await expect(mode).toHaveText('Auto Press On');
  await expect(mode).toHaveClass(/\bon\b/);
  await expect(card.locator('select[data-cap], button[data-turn]')).toHaveCount(0);
  await mode.click();
  await expect(page.locator('#pressSetupSheet')).toBeVisible();
  await expect(page.locator('#pressSetupCap')).toHaveValue('');
  await page.locator('[data-press-pick="manual"]').click();
  await page.locator('#pressSetupDone').click();
  await expect(mode).toHaveText('Set Presses');
  await mode.click();
  await page.locator('[data-press-pick="off"]').click();
  await page.locator('#pressSetupDone').click();
  await expect(mode).toHaveText('Set Presses');
  await expect(mode).toHaveClass(/press-off/);
  const sameRow = await page.evaluate(() => {
    const start = document.getElementById('startHole').getBoundingClientRect();
    const date = document.getElementById('roundDate').getBoundingClientRect();
    return Math.abs(start.top - date.top) < 12;
  });
  expect(sameRow).toBeTruthy();
  await expect(page.locator('#setupHome, #toGate')).toHaveCount(0);
  await expect(page.locator('#screen-setup')).not.toContainText('Saved rounds');
  await expect(page.locator('#screen-gate h2', { hasText: 'Saved rounds' })).toHaveCount(1);
  expect(await page.evaluate(() => normalizeSetup({ name: 'Plain', first: 10, second: 10, overall: 10 }).maxPresses)).toBeNull();
  const added = await page.evaluate(() => {
    const name = 'AB vs CD';
    amounts[name].on = true;
    amounts[name].pressMode = 'manual';
    amounts[name].autoPress = false;
    amounts[name].press = 5;
    amounts[name].pressFront = 5;
    amounts[name].pressBack = 5;
    delete amounts[name].maxPresses;
    holeScores = [freshScores(), freshScores()];
    holeScores[0][0] = 4;
    holeScores[1][0] = 5;
    holeNo = 1;
    showScreen('score');
    drawHole();
    const ok = [];
    for (let h = 2; h <= 6; h++) ok.push(addManualPress(name, 'b', h));
    drawHole();
    return { ok, cap: pressCap(amounts[name]), used: pressesUsed(name, 2) };
  });
  expect(added.cap).toBeNull();
  expect(added.ok).toEqual([true, true, true, true, true]);
  expect(added.used).toBe(5);
  const blocked = await page.evaluate(() => {
    amounts['AB vs CD'].offers = [];
    amounts['AB vs CD'].maxPresses = 1;
    drawHole();
    return { first: addManualPress('AB vs CD', 'b', 2), second: addManualPress('AB vs CD', 'b', 3) };
  });
  expect(blocked.first).toBe(true);
  expect(blocked.second).toBe(false);
});

test('Junk rows expand one player and keep the carried greenie total', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    const ids = ['TL', 'GS', 'SC', 'LB', 'AM'];
    const names = ['Topper Larsen', 'Gina Smith', 'Sam Chen', 'Lee Brown', 'Amy Moore'];
    currentCourse = 'Wood Ranch';
    players = ids.map((id, i) => ({ id: id, name: names[i], initials: id, tee: 'Blue', hcp: '0', box: id === 'TL' || id === 'GS' }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    holeMarks[1][2].KP = 1;
    holeMarks[0][16].KP = 1;
    const player = {};
    ids.forEach(id => { player[id] = 3; });
    amounts = {
      'Box (TL+GS) vs SC+LB': { on: true, first: 0, second: 0, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: player, offers: [], mp18: false, mp: 0 }
    };
    junkTypes.greenie.on = true;
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    junkOpenPlayer = '';
    syncPlayedNines();
    showScreen('junk');
    drawHole();
  });
  await expect(page.locator('#junkSummary button[data-junk-player="TL"] .jtot')).toHaveText('+$9');
  await page.locator('#junkSummary button[data-junk-player="TL"]').click();
  await expect(page.locator('#junkSummary .jplayer.open')).toHaveCount(1);
  await expect(page.locator('#junkSummary .jtholes')).toContainText('17 ×3');
  await page.locator('#junkSummary').scrollIntoViewIfNeeded();
  await shot(page, 'junk-rows');
  await page.locator('#junkSummary button[data-junk-player="GS"]').click();
  await expect(page.locator('#junkSummary .jplayer.open')).toHaveCount(1);
  await expect(page.locator('#junkSummary .jplayer.open button')).toHaveAttribute('data-junk-player', 'GS');
});

test('Card picker outlines each side and grays the rest', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'TL', name: 'Topper Larsen', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { id: 'GS', name: 'Gina Smith', initials: 'GS', tee: 'Blue', hcp: '0', box: false },
      { id: 'LB', name: 'Lee Brown', initials: 'LB', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = {
      'TL vs GS': { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, GS: 0, LB: 0 }, offers: [] },
      'TL vs LB': { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, GS: 0, LB: 0 }, offers: [] },
      'GS vs LB': { on: false, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 0, GS: 0, LB: 0 }, offers: [] }
    };
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 8;
    ninesPlayed = null;
    cardPick = 'all';
    cardMatchName = '';
    syncPlayedNines();
    showScreen('card');
    drawHole();
  });
  await expect(page.locator('#matchPick button[data-pick]').evaluateAll(els => els.map(el => el.dataset.pick))).resolves.toEqual(['all']);
  await page.locator('#matchPick button[data-match="TL vs GS"]').click();
  await expect(page.locator('#matchPick button[data-match="TL vs GS"]')).toHaveClass(/on/);
  const picked = await page.locator('#matchPick button[data-match="TL vs GS"]').evaluate(el => getComputedStyle(el).backgroundColor);
  expect(picked).toBe('rgb(31, 107, 69)');
  await expect(page.locator('#matchPick .pick-ref')).toHaveText('TL');
  await expect(page.locator('#matchPick button[data-match="TL vs GS"]')).toHaveText('v GS');
  expect(await page.evaluate(() => cardMatchName)).toBe('TL vs GS');
  const cols = await page.locator('#card table.scorecard').first().locator('th.who').evaluateAll(els => els.map(el => ({
    id: el.textContent.trim().slice(0, 2),
    dim: el.classList.contains('dim'),
    side: el.classList.contains('side'),
    fill: getComputedStyle(el).backgroundColor,
    shadow: el.getAttribute('style') || ''
  })));
  const tl = cols.find(c => c.id === 'TL');
  const gs = cols.find(c => c.id === 'GS');
  const lb = cols.find(c => c.id === 'LB');
  expect(tl.side).toBeTruthy();
  expect(gs.side).toBeTruthy();
  expect(lb.dim).toBeTruthy();
  expect(tl.shadow).toContain('1c2b22');
  expect(gs.shadow).toContain('1c2b22');
  expect(tl.fill).not.toBe('rgb(31, 107, 69)');
  expect(gs.fill).not.toBe('rgb(31, 107, 69)');
  await page.locator('#matchPick').scrollIntoViewIfNeeded();
  await shot(page, 'card-match-boxes');
});

test('Saved rounds keep Delete, Export, and Rename on one row', async ({ page }) => {
  await page.evaluate(() => {
    localStorage.setItem('golf-rounds', JSON.stringify([{
      id: 'saved-ui',
      auto: false,
      course: 'Wood Ranch',
      when: '2026-11-25T12:00:00',
      savedAt: '2026-11-25T18:00:00.000Z',
      name: '',
      players: [
        { id: 'TL', name: 'Topper Larsen', tee: 'Blue', hcp: '0', box: false },
        { id: 'GS', name: 'Gina Smith', tee: 'Blue', hcp: '0', box: false }
      ],
      scores: [[4], [5]],
      nets: { 'Topper Larsen': 10 }
    }]));
    showScreen('gate');
    drawSaved();
  });
  await expect(page.locator('.round-item .title')).toContainText('2026-11-25 · Wood Ranch · TL GS');
  const tops = await page.locator('.round-tools button').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().top)));
  expect(new Set(tops).size).toBe(1);
  const width = await page.locator('.round-tools').first().evaluate(el => el.getBoundingClientRect().width);
  expect(width).toBeLessThanOrEqual(390);
  await page.locator('.round-tools').scrollIntoViewIfNeeded();
  await shot(page, 'saved-round-tools');
  await page.locator('[data-rename]').click();
  await page.locator('.round-item input').fill('Saturday Nassau');
  await page.locator('.round-item input').press('Enter');
  await expect(page.locator('.round-item .title')).toHaveText('Saturday Nassau');
  await page.evaluate(() => { window.confirm = () => false; });
  await page.locator('[data-del]').click();
  await expect(page.locator('.round-item')).toHaveCount(1);
  await page.evaluate(() => { window.confirm = (msg) => { window.__del = msg; return true; }; });
  await page.locator('[data-del]').click();
  expect(await page.evaluate(() => window.__del || '')).toContain('Delete');
  await expect(page.locator('.round-item')).toHaveCount(0);
});

test('The score name uses a short date and the autosave line is a chip', async ({ page }) => {
  await page.evaluate(() => {
    currentCourse = 'Wood Ranch';
    roundDate = '2026-11-25';
    const date = document.getElementById('roundDate');
    if (date) date.value = roundDate;
    roundName = '';
    players = ['TL', 'GS', 'LB', 'AM', 'SC'].map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: false }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(freshScores);
    holeMarks = holePlayers.map(freshMarks);
    amounts = {};
    showScreen('score');
    drawHole();
    showScreen('gate');
  });
  await expect(page.locator('#holeView #roundDetail, #holeView .autosave-note')).toHaveCount(0);
  await expect(page.locator('#savedList .round-item .title')).toContainText('2026-11-25 · Wood Ranch · TL GS LB AM SC');
  await page.locator('[data-rename]').click();
  await page.locator('.round-item input').fill('2026-11-25 · Wood Ranch · TL GS LB AM SC');
  await page.locator('.round-item input').press('Enter');
  expect(await page.evaluate(() => roundName)).toBe('');
  await page.locator('.round-item').scrollIntoViewIfNeeded();
  await shot(page, 'round-name');
  const note = page.locator('#screen-gate .autosave-note');
  await expect(note).toHaveText('Rounds automatically save when scores are entered.');
  const chip = await note.evaluate(el => {
    const s = getComputedStyle(el);
    return { size: parseFloat(s.fontSize), weight: parseInt(s.fontWeight, 10), home: !!el.closest('#screen-gate') };
  });
  expect(chip.size).toBeLessThanOrEqual(12);
  expect(chip.weight).toBeLessThan(600);
  expect(chip.home).toBeTruthy();
  await note.scrollIntoViewIfNeeded();
  await shot(page, 'autosave-chip');
});

test('Home shows the app version from the same string as the cache', async ({ page }) => {
  const sw = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const cache = (sw.match(/const CACHE = '([^']+)'/) || [])[1];
  const app = (html.match(/const APP_VERSION = '([^']+)'/) || [])[1];
  expect(cache).toBe('golf-v51');
  expect(app).toBe(cache);
  const hosted = fs.readFileSync(new URL('../js/version.js', import.meta.url), 'utf8');
  expect(hosted).toContain("const VERSION = '2.0.1'");
  expect(html).not.toContain('src="js/version.js"');
  await page.evaluate(() => showScreen('gate'));
  const line = page.locator('#appVersion');
  await expect(line).toHaveText('Version ' + app.replace(/^golf-/, ''));
  await line.scrollIntoViewIfNeeded();
  await shot(page, 'home-version');
});

test('New Round asks on the page and opens Setup even if the phone skips confirm', async ({ page }) => {
  await page.evaluate(() => { window.confirm = () => false; });
  await page.locator('#newRound').click();
  await expect(page.locator('#newRoundAsk')).toBeVisible();
  await expect(page.locator('#screenTitle')).toHaveText('Home');
  await page.locator('#newRoundNo').click();
  await expect(page.locator('#newRoundAsk')).toBeHidden();
  await page.locator('#newRound').click();
  await page.locator('#newRoundYes').click();
  await expect(page.locator('#screenTitle')).toHaveText('Setup');
  await expect(page.locator('#status')).toHaveText('New round. Add the players.');
});

test('match buttons switch the outlined sides', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    const ids = ['TL', 'GS', 'LB', 'AM', 'SC'];
    players = ids.map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: id === 'LB' || id === 'AM' }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    const stake = {};
    ids.forEach(id => { stake[id] = 0; });
    amounts = {};
    matchNames().team.forEach(name => {
      amounts[name] = { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: stake, offers: [] };
    });
    roundStop = null; holeNo = 0; startAt = 0; playedThru = 8; ninesPlayed = null;
    cardPick = 'all'; cardMatchName = '';
    syncPlayedNines();
    showScreen('card');
    drawHole();
  });
  await expect(page.locator('#matchPick button[data-pick="TL"]')).toHaveCount(0);
  const first = page.locator('#matchPick button[data-match="Box (LB+AM) vs TL+GS"]');
  await first.tap();
  await expect(first).toHaveClass(/on/);
  const cols = () => page.locator('#card table.scorecard').first().locator('th.who').evaluateAll(els => els.map(el => ({
    id: (el.textContent || '').trim().slice(0, 2),
    side: el.classList.contains('side'),
    dim: el.classList.contains('dim'),
    edge: (el.getAttribute('style') || '').indexOf('1c2b22') >= 0
  })));
  let seen = await cols();
  expect(seen.find(c => c.id === 'GS').side).toBeTruthy();
  expect(seen.find(c => c.id === 'SC').dim).toBeTruthy();
  expect(seen.filter(c => c.edge).length).toBeGreaterThan(1);
  const second = page.locator('#matchPick button[data-match="Box (LB+AM) vs TL+SC"]');
  await second.tap();
  seen = await cols();
  expect(seen.find(c => c.id === 'SC').side).toBeTruthy();
  expect(seen.find(c => c.id === 'GS').dim).toBeTruthy();
});

test('manual press starts from the hole that is down, then Undo, Drop, and Add', async ({ page }) => {
  await page.evaluate(() => {
    showScreen('score');
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = [
      { name: 'Alex', initials: 'AB', tee: 'Blue', hcp: '0', box: false },
      { name: 'Chris', initials: 'CD', tee: 'Blue', hcp: '0', box: false }
    ];
    draw();
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.slice(), pars.slice()];
    holeScores[0][0] = 4;
    holeScores[1][0] = 6;
    for (let h = 1; h < 18; h++) { holeScores[0][h] = null; holeScores[1][h] = null; }
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'AB vs CD': { on: true, first: 5, second: 5, overall: 5, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: false, pressMode: 'manual', player: { AB: 0, CD: 0 }, offers: [], manual: [], maxPresses: null } };
    roundStop = null; holeNo = 1; startAt = 0; playedThru = 0; ninesPlayed = null;
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  await expect(page.locator('#scoreStatus')).toContainText('1st 9:');
  await expect(page.locator('#scoreStatus')).toContainText('thru 1');
  await expect(page.locator('#scoreStatus')).toContainText('▲1');
  expect(await page.locator('#scoreStatus .up').first().evaluate(el => getComputedStyle(el).color)).toBe('rgb(125, 255, 176)');
  await page.locator('#openPress').click();
  const press = page.locator('#presses button[data-press-toggle]');
  await expect(press).toContainText('press');
  await expect(press).not.toContainText('(M)');
  expect(await press.evaluate(el => el.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  await page.locator('#scoreStatus').scrollIntoViewIfNeeded();
  await shot(page, 'v39-score-press');
  await press.tap();
  expect(await page.evaluate(() => amounts['AB vs CD'].offers.some(o => o.from === 2 && o.status === 'yes'))).toBe(true);
  await expect(press).toHaveClass(/\bon\b/);
  await expect(press).toHaveClass(/\bon\b/);
  await expect(page.locator('#presses button[data-press-undo]')).toHaveCount(0);
  await expect(page.locator('.ptag').first()).toContainText('P1 AS');
  await page.evaluate(() => { swallowGhost = false; document.querySelector('.banner').click(); });
  await expect(page.locator('#statusBody')).toContainText('P1 (M) hole 2');
  await expect(page.locator('#statusBody')).toContainText('1st 9:');
  await shot(page, 'v39-press-on');
  await page.locator('#statusSheetDone').click();
  await press.tap();
  expect(await page.evaluate(() => (amounts['AB vs CD'].offers || []).length)).toBe(0);
  await expect(press).not.toHaveClass(/\bon\b/);
  await press.tap();
  await page.evaluate(() => { showScreen('standing'); });
  await expect(page.locator('#cardStanding')).toContainText('P1 (M) hole 2');
  await expect(page.locator('#cardStanding button.drop')).toHaveCount(0);
  await expect(page.locator('#cardStanding')).not.toContainText('counts toward');
  const added = await page.evaluate(() => {
    swallowGhost = false;
    window.confirm = (msg) => { window.__addAsk = msg; return false; };
    document.querySelector('#cardStanding button[data-press-add]').click();
    const declined = amounts['AB vs CD'].offers.length;
    window.confirm = (msg) => { window.__addAsk = msg; return true; };
    document.querySelector('#cardStanding input[data-press-hole]').value = '3';
    document.querySelector('#cardStanding button[data-press-add]').click();
    return { ask: window.__addAsk, declined, n: amounts['AB vs CD'].offers.length };
  });
  expect(added.declined).toBe(1);
  expect(added.ask).toContain('Are you sure');
  expect(added.n).toBe(2);
  await page.locator('#cardStanding').scrollIntoViewIfNeeded();
  await shot(page, 'v39-match-presses');
  const capped = await page.evaluate(() => {
    amounts['AB vs CD'].maxPresses = 1;
    drawHole();
    swallowGhost = false;
    window.alert = (msg) => { window.__cap = msg; };
    window.confirm = () => true;
    document.querySelector('#cardStanding button[data-press-add]').click();
    return window.__cap || '';
  });
  expect(capped).toContain('Max 1');
});

test('turn press raises the 2nd 9 and the 2nd 9 junk, and all square pays nothing', async ({ page }) => {
  const play = (square) => page.evaluate((square) => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = [
      { name: 'Alex', initials: 'AB', tee: 'Blue', hcp: '0', box: false },
      { name: 'Chris', initials: 'CD', tee: 'Blue', hcp: '0', box: false }
    ];
    draw();
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.slice(), pars.slice()];
    holeMarks = holePlayers.map(() => freshMarks());
    if (!square) holeScores[1][0] = pars[0] + 1;
    holeScores[0][9] = pars[9] - 1;
    junkTypes.birdie.on = true;
    junkTypes.eagle.on = false;
    amounts = {
      'AB vs CD': {
        on: true, first: 10, second: 10, overall: 10, press: 0, pressFront: 0, pressBack: 0, pressDown: 2,
        autoPress: false, pressMode: 'manual', player: { AB: 2, CD: 2 }, offers: [], manual: [],
        turnPress: true, turnSecond: 20, turnJunk: 5, turnTaken: true
      }
    };
    roundStop = null; holeNo = 9; startAt = 0; playedThru = 17; ninesPlayed = null;
    syncPlayedNines();
    showScreen('settle');
    drawHole();
    settle();
    return { roll: lastSettle.roll, text: document.getElementById('settle').innerText };
  }, square);
  const pressed = await play(false);
  expect(pressed.roll.AB).toBe(45);
  expect(pressed.roll.CD).toBe(-45);
  expect(pressed.text).toContain('2nd 9');
  await page.locator('#settle').scrollIntoViewIfNeeded();
  await shot(page, 'v39-turn-settle');
  await page.evaluate(() => { amounts['AB vs CD'].turnTaken = false; holeNo = 9; showScreen('score'); drawHole(); });
  await page.locator('#openPress').click();
  await expect(page.locator('#presses button[data-turn-go]')).toContainText('press');
  await expect(page.locator('#scoreStatus .turnlab')).toHaveText('Turn press');
  await expect(page.locator('#scoreStatus')).toContainText('▲1');
  const banner = await page.locator('#scoreStatus').innerText();
  expect(banner).not.toMatch(/dnTurn|▼Turn/);
  await page.locator('#presses').scrollIntoViewIfNeeded();
  await shot(page, 'v39-turn-offer');
  await page.evaluate(() => { swallowGhost = false; document.querySelector('#presses button[data-turn-go]').click(); });
  await expect(page.locator('#presses button[data-turn-go]')).toHaveClass(/\bon\b/);
  await shot(page, 'v39-turn-on');
  const square = await play(true);
  expect(square.roll.AB).toBe(22);
  expect(square.roll.CD).toBe(-22);
});

test('a turn press partway through the 2nd 9 matches the Match tab dollar to Settle', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'A', name: 'Player A', initials: 'A', tee: 'Blue', hcp: '0', box: false },
      { id: 'B', name: 'Player B', initials: 'B', tee: 'Blue', hcp: '0', box: false }
    ];
    draw();
    holePlayers = players.map(p => ({ id: p.id, name: p.name, initials: p.initials, tee: 'Blue', hcp: '0', box: false }));
    holeScores = [pars.slice(), pars.slice()];
    for (let h = 12; h < 18; h++) { holeScores[0][h] = null; holeScores[1][h] = null; }
    holeScores[1][0] = pars[0] + 1;
    holeScores[0][9] = pars[9] - 1;
    holeMarks = holePlayers.map(() => freshMarks());
    junkTypes.birdie.on = true;
    ['eagle', 'sandy', 'greenie', 'chip', 'poley', 'sharkie', 'other'].forEach(id => { junkTypes[id].on = false; });
    amounts = {
      'A vs B': {
        on: true, first: 5, second: 5, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 2,
        autoPress: false, pressMode: 'manual', player: { A: 1, B: 1 }, offers: [], manual: [],
        turnPress: true, turnSecond: 20, turnJunk: 4, turnTaken: true
      }
    };
    roundStop = null; holeNo = 11; startAt = 0; playedThru = 11; ninesPlayed = null;
    syncPlayedNines();
    drawHole();
    showScreen('standing');
  });
  const mid = await page.evaluate(() => ({
    text: document.getElementById('cardStanding').innerText,
    rollA: lastSettle.roll.A,
    rollB: lastSettle.roll.B
  }));
  expect(mid.rollA).toBe(9);
  expect(mid.rollB).toBe(-9);
  expect(mid.text).toContain('+$9');
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    for (let h = 12; h < 18; h++) { holeScores[0][h] = pars[h]; holeScores[1][h] = pars[h]; }
    drawHole();
    showScreen('standing');
  });
  const done = await page.evaluate(() => ({
    text: document.getElementById('cardStanding').innerText,
    rollA: lastSettle.roll.A,
    rollB: lastSettle.roll.B
  }));
  expect(done.rollA).toBe(29);
  expect(done.rollB).toBe(-29);
  expect(done.text).toContain('+$29');
  expect(done.text).not.toContain('+$14');
});

test('Card match buttons use both sides of the pairing', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    const ids = ['TL', 'GS', 'LB', 'AM', 'SC'];
    players = ids.map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: id === 'TL' || id === 'GS' }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    const stake = {};
    ids.forEach(id => { stake[id] = 0; });
    amounts = {};
    matchNames().team.forEach(name => { amounts[name] = { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, pressMode: 'manual', player: stake, offers: [] }; });
    roundStop = null; holeNo = 0; startAt = 0; playedThru = 8; ninesPlayed = null;
    cardPick = 'LB'; cardMatchName = '';
    syncPlayedNines();
    showScreen('card');
    drawHole();
  });
  const labels = await page.locator('#matchPick .pick-opponents button').allInnerTexts();
  await expect(page.locator('#matchPick .pick-ref')).toHaveText('TL+GS');
  expect(labels[0]).toBe('All');
  expect(labels).toContain('v LB+AM');
  expect(labels.every(t => t.indexOf('vs') < 0)).toBeTruthy();
  expect(new Set(labels).size).toBe(labels.length);
  await page.locator('#matchPick').scrollIntoViewIfNeeded();
  await shot(page, 'v39-card-labels');
});

test('Set to $0 stays green while every bet is zero', async ({ page }) => {
  await page.evaluate(() => {
    showScreen('setup');
    document.getElementById('dFirst').value = '5';
    paintZeroBets();
  });
  await expect(page.locator('#noMoney')).not.toHaveClass(/\bon\b/);
  await page.locator('#noMoney').click();
  await expect(page.locator('#noMoney')).toHaveClass(/\bon\b/);
  expect(await page.locator('#noMoney').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(31, 107, 69)');
  await page.locator('#amtActions').scrollIntoViewIfNeeded();
  await shot(page, 'v39-setup-bets');
  await expect(page.locator('#dPressMode')).toHaveText('Auto Press');
  await page.locator('#dPressMode').click();
  await expect(page.locator('#dPressMode')).toHaveText('Manual');
  await expect(page.locator('#dPressMode')).toHaveClass(/\bon\b/);
  await page.locator('#dPressMode').click();
  await expect(page.locator('#dPressMode')).toHaveText('Off');
  await expect(page.locator('#dPressMode')).toHaveClass(/mode-off/);
  await expect(page.locator('#dPressMode')).not.toHaveClass(/\bon\b/);
});

test('plus and minus still set par, birdie, bogey, eagle, and double', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = ['AB', 'CD'].map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: false }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.map(() => null));
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = {};
    roundStop = null; holeNo = 0; startAt = 0; playedThru = -1; ninesPlayed = null;
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  await expect(page.locator('#bigScores')).toHaveCount(0);
  await expect(page.locator('.srow.picked')).toHaveCount(0);
  await page.locator('#scores .srow').nth(0).locator('button[data-set]').click();
  expect(await page.evaluate(() => holeScores[0][0])).toBe(4);
  await page.evaluate(() => { holeScores[1][0] = null; drawHole(); });
  await page.locator('#scores .srow').nth(1).locator('button[data-d="-1"]').click();
  expect(await page.evaluate(() => holeScores[1][0])).toBe(3);
  await page.locator('#scores .srow').nth(1).locator('button[data-d="-1"]').click();
  expect(await page.evaluate(() => holeScores[1][0])).toBe(2);
  await page.evaluate(() => { holeScores[0][0] = null; drawHole(); });
  await page.locator('#scores .srow').nth(0).locator('button[data-d="1"]').click();
  expect(await page.evaluate(() => holeScores[0][0])).toBe(5);
  await page.locator('#scores .srow').nth(0).locator('button[data-d="1"]').click();
  expect(await page.evaluate(() => holeScores[0][0])).toBe(6);
  expect(await page.evaluate(() => holeNo)).toBe(0);
});

test('More opens junk chips for that player and shows a count', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = ['AB', 'CD'].map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: false }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.map(() => null));
    holeScores[0][0] = 4; holeScores[1][0] = 5;
    holeMarks = holePlayers.map(() => freshMarks());
    junkTypes.sandy.on = true;
    amounts = {};
    roundStop = null; holeNo = 0; startAt = 0; playedThru = 0; ninesPlayed = null;
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  await expect(page.locator('#junkChips')).toHaveCount(0);
  await expect(page.locator('.junkbtn').nth(1)).toHaveText('More');
  await page.locator('.junkbtn').nth(1).click();
  await expect(page.locator('#junkSheet')).toBeVisible();
  await expect(page.locator('#junkSheet')).toContainText('Tap a chip to credit CD');
  await page.locator('#junkSheet button[data-chip="sandy"]').click();
  expect(await page.evaluate(() => holeMarks[1][0].sandy)).toBe(1);
  await expect(page.locator('#junkSheet button[data-chip="sandy"]')).toHaveClass(/on/);
  await page.locator('#junkSheet').scrollIntoViewIfNeeded();
  await shot(page, 'v39-more-popup');
  await page.locator('#junkSheetDone').click();
  await expect(page.locator('.junkbtn').nth(1).locator('.jbadge')).toHaveText('1');
  await page.locator('.junkbtn').nth(1).scrollIntoViewIfNeeded();
  await shot(page, 'v39-more-badge');
  await page.locator('.junkbtn').nth(1).click();
  await page.locator('#junkSheet button[data-chip="sandy"]').click();
  expect(await page.evaluate(() => holeMarks[1][0].sandy)).toBe(0);
  await expect(page.locator('.junkbtn').nth(1)).toHaveText('More');
});

test('shorthand scores preview mistakes and apply only on tap', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = ['AB', 'CD'].map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: false }));
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.map(() => null));
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = {};
    roundStop = null; holeNo = 0; startAt = 0; playedThru = -1; ninesPlayed = null;
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  await expect(page.locator('#shorthandToggle')).toHaveText('Voice entry');
  await expect(page.locator('#shorthandBox')).toBeHidden();
  await page.locator('#shorthand').scrollIntoViewIfNeeded();
  await shot(page, 'v39-type-closed');
  await page.locator('#shorthandToggle').click();
  await page.locator('#shorthandInput').fill('A five C four');
  await expect(page.locator('#shorthandPreview')).toContainText('AB 5');
  await expect(page.locator('#shorthandPreview')).toContainText('CD 4');
  expect(await page.evaluate(() => holeScores[0][0])).toBe(null);
  await page.locator('#shorthandApply').click();
  expect(await page.evaluate(() => [holeScores[0][0], holeScores[1][0]])).toEqual([5, 4]);
  await page.locator('#shorthandInput').fill('ZZ 4 A 3');
  await expect(page.locator('#shorthandPreview')).toContainText('Unknown player ZZ');
  await page.locator('#shorthandApply').click();
  expect(await page.evaluate(() => holeScores[0][0])).toBe(5);
  await page.locator('#shorthand').scrollIntoViewIfNeeded();
  await shot(page, 'v39-type-open');
});

test('v39 review screens', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    const ids = ['TL', 'GS', 'LB', 'AM', 'SC'];
    const full = { TL: 'Topper Larsen', GS: 'Gina Smith', LB: 'Lee Brown', AM: 'Amy Moore', SC: 'Sam Chen' };
    players = ids.map(id => ({ id: id, name: full[id], initials: id, tee: 'Blue', hcp: '0', box: id === 'LB' || id === 'AM' }));
    draw();
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    holeScores = holePlayers.map(() => pars.map(() => null));
    holeScores[0][0] = 4; holeScores[1][0] = 6; holeScores[2][0] = 5; holeScores[3][0] = 5; holeScores[4][0] = 5;
    holeScores[0][1] = 6; holeScores[1][1] = 6; holeScores[2][1] = 4; holeScores[3][1] = 5; holeScores[4][1] = 6;
    holeMarks = holePlayers.map(() => freshMarks());
    const stake = {};
    ids.forEach(id => { stake[id] = 0; });
    const manual = { on: true, first: 5, second: 5, overall: 5, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: false, pressMode: 'manual', player: stake, offers: [], manual: [] };
    const auto = Object.assign({}, manual, { autoPress: true, pressMode: 'auto', pressDown: 1, offers: [] });
    amounts = {
      'Box (LB+AM) vs TL+GS': Object.assign({}, manual, { offers: [{ from: 2, by: 'a', status: 'yes' }] }),
      'Box (LB+AM) vs GS+SC': Object.assign({}, manual),
      'Box (LB+AM) vs TL+SC': auto
    };
    roundStop = null; holeNo = 1; startAt = 0; playedThru = 0; ninesPlayed = null;
    syncPlayedNines(); showScreen('score'); drawHole();
  });
  await expect(page.locator('#scores .who').first()).toHaveText('Topper (TL)');
  await shot(page, 'v39-score-five');
  const scoreFont = await page.evaluate(() => ({
    score: getComputedStyle(document.querySelector('.sline .score')).fontSize,
    pick: getComputedStyle(document.querySelector('.sline .pick')).fontSize,
    lines: [...document.querySelectorAll('#scoreStatus .b-line')].map(el => el.scrollHeight <= el.clientHeight + 1)
  }));
  expect(scoreFont.score).toBe(scoreFont.pick);
  expect(scoreFont.lines.every(Boolean)).toBeTruthy();
  await expect(page.locator('#holeView #standing')).toHaveCount(0);
  await expect(page.locator('#scores .schips')).toHaveCount(0);
  await page.locator('.banner').first().click();
  await expect(page.locator('#statusSheet')).toBeVisible();
  await expect(page.locator('.banner').first().locator('.ptag')).toContainText('P1 ▲1');
  await expect(page.locator('#statusBody')).toContainText('P1 (M) hole 2');
  await expect(page.locator('#statusBody')).toContainText('▲1');
  await expect(page.locator('#statusBody')).toContainText('(A)');
  await shot(page, 'v39-status-popup');
  await page.locator('#statusSheetDone').click();
  await page.locator('#openPress').click();
  await expect(page.locator('#pressSheetTitle')).toHaveText('1st 9 Presses');
  await expect(page.locator('#presses')).toContainText('1P (M)');
  await expect(page.locator('#presses')).toContainText('(A)');
  await shot(page, 'v39-press-popup');
  await page.evaluate(() => { pressSheetOpen = false; document.getElementById('pressSheet').hidden = true; });
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    holePlayers.forEach((p, i) => { holeScores[i] = pars.map((par, h) => h <= 11 ? par : null); });
    holeScores[2][1] = pars[1] - 1;
    holeScores[2][9] = pars[9] - 1;
    holeScores[0][10] = pars[10] - 1;
    amounts['Box (LB+AM) vs TL+GS'].offers = [{ from: 2, by: 'a', status: 'yes' }, { from: 11, by: 'b', status: 'yes' }];
    holeNo = 11; playedThru = 11; drawHole();
  });
  const backTags = await page.locator('.banner').first().locator('.ptag').allInnerTexts();
  expect(backTags[0]).toContain('P1');
  expect(backTags[1]).toContain('P1');
  expect(backTags[1]).not.toContain('P2');
  expect(backTags[1]).toContain('▼');
  expect(await page.locator('.banner').first().locator('.ptag .dn').evaluate(el => getComputedStyle(el).color)).toBe('rgb(196, 35, 24)');
  const backLines = await page.locator('.banner').first().locator('.b-line').evaluateAll(els => els.every(el => el.scrollHeight <= el.clientHeight + 1));
  expect(backLines).toBeTruthy();
  await shot(page, 'v39-bar-back');
  await page.evaluate(() => {
    const order = playOrder();
    holeNo = order[order.length - 1];
    drawHole();
  });
  await expect(page.locator('#post')).toHaveText('Finish');
  await shot(page, 'v39-finish');
  await page.evaluate(() => { drawBets(); showScreen('setup'); });
  await page.locator('#bets .matchtools').last().evaluate(el => el.scrollIntoView({ block: 'start' }));
  await shot(page, 'v39-setup-home');
  await page.locator('button[data-press-setup]').first().click();
  await expect(page.locator('#pressSetupSheet')).toBeVisible();
  await shot(page, 'v39-press-setup');
  await page.locator('#pressSetupDone').click();
  await page.evaluate(() => showScreen('gate'));
  await expect(page.locator('#quitRound')).toBeVisible();
  await expect(page.locator('#exportRound, #exportThis')).toHaveCount(0);
  await expect(page.locator('#screen-gate h2', { hasText: 'Saved rounds' })).toBeVisible();
  await expect(page.locator('#savedList .round-item')).toBeVisible();
  await expect(page.locator('#savedList [data-export]')).toHaveCount(1);
  await page.locator('.round-tools').evaluate(el => {
    const y = el.getBoundingClientRect().bottom + window.scrollY - window.innerHeight + 12;
    window.scrollTo(0, Math.max(0, y));
  });
  await shot(page, 'v39-home-saved');
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    const ids = ['TL', 'GS', 'LB', 'AM', 'SC'];
    players = ids.map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: id === 'LB' ? '2' : id === 'AM' ? '14' : id === 'GS' ? '10' : id === 'SC' ? '8' : '6', box: id === 'LB' || id === 'AM' }));
    draw();
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: p.hcp, box: !!p.box }));
    const gross = [[5,6,4,6,5],[6,7,5,7,6],[4,3,3,4,3],[4,5,4,6,5],[5,6,4,5,4],[5,6,5,6,5],[3,4,3,3,4],[4,5,4,5,4],[5,5,4,6,5]];
    holeScores = holePlayers.map((p, i) => pars.map((par, h) => gross[h] ? gross[h][i] : par));
    holeMarks = holePlayers.map(() => freshMarks());
    const stake = {};
    ids.forEach(id => { stake[id] = 2; });
    amounts = {};
    matchNames().team.forEach(name => { amounts[name] = { on: true, first: 10, second: 10, overall: 10, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: stake, offers: [] }; });
    cardView = 'gross';
    cardPick = 'match';
    cardMatchName = 'Box (LB+AM) vs TL+GS';
    holeNo = 8; playedThru = 8; ninesPlayed = null; roundStop = null;
    syncPlayedNines(); showScreen('card'); drawHole();
  });
  const widths = await page.locator('#card th.who').evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().width)));
  expect(Math.max(...widths) - Math.min(...widths)).toBeLessThanOrEqual(1);
  await shot(page, 'v39-card-gross');
  await page.evaluate(() => { setCardView('net'); });
  await shot(page, 'v39-card-net');
  await page.evaluate(() => { cardMatchName = 'Box (LB+AM) vs TL+SC'; cardPick = 'match'; drawHole(); });
  await shot(page, 'v39-card-match2');
});

test('score bar lists every press and Nassau names the format', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    const ids = ['TL', 'NS', 'AB', 'CD'];
    players = ids.map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: false }));
    draw();
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.map(() => null));
    for (let h = 0; h < 9; h++) holePlayers.forEach((p, i) => { holeScores[i][h] = pars[h]; });
    holeScores[0][0] = pars[0] - 1;
    holeScores[1][1] = pars[1] - 1;
    holeScores[0][3] = pars[3] - 1;
    holeMarks = holePlayers.map(() => freshMarks());
    const stake = {};
    ids.forEach(id => { stake[id] = 0; });
    amounts = { 'TL vs NS': { on: true, first: 5, second: 5, overall: 5, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: false, pressMode: 'manual', player: stake, offers: [{ from: 2, by: 'a', status: 'yes' }, { from: 4, by: 'a', status: 'yes' }, { from: 10, by: 'a', status: 'yes' }, { from: 11, by: 'a', status: 'yes' }], manual: [] } };
    holeNo = 8; playedThru = 8; startAt = 0; roundStop = null; ninesPlayed = null;
    syncPlayedNines(); showScreen('score'); drawHole();
  });
  await expect(page.locator('#barTeams')).toHaveText('TL v NS');
  await expect(page.locator('#scoreStatus .b-text').first()).toContainText('1st 9:');
  await expect(page.locator('#scoreStatus .b-text').first()).toContainText('thru 9');
  await expect(page.locator('#scoreStatus .b-text').first()).not.toContainText('TL');
  const frontTags = await page.locator('.banner').first().locator('.ptag').allInnerTexts();
  expect(frontTags.length).toBe(2);
  expect(frontTags[0]).toContain('P1');
  expect(frontTags[1]).toContain('P2');
  await shot(page, 'v39-bar-h9-four');
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    for (let h = 9; h < 12; h++) holePlayers.forEach((p, i) => { holeScores[i][h] = pars[h]; });
    holeScores[1][9] = pars[9] - 1;
    holeNo = 11; playedThru = 11; drawHole();
  });
  await expect(page.locator('#scoreStatus')).toContainText('2nd 9:');
  await expect(page.locator('#scoreStatus')).toContainText('thru 12');
  await expect(page.locator('.banner').first().locator('.ptag')).toHaveCount(4);
  await shot(page, 'v39-bar-h12-four');
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    const ids = ['TL', 'GS', 'LB', 'AM', 'SC'];
    const full = { TL: 'Topper Larsen', GS: 'Gina Smith', LB: 'Lee Brown', AM: 'Amy Moore', SC: 'Sam Chen' };
    players = ids.map(id => ({ id: id, name: full[id], initials: id, tee: 'Blue', hcp: '0', box: id === 'LB' || id === 'AM' }));
    draw();
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    holeScores = holePlayers.map(() => pars.map(() => null));
    for (let h = 0; h < 9; h++) holePlayers.forEach((p, i) => { holeScores[i][h] = pars[h]; });
    holeScores[2][0] = pars[0] - 1;
    holeScores[0][1] = pars[1] - 1;
    const stake = {};
    ids.forEach(id => { stake[id] = 0; });
    const bet = { on: true, first: 5, second: 5, overall: 5, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: false, pressMode: 'manual', player: stake, offers: [], manual: [] };
    amounts = {
      'Box (LB+AM) vs TL+GS': Object.assign({}, bet, { offers: [{ from: 2, by: 'a', status: 'yes' }, { from: 10, by: 'a', status: 'yes' }, { from: 11, by: 'b', status: 'yes' }] }),
      'Box (LB+AM) vs TL+SC': Object.assign({}, bet, { offers: [] }),
      'Box (LB+AM) vs GS+SC': Object.assign({}, bet, { offers: [] })
    };
    holeNo = 8; playedThru = 8; startAt = 0; roundStop = null; ninesPlayed = null;
    syncPlayedNines(); showScreen('score'); drawHole();
  });
  await expect(page.locator('#barTeams')).toHaveText('LB+AM v TL+GS');
  await expect(page.locator('#bannerDots .bdot')).toHaveCount(3);
  await expect(page.locator('#scoreStatus .b-text').first()).toContainText('AS');
  await expect(page.locator('.ptag').first()).toContainText('P1');
  await shot(page, 'v39-bar-h9-five');
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    for (let h = 9; h < 12; h++) holePlayers.forEach((p, i) => { holeScores[i][h] = pars[h]; });
    holeScores[0][10] = pars[10] - 1;
    holeNo = 11; playedThru = 11; drawHole();
  });
  await expect(page.locator('#scoreStatus')).toContainText('2nd 9:');
  await expect(page.locator('#barTeams')).toHaveText('LB+AM v TL+GS');
  expect(await page.locator('.banner').first().locator('.ptag').count()).toBeGreaterThan(1);
  await shot(page, 'v39-bar-h12-five');
  await page.evaluate(() => showScreen('setup'));
  const format = page.locator('button[data-format]').first();
  await format.scrollIntoViewIfNeeded();
  await expect(format).toHaveText('Nassau');
  await shot(page, 'v39-setup-nassau');
  await format.click();
  await expect(format).toHaveText('18-hole match');
});

test('card selector is one row, partners stay together, and presses restart each nine', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    const ids = ['TL', 'GS', 'LB', 'AM', 'SC'];
    const full = { TL: 'Topper Larsen', GS: 'Gina Smith', LB: 'Lee Brown', AM: 'Amy Moore', SC: 'Sam Chen' };
    players = ids.map(id => ({ id: id, name: full[id], initials: id, tee: 'Blue', hcp: '0', box: id === 'LB' || id === 'AM' }));
    draw();
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    holeScores = holePlayers.map(() => pars.map(() => null));
    const gross = { TL: 5, GS: 6, LB: 4, AM: 5, SC: 7 };
    holePlayers.forEach((p, i) => { holeScores[i][0] = gross[p.id]; });
    holeMarks = holePlayers.map(() => freshMarks());
    const stake = {};
    ids.forEach(id => { stake[id] = 0; });
    amounts = {};
    matchNames().team.forEach(name => {
      amounts[name] = { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: stake, offers: [] };
    });
    cardView = 'gross';
    cardPick = 'all';
    cardMatchName = '';
    holeNo = 0; playedThru = 0; startAt = 0; roundStop = null; ninesPlayed = null;
    syncPlayedNines();
    setFont(1);
    showScreen('card');
    drawHole();
  });
  await expect(page.locator('#matchPick .pick-ref')).toHaveText('LB+AM');
  const buttons = await page.locator('#matchPick .pick-opponents button').allInnerTexts();
  expect(buttons[0]).toBe('All');
  expect(buttons.slice(1)).toEqual(['v TL+GS', 'v TL+SC', 'v GS+SC']);
  await expect(page.locator('#matchPick')).not.toContainText('vs');
  const oneRow = await page.locator('#matchPick .pickrow').evaluate(row => {
    const kids = [...row.children].map(el => el.getBoundingClientRect());
    const box = row.getBoundingClientRect();
    const tallest = Math.max(...kids.map(r => r.height));
    const overflow = kids.some(r => r.right > box.right + 1);
    return { height: box.height, tallest, overflow };
  });
  expect(oneRow.height).toBeLessThanOrEqual(oneRow.tallest + 2);
  expect(oneRow.overflow).toBeFalsy();
  const allCols = await page.locator('#card table.scorecard').first().locator('th.who').evaluateAll(els => els.map(el => el.textContent.trim().slice(0, 2)));
  expect(allCols).toEqual(['LB', 'AM', 'TL', 'GS', 'SC']);
  await expect(page.locator('#card td.low')).toHaveCount(0);
  await page.locator('#matchPick').scrollIntoViewIfNeeded();
  await shot(page, 'v40-card-all');
  await page.locator('#matchPick button[data-match="Box (LB+AM) vs TL+GS"]').click();
  const matchCols = await page.locator('#card table.scorecard').first().locator('th.who').evaluateAll(els => els.map(el => el.textContent.trim().slice(0, 2)));
  expect(matchCols).toEqual(['LB', 'AM', 'TL', 'GS', 'SC']);
  await expect(page.locator('#matchPick button[data-match="Box (LB+AM) vs TL+GS"]')).toHaveClass(/on/);
  await shot(page, 'v40-card-match');
  await page.locator('#matchPick button[data-match="Box (LB+AM) vs TL+SC"]').click();
  const switched = await page.locator('#card table.scorecard').first().locator('th.who').evaluateAll(els => els.map(el => el.textContent.trim().slice(0, 2)));
  expect(switched).toEqual(['LB', 'AM', 'TL', 'SC', 'GS']);
  await page.evaluate(() => { cardPick = 'all'; cardMatchName = ''; setFont(3); drawHole(); });
  const big = await page.locator('#matchPick .pickrow').evaluate(row => {
    const box = row.getBoundingClientRect();
    const kids = [...row.children];
    return {
      overflow: kids.some(el => el.getBoundingClientRect().right > box.right + 2),
      rows: new Set(kids.map(el => Math.round(el.getBoundingClientRect().top / 2))).size
    };
  });
  expect(big.overflow).toBeFalsy();
  expect(big.rows).toBeGreaterThan(0);
  await page.locator('#matchPick').scrollIntoViewIfNeeded();
  await shot(page, 'v40-card-a-plus');
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    holePlayers.forEach((p, i) => { holeScores[i] = pars.map((par, h) => h < 12 ? par : null); });
    holeScores[2][0] = pars[0] - 1;
    holeScores[0][10] = pars[10] - 1;
    const bet = { on: true, first: 5, second: 5, overall: 5, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: false, pressMode: 'manual', player: { TL: 0, GS: 0, LB: 0, AM: 0, SC: 0 }, offers: [], manual: [], turnPress: false, turnSecond: 20, turnJunk: 0, turnTaken: false };
    amounts = {
      'Box (LB+AM) vs TL+GS': Object.assign({}, bet, { offers: [{ from: 2, by: 'a', status: 'yes' }, { from: 10, by: 'a', status: 'yes' }, { from: 11, by: 'b', status: 'yes' }] }),
      'Box (LB+AM) vs TL+SC': Object.assign({}, bet, { offers: [] }),
      'Box (LB+AM) vs GS+SC': Object.assign({}, bet, { offers: [] })
    };
    setFont(1);
    holeNo = 11; playedThru = 11; showScreen('score'); drawHole();
  });
  await expect(page.locator('#barTeams')).toHaveText('LB+AM v TL+GS');
  await expect(page.locator('#scoreStatus')).not.toContainText('vs');
  const front = await page.locator('.banner').first().locator('.b-line').nth(0).locator('.ptag').allInnerTexts();
  const back = await page.locator('.banner').first().locator('.b-line').nth(1).locator('.ptag').allInnerTexts();
  expect(front).toHaveLength(1);
  expect(front[0]).toContain('P1');
  expect(back[0]).toContain('P1');
  expect(back[1]).toContain('P2');
  const pressFrom = await page.evaluate(() => simulateMatch('Box (LB+AM) vs TL+GS', ['LB', 'AM'], ['TL', 'GS']).legs.filter(l => l.kind === 'press').map(l => l.from));
  expect(pressFrom).toEqual([2, 10, 11]);
  await expect(page.locator('.banner').first()).not.toContainText('Turn press');
  const centered = await page.locator('.banner .b-line').first().evaluate(line => {
    const mid = line.getBoundingClientRect().top + line.getBoundingClientRect().height / 2;
    return [...line.querySelectorAll('.b-text, .ptag, .up, .dn')].every(el => {
      const box = el.getBoundingClientRect();
      return Math.abs(box.top + box.height / 2 - mid) < 4;
    });
  });
  expect(centered).toBeTruthy();
  await page.locator('#scoreStatus').scrollIntoViewIfNeeded();
  await shot(page, 'v40-bar-h12-five');
  await page.evaluate(() => {
    const ids = ['LB', 'AM', 'TL', 'GS'];
    players = ids.map(id => ({ id: id, name: id, initials: id, tee: 'Blue', hcp: '0', box: false }));
    draw();
    players.forEach(p => { p.box = p.id === 'LB' || p.id === 'AM'; });
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    amounts = {};
    matchNames().team.forEach(name => { amounts[name] = { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: {}, offers: [] }; });
    cardPick = 'all'; cardMatchName = '';
    showScreen('card'); drawHole();
  });
  await expect(page.locator('#matchPick .pick-ref')).toHaveText('LB+AM');
  await expect(page.locator('#matchPick .pick-opponents button')).toHaveText(['All', 'v TL+GS']);
  const four = await page.locator('#matchPick .pickrow').evaluate(row => {
    const kids = [...row.children].map(el => el.getBoundingClientRect());
    return row.getBoundingClientRect().height <= Math.max(...kids.map(r => r.height)) + 2;
  });
  expect(four).toBeTruthy();
});

test('each bet opens its own press when two legs reach 2 down on the same hole', async ({ page }) => {
  // Wood Ranch, $5 Nassau, $5 auto presses at 2 down, $3 junk, handicaps 4 v 12.
  // Hole results (A = TL hcp 4, B = NS hcp 12): B, B, A, A, B, B, then A, A, B.
  // The original nine and the press spawned when the nine came back through all square
  // are both 2 down on hole 6, so each must open a press on hole 7.
  // Without that second press TL settles at -14. With it, the press wins $5 back and TL is -9.
  await twoPlayer(page, {
    tlHcp: '4',
    nsHcp: '12',
    first: 5,
    second: 5,
    overall: 5,
    press: 5,
    junk: 3,
    pressDown: 2,
    autoPress: true,
    tl: { 1: 6, 2: 3, 3: 4, 5: 6, 6: 3, 8: 4, 9: 4, 10: 4, 11: 4, 15: 4 },
    ns: { 1: 5, 2: 4, 3: 6, 5: 5, 6: 4, 8: 5, 9: 5, 10: 5, 11: 5, 15: 5 }
  });
  const result = await page.evaluate(() => {
    junkTypes.chip.on = true;
    [0, 1, 2].forEach(h => { holeMarks[1][h] = Object.assign(blankMark(), { chip: 1 }); });
    drawHole();
    const sim = simulateMatch('TL vs NS', ['TL'], ['NS']);
    const presses = sim.legs.filter(l => l.kind === 'press').map(l => ({
      from: l.from,
      score: l.score,
      seg: l.seg,
      holes: l.holes.slice()
    }));
    return { presses: presses, roll: lastSettle.roll };
  });
  const on7 = result.presses.filter(p => p.from === 7);
  expect(on7).toHaveLength(2);
  expect(on7.every(p => p.score === 1)).toBeTruthy();
  expect(result.presses.every(p => p.holes.every(h => h <= 8))).toBeTruthy();
  expect(result.roll.TL).toBe(-9);
  expect(result.roll.NS).toBe(9);
});

test('greenie carry follows play order and crosses the turn', async ({ page }) => {
  const carry = (start) => page.evaluate((start) => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = [
      { name: 'Player A', initials: 'TL', tee: 'Blue', hcp: '0', box: false },
      { name: 'Player B', initials: 'NS', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'TL vs NS': { on: true, first: 0, second: 0, overall: 0, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, player: { TL: 3, NS: 3 }, offers: [] } };
    junkTypes.greenie.on = true;
    startAt = start;
    playedThru = 17;
    ninesPlayed = null;
    roundStop = null;
    syncPlayedNines();
    if (startAt === 0) {
      holeMarks[0][2].KP = 1;
      holeMarks[1][12].KP = 1;
    } else {
      holeMarks[0][12].KP = 1;
      holeMarks[1][2].KP = 1;
    }
    drawHole();
    return {
      order: playOrder().filter(h => pars[h] === 3),
      awards: kpAwards(['TL', 'NS']),
      counts: kpForMatch(['TL', 'NS'])
    };
  }, start);

  const from1 = await carry(0);
  expect(from1.order).toEqual([2, 6, 12, 16]);
  const hole13 = from1.awards.find(a => a.h === 12);
  expect(hole13.units).toBe(2);
  expect(from1.counts.NS).toBe(2);
  expect(from1.counts.TL).toBe(1);
  expect(from1.awards.some(a => a.h === 16)).toBeFalsy();

  const from10 = await carry(9);
  expect(from10.order).toEqual([12, 16, 2, 6]);
  const hole3 = from10.awards.find(a => a.h === 2);
  expect(hole3.id).toBe('NS');
  expect(hole3.units).toBe(2);
  expect(from10.counts.NS).toBe(2);
  expect(from10.counts.TL).toBe(1);
  expect(from10.awards.some(a => a.h === 6)).toBeFalsy();
});

test('a failed save is visible, archives keep every round, and a file imports once', async ({ page }) => {
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForSelector('#newRound');
  const fresh = await page.evaluate(() => ({ name: players[0].name, initials: players[0].initials, sample: typeof lastHcp === 'undefined' ? null : lastHcp }));
  expect(fresh.name).toBe('Player A');
  expect(fresh.initials).toBe('A');
  expect(fresh.sample == null || fresh.sample.TL == null).toBeTruthy();

  const capped = await page.evaluate(() => {
    const rounds = Array.from({ length: 24 }, (_, i) => ({ id: 'old-' + i, auto: false, players: [{ id: 'A' }], scores: [[1]], when: '2026-01-02T12:00:00', course: 'Wood Ranch' }));
    localStorage.setItem('golf-rounds', JSON.stringify(rounds));
    holePlayers = [{ id: 'A', name: 'Player A', tee: 'Blue', hcp: '0', box: false }];
    holeScores = [courses['Wood Ranch'].par.slice()];
    holeMarks = [freshMarks()];
    amounts = {};
    roundId = 'new-25';
    roundDate = '2026-01-03';
    startAt = 0;
    playedThru = 0;
    ninesPlayed = null;
    suppressAutoSave = false;
    syncPlayedNines();
    autoSaveRound();
    const book = Array.from({ length: 81 }, (_, i) => ({ name: 'Player ' + i, initials: 'P' + i, hcp: '0', tee: 'Blue' }));
    savePlayerBook(book);
    return { rounds: roundArchive().length, players: playerBook().length };
  });
  expect(capped.rounds).toBe(25);
  expect(capped.players).toBe(81);

  const warned = await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key, value) {
      if (key === 'golf-card' || key === 'round-setup' || key === 'golf-players' || key === 'golf-year-totals' || key === 'golf-rounds' || key === 'golf-setups') throw new Error('quota');
      return orig.call(this, key, value);
    };
    let card = false, setup = false, playersOk = false, year = false;
    try { saveCard(); } catch (e) { card = true; }
    try { persistSetup(); } catch (e) { setup = true; }
    try { savePlayerBook([{ name: 'Player A', initials: 'A' }]); } catch (e) { playersOk = true; }
    try { saveYearBuckets({ 2026: { rounds: {} } }); } catch (e) { year = true; }
    try { saveRoundArchive([{ id: 'x' }]); } catch (e) {}
    const el = document.getElementById('storageWarn');
    return { card: card, setup: setup, playersOk: playersOk, year: year, text: el ? el.textContent : '', hidden: el ? el.hidden : true };
  });
  expect(warned.card).toBeFalsy();
  expect(warned.setup).toBeFalsy();
  expect(warned.playersOk).toBeFalsy();
  expect(warned.year).toBeFalsy();
  expect(warned.hidden).toBeFalsy();
  expect(warned.text).toContain('Could not save');

  await page.evaluate(() => { localStorage.clear(); });
  await page.reload();
  await page.waitForSelector('#newRound');
  const file = JSON.stringify({
    id: 'same-round',
    players: [{ id: 'A', name: 'Player A', tee: 'Blue', hcp: '0' }],
    scores: [[4, 5, 3]],
    when: '2026-02-02T12:00:00',
    course: 'Wood Ranch',
    auto: false
  });
  const bring = async () => {
    await page.evaluate((text) => {
      const input = document.getElementById('importRound');
      const f = new File([text], 'round.json', { type: 'application/json' });
      const dt = new DataTransfer();
      dt.items.add(f);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, file);
    await page.waitForFunction(() => {
      const note = document.getElementById('savedNote');
      return note && note.textContent;
    });
  };
  await bring();
  await page.evaluate(() => { document.getElementById('savedNote').textContent = ''; });
  await bring();
  const imported = await page.evaluate(() => ({ n: roundArchive().length, note: document.getElementById('savedNote').textContent }));
  expect(imported.n).toBe(1);
  expect(imported.note).toContain('already');
});

test('offline reload loads the app from the cache', async ({ page }) => {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
    if (navigator.serviceWorker.controller) return;
    await new Promise(resolve => {
      navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), { once: true });
    });
  });
  await page.reload();
  await page.waitForSelector('#newRound');
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const files = [];
    for (const name of names) {
      const cache = await caches.open(name);
      const keys = await cache.keys();
      keys.forEach(req => files.push(name + ' ' + new URL(req.url).pathname.split('/').pop()));
    }
    return { controlled: !!navigator.serviceWorker.controller, files: files };
  });
  expect(cached.controlled).toBeTruthy();
  const version = await page.evaluate(() => APP_VERSION);
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('styles.css') >= 0)).toBeTruthy();
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('index.html') >= 0)).toBeTruthy();
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('courses.js') >= 0)).toBeTruthy();
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('util.js') >= 0)).toBeTruthy();
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('storage.js') >= 0)).toBeTruthy();
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('core.js') >= 0)).toBeTruthy();
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('nassau.js') >= 0)).toBeTruthy();
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('box.js') >= 0)).toBeTruthy();
  expect(cached.files.some(item => item.indexOf(version) >= 0 && item.indexOf('junk.js') >= 0)).toBeTruthy();
  await page.context().setOffline(true);
  expect(await page.evaluate(() => navigator.onLine)).toBe(false);
  const workerOffline = await page.evaluate(() => new Promise(resolve => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve('timeout'), 3000);
    channel.port1.onmessage = event => { clearTimeout(timer); resolve(event.data); };
    navigator.serviceWorker.controller.postMessage({ type: 'golf-online' }, [channel.port2]);
  }));
  expect(workerOffline).toBe(true);
  await page.reload();
  await page.waitForSelector('#newRound');
  const loaded = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const resources = performance.getEntriesByType('resource').map(entry => ({
      name: entry.name.split('/').pop(),
      transferSize: entry.transferSize
    }));
    return {
      online: navigator.onLine,
      background: getComputedStyle(document.body).backgroundColor,
      nav: nav ? nav.transferSize : -1,
      resources: resources
    };
  });
  expect(loaded.online).toBe(false);
  expect(await page.evaluate(() => courses['Wood Ranch'].abbr)).toBe('WRGC');
  expect(await page.evaluate(() => cashText(-9))).toBe('−$9');
  expect(loaded.background).toBe('rgb(231, 239, 230)');
  expect(loaded.nav).toBe(0);
  const css = loaded.resources.find(item => item.name === 'styles.css');
  expect(css).toBeTruthy();
  expect(css.transferSize).toBe(0);
  await page.context().setOffline(false);
});

test('two players with the same initials keep separate scores and money', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'p_a', name: 'Player A', initials: 'AB', tee: 'Blue', hcp: '0', box: false },
      { id: 'p_b', name: 'Player B', initials: 'AB', tee: 'Blue', hcp: '8', box: false },
      { id: 'p_c', name: 'Player C', initials: 'CD', tee: 'Blue', hcp: '0', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.id, initials: p.initials, name: p.name, tee: p.tee, hcp: p.hcp, box: false }));
    holeScores = holePlayers.map(() => pars.slice());
    holeScores[0][0] = 4;
    holeScores[1][0] = 6;
    holeScores[2][0] = 5;
    holeMarks = holePlayers.map(() => freshMarks());
    holeMarks[0][2].KP = 1;
    const bet = { on: true, first: 5, second: 5, overall: 5, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: false, pressMode: 'manual', player: { p_a: 3, p_b: 3, p_c: 3 }, offers: [], manual: [] };
    amounts = {};
    matchNames().side.forEach(name => {
      amounts[name] = Object.assign({}, bet, {
        player: { p_a: 3, p_b: 3, p_c: 3 },
        offers: name.indexOf('p_a vs') === 0 ? [{ from: 2, by: 'a', status: 'yes' }] : []
      });
    });
    junkTypes.greenie.on = true;
    roundStop = null;
    holeNo = 0;
    startAt = 0;
    playedThru = 17;
    ninesPlayed = null;
    syncPlayedNines();
    showScreen('score');
    drawHole();
  });
  const names = await page.locator('#scores .who').allInnerTexts();
  expect(names[0]).toContain('(AB)');
  expect(names[1]).toContain('(AB2)');
  expect(names[2]).toContain('(CD)');
  await expect(page.locator('#scores .score').nth(0)).toHaveText('4');
  await expect(page.locator('#scores .score').nth(1)).toHaveText('6');
  const money = await page.evaluate(() => {
    const sim = simulateMatch('p_a vs p_c', ['p_a'], ['p_c']);
    const roll = lastSettle.roll;
    return {
      pressFrom: sim.legs.filter(l => l.kind === 'press').map(l => l.from),
      greenie: kpForMatch(['p_a', 'p_b', 'p_c']),
      roll: roll,
      sum: Math.round((roll.p_a + roll.p_b + roll.p_c) * 100) / 100
    };
  });
  expect(money.pressFrom).toContain(2);
  expect(money.greenie.p_a).toBeGreaterThan(0);
  expect(money.greenie.p_b || 0).toBe(0);
  expect(money.sum).toBe(0);
  expect(money.roll.p_a).not.toBe(money.roll.p_b);
});

test('a player keeps the same id after the name and initials change', async ({ page }) => {
  const ids = await page.evaluate(() => {
    players = [{ id: 'p_keep', name: 'Player A', initials: 'AB', tee: 'Blue', hcp: '3', box: false }];
    holePlayers = [{ id: 'p_keep', initials: 'AB', name: 'Player A', tee: 'Blue', hcp: '3', box: false }];
    holeScores = [courses['Wood Ranch'].par.slice()];
    holeScores[0][0] = 5;
    holeMarks = [freshMarks()];
    players[0].name = 'Player E';
    players[0].initials = 'EE';
    holePlayers[0].name = 'Player E';
    holePlayers[0].initials = 'EE';
    const kept = ensurePlayerId(players[0]);
    showScreen('score');
    drawHole();
    return { kept: kept, hole: holePlayers[0].id, score: holeScores[0][0], label: playerLabel(holePlayers[0]) };
  });
  expect(ids.kept).toBe('p_keep');
  expect(ids.hole).toBe('p_keep');
  expect(ids.score).toBe(5);
  expect(ids.label).toBe('EE');
  await expect(page.locator('#scores .who').first()).toContainText('(EE)');
  await expect(page.locator('#scores .score').first()).toHaveText('5');
});

test('permanent ids stay off the screen and the match status matches the arrows', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    const roster = [
      { id: 'p_va', name: 'Player A', initials: 'A' },
      { id: 'p_vb', name: 'Player B', initials: 'B' },
      { id: 'p_vc', name: 'Player C', initials: 'C' },
      { id: 'p_vd', name: 'Player D', initials: 'D' },
      { id: 'p_ve', name: 'Player E', initials: 'E' }
    ];
    players = roster.map(p => ({ id: p.id, name: p.name, initials: p.initials, tee: 'Blue', hcp: '0', box: false }));
    holePlayers = players.map(p => ({ id: p.id, initials: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: false }));
    holeScores = holePlayers.map(() => pars.map((p, h) => h < 9 ? p : null));
    holeScores[0][0] = pars[0] - 1;
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = {};
    const bet = { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, pressMode: 'manual', player: {}, offers: [], manual: [] };
    matchNames().side.forEach(name => {
      amounts[name] = Object.assign({}, bet, { player: { p_va: 0, p_vb: 0, p_vc: 0, p_vd: 0, p_ve: 0 } });
    });
    junkTypes.greenie.on = false;
    roundStop = null;
    holeNo = 8;
    startAt = 0;
    playedThru = 8;
    ninesPlayed = null;
    roundId = 'ids-hidden';
    syncPlayedNines();
    drawHole();
    showScreen('standing');
  });
  const up = await page.locator('#cardStanding .mstand').filter({ hasText: 'A v B' }).innerText();
  expect(up).toContain('▲1');
  expect(up).toContain('thru 9');
  expect(up).toContain('+$5');
  expect(up.toLowerCase()).not.toContain('even');
  const square = await page.locator('#cardStanding .mstand').filter({ hasText: 'C v D' }).innerText();
  expect(square).toContain('AS');
  expect(square).toContain('thru 9');
  expect(square.toLowerCase()).not.toContain('even');
  const chunks = [];
  for (const name of ['score', 'standing', 'junk', 'card', 'settle', 'gate']) {
    await page.evaluate(screen => showScreen(screen), name);
    chunks.push(await page.locator('body').innerText());
  }
  const extra = await page.evaluate(() => {
    statusSheetOpen = true;
    paintStatusSheet();
    pressSheetOpen = true;
    drawPresses();
    const sheet = id => { const el = document.getElementById(id); return el ? el.innerText : ''; };
    return sheet('statusBody') + '\n' + sheet('presses') + '\n' + shareText();
  });
  const shown = chunks.join('\n') + '\n' + extra;
  expect(shown).not.toContain('p_');
  await expect(page.locator('#settle .msec-title').first()).not.toContainText('p_');
});

test('labels, help, and the card rows stay clear for players A to E', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = ['A', 'B', 'C', 'D', 'E'].map(ch => ({ id: 'p_' + ch.toLowerCase(), name: 'Player ' + ch, initials: ch, tee: 'Blue', hcp: '0', box: ch === 'A' }));
    rememberPlayers();
    holePlayers = players.map(p => ({ id: p.id, initials: p.initials, name: p.name, tee: 'Blue', hcp: '0', box: !!p.box }));
    holeScores = holePlayers.map(() => pars.map((p, h) => (h < 2 || h === 9 ? null : p)));
    holeScores[1][0] = pars[0] + 1;
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = {};
    const bet = { on: false, first: 5, second: 5, overall: 5, press: 5, pressFront: 5, pressBack: 5, pressDown: 2, autoPress: true, pressMode: 'auto', player: {}, offers: [], manual: [] };
    matchNames().side.forEach((name, i) => { amounts[name] = Object.assign({}, bet, { on: i === 0, player: {} }); });
    roundStop = null; holeNo = 9; startAt = 0; playedThru = 0; ninesPlayed = null; roundId = 'labels';
    syncPlayedNines();
    draw();
    showScreen('setup');
  });
  const card = page.locator('.pcard').first();
  await expect(card.locator('.linit')).toHaveText('Initials');
  await expect(card.locator('.lhcp')).toHaveText('Hcp');
  await expect(card.locator('.ljunk')).toHaveText('Junk $');
  await expect(card.locator('.box')).toHaveText('In the box');
  await expect(card.locator('.remove')).toHaveAttribute('title', 'Remove');
  await expect(page.locator('.pcard').nth(1).locator('.box')).toHaveText('Box off');
  await expect(page.locator('#playerList .phcp').first()).toContainText('Added');
  await expect(page.locator('#dPressMode')).toHaveText('Auto Press');
  await expect(page.locator('.matchcard button[data-bet]').first()).toHaveText('Match On');
  await expect(page.locator('.matchcard button[data-press-setup]').first()).toHaveText('Auto Press On');
  await page.locator('.matchcard button[data-press-setup]').first().click();
  await expect(page.locator('#pressSetupTitle')).toHaveText('Set Presses');
  await expect(page.locator('#pressSetupNote')).toContainText('Extra press');
  await page.locator('#pressSetupDone').click();
  await page.locator('button[data-id="dFirst"][data-step="1"]').click();
  await expect(page.locator('#saveNote')).toHaveText('Saved, applies to this round.');
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpTitle')).toHaveText('Setup');
  await expect(page.locator('#helpBody')).toContainText('Match On');
  await page.locator('#helpDone').click();
  await page.evaluate(() => showScreen('score'));
  await expect(page.locator('#shorthandToggle')).toHaveText('Voice entry');
  await page.locator('#shorthandToggle').click();
  await expect(page.locator('#shorthandBox')).toContainText('Type each score in words');
  await page.locator('#shorthandToggle').click();
  await page.locator('#parRest').click();
  await expect(page.locator('#parRest')).toHaveClass(/\bon\b/);
  expect(await page.locator('#parRest').evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(31, 107, 69)');
  await page.locator('#openPress').click();
  await expect(page.locator('.press-status').first()).toContainText('Auto Press at 2 down');
  await expect(page.locator('#presses button[data-press-toggle]').first()).toContainText('Extra press');
  await page.locator('#pressSheetDone').click();
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpTitle')).toHaveText('Score');
  await page.locator('#helpDone').click();
  await page.evaluate(() => showScreen('card'));
  const rows = await page.evaluate(() => {
    const hole = [...document.querySelectorAll('#card table.scorecard tr[data-hole]')];
    const bg = el => getComputedStyle(el.querySelector('td.par')).backgroundColor;
    const holeH = hole[0].getBoundingClientRect().height;
    const tots = [...document.querySelectorAll('#card tr.totrow')].map(el => el.getBoundingClientRect().height);
    return { a: bg(hole[0]), b: bg(hole[1]), c: bg(hole[2]), hole: holeH, tots };
  });
  expect(rows.b).not.toBe(rows.a);
  expect(rows.a).toBe(rows.c);
  expect(rows.tots).toHaveLength(3);
  rows.tots.forEach(h => expect(Math.abs(h - rows.hole)).toBeLessThan(1));
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpTitle')).toHaveText('Card');
  await page.locator('#helpDone').click();
  await page.evaluate(() => showScreen('standing'));
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpTitle')).toHaveText('Match');
  await page.locator('#helpDone').click();
  await page.evaluate(() => showScreen('settle'));
  const both = page.locator('button[data-settle-view="both"]');
  await expect(both).toHaveClass(/\bon\b/);
  expect(await both.evaluate(el => getComputedStyle(el).backgroundColor)).toBe('rgb(31, 107, 69)');
  await page.locator('#helpBtn').click();
  await expect(page.locator('#helpTitle')).toHaveText('Settle');
  await page.locator('#helpDone').click();
});

test('the box button shows only when five players are in the round', async ({ page }) => {
  await page.evaluate(() => {
    currentCourse = 'Wood Ranch';
    players = ['A', 'B', 'C', 'D'].map(ch => ({ id: 'p_' + ch.toLowerCase(), name: 'Player ' + ch, initials: ch, tee: 'Blue', hcp: '0', box: ch === 'A' }));
    draw();
    showScreen('setup');
  });
  await expect(page.locator('#players button.box')).toHaveCount(0);
  expect(await page.evaluate(() => players.every(p => !p.box))).toBe(true);
  await page.locator('#add').click();
  await expect(page.locator('#players button.box')).toHaveCount(5);
  await page.locator('#players button.box').nth(0).click();
  await page.locator('#players button.box').nth(1).click();
  expect(await page.evaluate(() => setupBox)).toBe(true);
  await page.locator('.pcard').last().locator('button.remove').click();
  await expect(page.locator('#players button.box')).toHaveCount(0);
  expect(await page.evaluate(() => players.length === 4 && players.every(p => !p.box) && setupBox === false)).toBe(true);
});

test('the match line names course handicap, and strokes still come off the low player', async ({ page }) => {
  await page.evaluate(() => {
    const pars = courses['Wood Ranch'].par.slice();
    currentCourse = 'Wood Ranch';
    players = [
      { id: 'p_a', name: 'Player A', initials: 'A', tee: 'Blue', hcp: '5', box: false },
      { id: 'p_b', name: 'Player B', initials: 'B', tee: 'Blue', hcp: '12', box: false }
    ];
    holePlayers = players.map(p => ({ id: p.id, initials: p.initials, name: p.name, tee: 'Blue', hcp: p.hcp, box: false }));
    holeScores = holePlayers.map(() => pars.slice());
    holeMarks = holePlayers.map(() => freshMarks());
    amounts = { 'p_a vs p_b': { on: true, first: 5, second: 5, overall: 5, press: 0, pressFront: 0, pressBack: 0, pressDown: 2, autoPress: false, pressMode: 'manual', player: { p_a: 0, p_b: 0 }, offers: [], manual: [] } };
    roundStop = null; holeNo = 0; startAt = 0; playedThru = 17; ninesPlayed = null;
    syncPlayedNines();
    drawHole();
    showScreen('standing');
  });
  await expect(page.locator('#cardStanding .mstand').first()).toContainText('Course hcp: A 5, B 12');
  const strokes = await page.evaluate(() => ({
    a: strokesReceived(['p_a', 'p_b'], 'p_a'),
    b: strokesReceived(['p_a', 'p_b'], 'p_b')
  }));
  expect(strokes).toEqual({ a: 0, b: 7 });
});

test('card mockups stay outside the app', async ({ page }) => {
  await page.goto('/mockups/card-review.html');
  const ids = ['mock-gross', 'mock-net', 'mock-unselected', 'mock-selected', 'mock-switch-a', 'mock-switch-b', 'mock-low'];
  for (const id of ids) {
    const frame = page.locator('#' + id);
    await frame.screenshot({ path: shotDir + '/' + id + '.png' });
    await frame.screenshot({ path: artDir + '/' + id + '.png' });
    await expect(frame.locator('.cap')).not.toBeEmpty();
  }
  expect(await page.evaluate(() => document.body.innerText)).toContain('Hole 7 is a tie');
});
