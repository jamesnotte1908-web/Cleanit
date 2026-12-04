#!/usr/bin/env node
/**
 * make-photos.mjs — builds the TideCrew seed "photos".
 *
 * Every image is a generated illustration: an SVG scene assembled from a
 * seeded PRNG (so the output is deterministic) and rasterised to JPEG with
 * Playwright/Chromium. Nothing is downloaded.
 *
 *   node scripts/make-photos.mjs                  # all 70 images -> public/photos
 *   node scripts/make-photos.mjs --only a,b-clean # a subset (scene letters or full names)
 *   node scripts/make-photos.mjs --out /some/dir  # different output directory
 *
 * Output: {scene}-{heavy|medium|light}-{1|2}.jpg and {scene}-clean.jpg for
 * scenes a..j, 960x720 px.
 */
import { createRequire } from 'node:module';
import { execSync } from 'node:child_process';
import { mkdir, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT_W = 960;
const OUT_H = 720;
const JPEG_QUALITY = 78;
const MAX_BYTES = 90 * 1024;

// ───────────────────────────── PRNG ─────────────────────────────

function hash32(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 with a few convenience samplers attached. */
function makeRng(seed) {
  let a = typeof seed === 'string' ? hash32(seed) : seed >>> 0;
  const next = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const r = () => next();
  r.range = (lo, hi) => lo + (hi - lo) * next();
  r.int = (lo, hi) => Math.floor(lo + (hi - lo + 1) * next());
  r.pick = (arr) => arr[Math.floor(next() * arr.length)];
  r.chance = (p) => next() < p;
  r.gauss = () => (next() + next() + next() + next() - 2) / 0.577;
  r.weighted = (table) => {
    const keys = Object.keys(table);
    let total = 0;
    for (const k of keys) total += table[k];
    let v = next() * total;
    for (const k of keys) {
      v -= table[k];
      if (v <= 0) return k;
    }
    return keys[keys.length - 1];
  };
  return r;
}

// ───────────────────────────── helpers ─────────────────────────────

const num = (v) => (Math.round(v * 10) / 10).toString();
const num2 = (v) => (Math.round(v * 100) / 100).toString();
const pt = (x, y) => `${num(x)},${num(y)}`;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const hex2rgb = (h) => {
  const s = h.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
};
const rgb2hex = (c) => '#' + c.map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => {
  const A = hex2rgb(a);
  const B = hex2rgb(b);
  return rgb2hex(A.map((v, i) => v + (B[i] - v) * t));
};
const lighten = (c, t) => mix(c, '#fffaf0', t);
const darken = (c, t) => mix(c, '#22302f', t);

/** Catmull-Rom spline through the points, as a cubic-bezier path. */
function smooth(pts, closed = false) {
  const n = pts.length;
  if (n < 3) return 'M' + pts.map((p) => pt(p[0], p[1])).join('L') + (closed ? 'Z' : '');
  const g = (i) => (closed ? pts[(i + n) % n] : pts[clamp(i, 0, n - 1)]);
  let d = 'M' + pt(pts[0][0], pts[0][1]);
  const m = closed ? n : n - 1;
  for (let i = 0; i < m; i++) {
    const p0 = g(i - 1);
    const p1 = g(i);
    const p2 = g(i + 1);
    const p3 = g(i + 2);
    d += `C${pt(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6)} ${pt(p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6)} ${pt(p2[0], p2[1])}`;
  }
  return d + (closed ? 'Z' : '');
}

function blobPts(r, cx, cy, rx, ry, n = 10, jit = 0.15) {
  const pts = [];
  const ph = r.range(0, Math.PI * 2);
  for (let i = 0; i < n; i++) {
    const a = ph + (i / n) * Math.PI * 2 + r.range(-0.2, 0.2) * ((Math.PI * 2) / n);
    const k = 1 + r.range(-jit, jit);
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  return pts;
}
const blob = (r, cx, cy, rx, ry, n, jit) => smooth(blobPts(r, cx, cy, rx, ry, n, jit), true);
const polyD = (pts) => 'M' + pts.map((p) => pt(p[0], p[1])).join('L') + 'Z';
const lineD = (pts) => 'M' + pts.map((p) => pt(p[0], p[1])).join('L');
/** A brush-stroke shaped lens. */
const lens = (x, y, w, h) => `M${pt(x - w / 2, y)}Q${pt(x, y - h)} ${pt(x + w / 2, y)}Q${pt(x, y + h)} ${pt(x - w / 2, y)}Z`;

const XS = [];
for (let x = -220; x <= 1420; x += 16) XS.push(x);
/** Closed area between two functions of x. */
function band(fa, fb, x0 = -220, x1 = 1420) {
  const xs = XS.filter((x) => x >= x0 && x <= x1);
  let d = 'M' + xs.map((x) => pt(x, fa(x))).join('L');
  for (let i = xs.length - 1; i >= 0; i--) d += 'L' + pt(xs[i], fb(xs[i]));
  return d + 'Z';
}

let uid = 0; // per-image counter for clipPath ids (reset in buildSVG)

// ───────────────────────────── camera ─────────────────────────────
// The "world" is drawn on a ~1200x900 canvas; each photo is a 4:3 crop of it.
// Ground-plane perspective: a point at lateral X metres, depth Z metres and
// height h metres lands at (cx + F*X/Z, HY + F*(HC-h)/Z).

const F = 1040;
const HC = 1.7;
const prj = (S, X, Z, h = 0) => [S.cx + (F * X) / Z, S.HY + (F * (HC - h)) / Z];
const persp = (S, y) => Math.max(0, (y - S.HY) / 600);
const itemScale = (S, y) => 0.2 + 1.1 * persp(S, y);

const FRAMES = {
  'heavy-1': { w: 1090, x: 50, y: 30 },
  'heavy-2': { w: 830, x: 185, y: 245 },
  'medium-1': { w: 1060, x: 110, y: 55 },
  'medium-2': { w: 890, x: 60, y: 205 },
  'light-1': { w: 1100, x: -10, y: 38 },
  'light-2': { w: 800, x: 330, y: 262 },
  clean: { w: 1180, x: 10, y: 8 },
};
const VARIANTS = Object.keys(FRAMES);

function cropFor(S, variant) {
  const f = { ...FRAMES[variant], ...((S.frames && S.frames[variant]) || {}) };
  return { x: f.x, y: f.y, w: f.w, h: f.w * 0.75 };
}

// ───────────────────────────── litter items ─────────────────────────────
// Each returns { svg, rx, ry, h, q, rot }: art centred on the origin in
// "units" (a PET bottle is 100 units long), half-extents, height off the
// ground (drives the cast shadow), vertical squash and max rotation in degrees.

const BRIGHT = ['#D9483B', '#E8892F', '#2F6FB0', '#F4F2EA', '#3E9A62', '#E8C53B', '#49B3C4', '#E77FA0'];

function itemBottle(r) {
  const t = r.pick(['clear', 'clear', 'blue', 'blue', 'green']);
  const body = { clear: '#D9E9EA', blue: '#9FCBE0', green: '#A5D0AC' }[t];
  const edge = { clear: '#7FA5AD', blue: '#4F8FB0', green: '#56946C' }[t];
  const cap = r.pick(['#D9483B', '#2F6FB0', '#F4F2EA', '#E8892F', '#3E9A62', null]);
  const bandC = r.chance(0.5) ? r.pick(['#F4F1E8', '#BFD8EA', '#E9D36B', '#E79A8E', '#A9D4B8']) : null;
  const crushed = r.chance(0.3);
  const d = crushed
    ? 'M-44,-14 L-22,-15 L-8,-9 L6,-14 L14,-14 C25,-14 29,-7 36,-6.5 L43,-6.5 L43,6.5 L36,6.5 C29,7 25,14 14,14 L4,13 L-10,8 L-24,14 L-44,14 Q-50,14 -50,8 L-50,-8 Q-50,-14 -44,-14 Z'
    : 'M-44,-15 L14,-15 C25,-15 29,-7 36,-6.5 L43,-6.5 L43,6.5 L36,6.5 C29,7 25,15 14,15 L-44,15 Q-50,15 -50,9 L-50,-9 Q-50,-15 -44,-15 Z';
  let s = `<path d="${d}" fill="${body}" fill-opacity=".9" stroke="${edge}" stroke-width="1.8" stroke-linejoin="round"/>`;
  if (bandC && !crushed) s += `<rect x="-32" y="-14" width="26" height="28" fill="${bandC}" fill-opacity=".92"/>`;
  s += `<path d="M-47,7 L14,7 C22,7 27,5 34,4 L34,6 C29,7 25,13.5 14,13.5 L-44,13.5 Q-48,13 -47,7 Z" fill="${edge}" fill-opacity=".4"/>`;
  s += `<path d="M-40,-13 V13 M9,-13 V13" stroke="${edge}" stroke-width="1.1" stroke-opacity=".55" fill="none"/>`;
  s += `<path d="M-42,-9 L10,-9" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-opacity=".85"/>`;
  if (cap) s += `<rect x="42" y="-7.5" width="8.5" height="15" rx="1.8" fill="${cap}" stroke="${darken(cap, 0.35)}" stroke-width="1"/>`;
  return { svg: s, rx: 50, ry: 15, h: 13, q: 0.86, rot: 180 };
}

function itemGlass(r) {
  const c = r.pick(['#4F7F4C', '#3F6E46', '#8B5A2B', '#7A4A22', '#5E8F7A']);
  const d = 'M-44,-13 L0,-13 C11,-13 15,-6 24,-5.5 L45,-5.5 L45,-7 L50,-7 L50,7 L45,7 L45,5.5 L24,5.5 C15,6 11,13 0,13 L-44,13 Q-50,13 -50,7 L-50,-7 Q-50,-13 -44,-13 Z';
  let s = `<path d="${d}" fill="${c}" stroke="${darken(c, 0.4)}" stroke-width="1.5" stroke-linejoin="round"/>`;
  s += `<path d="M-47,5 L0,5 C9,5 14,3 22,2.5 L22,5 C15,6 11,12 0,12 L-44,12 Q-48,11 -47,5 Z" fill="${darken(c, 0.5)}" fill-opacity=".5"/>`;
  if (r.chance(0.45)) s += `<rect x="-34" y="-12.5" width="22" height="25" fill="#E9E2CC" fill-opacity=".9"/>`;
  s += `<path d="M-42,-8 L-2,-8 M22,-3 L42,-3" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-opacity=".55"/>`;
  return { svg: s, rx: 50, ry: 13, h: 12, q: 0.86, rot: 180 };
}

function itemCup(r) {
  const c = r.pick(['#F4F2EA', '#F4F2EA', '#D8504A', '#E4EEF0', '#BFD9E6', '#F0B44C']);
  const e = darken(c, 0.32);
  let s = '';
  if (r.chance(0.4)) {
    const sc = r.pick(['#D9483B', '#2F6FB0', '#3E9A62', '#1f2a30', '#E8C53B']);
    s += `<path d="M22,-3 L62,-17" stroke="${sc}" stroke-width="4" stroke-linecap="round"/>`;
  }
  s += `<path d="M-30,-13 L28,-21 L28,21 L-30,13 Q-35,0 -30,-13 Z" fill="${c}" stroke="${e}" stroke-width="1.4" stroke-linejoin="round"/>`;
  s += `<path d="M-31,5 L28,10 L28,21 L-30,13 Z" fill="${e}" fill-opacity=".28"/>`;
  s += `<path d="M-24,-8.5 L20,-14" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-opacity=".7"/>`;
  s += `<ellipse cx="28" cy="0" rx="7.5" ry="21" fill="${darken(c, 0.18)}" stroke="${lighten(c, 0.5)}" stroke-width="2"/>`;
  s += `<ellipse cx="29" cy="1" rx="4.6" ry="16.5" fill="${darken(c, 0.5)}" fill-opacity=".75"/>`;
  return { svg: s, rx: 36, ry: 22, h: 18, q: 0.9, rot: 180 };
}

function itemStraw(r) {
  const c = r.pick(['#D9483B', '#2F6FB0', '#F4F2EA', '#3E9A62', '#E8C53B', '#1f2a30', '#E77FA0']);
  const d = 'M-38,2 L16,0 L34,-13';
  let s = `<path d="${d}" fill="none" stroke="${darken(c, 0.35)}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/>`;
  s += `<path d="${d}" fill="none" stroke="${c}" stroke-width="4.2" stroke-linecap="round" stroke-linejoin="round"/>`;
  s += `<path d="M-36,1 L15,-1" fill="none" stroke="#fff" stroke-width="1.2" stroke-opacity=".6" stroke-linecap="round"/>`;
  return { svg: s, rx: 38, ry: 9, h: 3, q: 0.8, rot: 180 };
}

function itemBag(r) {
  const c = r.pick(['#F7F4EC', '#F7F4EC', '#D2E5EF', '#C5DBEC', '#F1DADD', '#F0E9C9', '#DCEADF']);
  const sh = mix(c, '#5F7C8C', 0.45);
  let s = '';
  for (const h of ['M24,-8 C44,-36 68,-26 46,-4', 'M26,8 C52,6 66,28 40,19']) {
    s += `<path d="${h}" fill="none" stroke="${sh}" stroke-width="8.4" stroke-linecap="round"/><path d="${h}" fill="none" stroke="${c}" stroke-width="5.6" stroke-linecap="round"/>`;
  }
  s += `<path d="${blob(r, -6, 0, 42, 26, 11, 0.22)}" fill="${c}" stroke="${sh}" stroke-width="1.6"/>`;
  s += `<path d="${blob(r, -8, 12, 30, 9, 8, 0.2)}" fill="${sh}" fill-opacity=".32"/>`;
  for (let i = 0; i < 6; i++) {
    const a = Math.PI + r.range(-1.1, 1.1);
    const l = r.range(26, 56);
    const ex = 26 + Math.cos(a) * l;
    const ey = Math.sin(a) * l * 0.5;
    const mx = 26 + Math.cos(a) * l * 0.5 + r.range(-6, 6);
    const my = Math.sin(a) * l * 0.28 + r.range(-5, 5);
    s += `<path d="M26,0 Q${pt(mx, my)} ${pt(ex, ey)}" fill="none" stroke="${sh}" stroke-width="1.6" stroke-opacity=".7" stroke-linecap="round"/>`;
  }
  s += `<path d="${blob(r, -16, -9, 13, 6, 7, 0.25)}" fill="#fff" fill-opacity=".8"/>`;
  s += `<circle cx="27" cy="0" r="4.6" fill="${sh}" fill-opacity=".6"/>`;
  return { svg: s, rx: 54, ry: 30, h: 14, q: 0.9, rot: 35 };
}

function itemWrapper(r) {
  const c = r.pick(['#D9483B', '#E8892F', '#E8C53B', '#2F6FB0', '#4FA36B', '#8E5BA6', '#C9CED1', '#E77FA0']);
  const zig = (x, dir) => {
    const p = [];
    for (let i = 0; i <= 8; i++) p.push([x + (i % 2 ? dir * 3 : 0), -17 + i * 4.25]);
    return p;
  };
  const j = () => r.range(-2.5, 2.5);
  const pts = [...zig(-28, 1).reverse(), [-14, -19 + j()], [0, -16 + j()], [14, -19 + j()], ...zig(28, -1), [14, 18 + j()], [0, 16 + j()], [-14, 19 + j()]];
  let s = `<path d="${polyD(pts)}" fill="${c}" stroke="${darken(c, 0.35)}" stroke-width="1.1" stroke-linejoin="round"/>`;
  if (r.chance(0.6)) s += `<path d="M-24,-5 L24,-6 L24,5 L-24,6 Z" fill="${lighten(c, 0.6)}" fill-opacity=".85"/>`;
  else s += `<circle cx="2" cy="0" r="9" fill="${lighten(c, 0.6)}" fill-opacity=".85"/>`;
  s += `<path d="M-12,-18 L0,-16 L-13,18 L-23,18 Z" fill="#fff" fill-opacity=".28"/>`;
  s += `<path d="M8,-17 L4,0 L11,17" fill="none" stroke="${darken(c, 0.4)}" stroke-width="1.1" stroke-opacity=".5"/>`;
  if (r.chance(0.35)) s += `<path d="M28,-17 L18,-12 L22,-4 L15,3 L28,6 Z" fill="#D9DDDD" stroke="#9CA3A4" stroke-width=".8"/>`;
  return { svg: s, rx: 30, ry: 20, h: 3, q: 0.8, rot: 180 };
}

function itemFoamBox(r) {
  const tray = (x, rot) =>
    `<g transform="translate(${x} 0) rotate(${num(rot)})"><rect x="-22" y="-18" width="44" height="42" rx="6" fill="#C9C6B9"/><rect x="-22" y="-22" width="44" height="42" rx="6" fill="#F8F6EF" stroke="#ACA99C" stroke-width="1.3"/><rect x="-16.5" y="-16.5" width="33" height="31" rx="4" fill="#E2DFD3"/><rect x="-16.5" y="-16.5" width="33" height="6.5" rx="3" fill="#C4C1B4"/></g>`;
  let s = tray(-23, r.range(-4, 4)) + tray(23, r.range(-12, 12));
  if (r.chance(0.5)) s += `<path d="${blob(r, -24, 2, 8, 5, 6, 0.3)}" fill="#C98F4A" fill-opacity=".55"/>`;
  return { svg: s, rx: 48, ry: 25, h: 9, q: 0.8, rot: 30 };
}

function itemFoam(r) {
  const R = r.range(15, 34);
  const k = r.int(5, 7);
  const ph = r.range(0, 6.28);
  const pts = [];
  for (let i = 0; i < k; i++) {
    const a = ph + (i / k) * Math.PI * 2 + r.range(-0.25, 0.25);
    const rad = R * r.range(0.62, 1.12);
    pts.push([Math.cos(a) * rad * 1.25, Math.sin(a) * rad * 0.8]);
  }
  const th = R * 0.34;
  let s = '';
  for (let o = th; o > 0; o -= 1.6) s += `<path d="${polyD(pts.map((p) => [p[0], p[1] + o]))}" fill="#C6C4B8" stroke="#A9A79B" stroke-width=".8" stroke-linejoin="round"/>`;
  s += `<path d="${polyD(pts)}" fill="#FAF9F4" stroke="#B3B1A5" stroke-width="1.1" stroke-linejoin="round"/>`;
  for (let i = 0; i < 9; i++) s += `<circle cx="${num(r.range(-0.6, 0.6) * R)}" cy="${num(r.range(-0.4, 0.4) * R)}" r="${num(r.range(0.8, 1.6))}" fill="#D4D2C8"/>`;
  return { svg: s, rx: R * 1.3, ry: R * 0.95, h: 8, q: 0.9, rot: 180 };
}

function itemCap(r) {
  const c = r.pick(BRIGHT);
  let s = `<ellipse cx="0" cy="3" rx="8.5" ry="6.6" fill="${darken(c, 0.35)}"/>`;
  s += `<ellipse cx="0" cy="0" rx="8.5" ry="6.4" fill="${c}" stroke="${darken(c, 0.3)}" stroke-width=".8"/>`;
  s += `<ellipse cx="0" cy="0" rx="5.6" ry="4" fill="none" stroke="${lighten(c, 0.45)}" stroke-width="1.3"/>`;
  return { svg: s, rx: 9, ry: 8, h: 3, q: 1, rot: 0 };
}

function shardArt(r, R) {
  const c = r.pick(BRIGHT);
  const k = r.int(3, 6);
  const ph = r.range(0, 6.28);
  const pts = [];
  for (let i = 0; i < k; i++) {
    const a = ph + (i / k) * Math.PI * 2 + r.range(-0.3, 0.3);
    const rad = R * r.range(0.55, 1.15);
    pts.push([Math.cos(a) * rad * 1.2, Math.sin(a) * rad * 0.85]);
  }
  let s = `<path d="${polyD(pts.map((p) => [p[0], p[1] + R * 0.14]))}" fill="${darken(c, 0.45)}" stroke-linejoin="round"/>`;
  s += `<path d="${polyD(pts)}" fill="${c}" stroke="${darken(c, 0.35)}" stroke-width=".9" stroke-linejoin="round"/>`;
  s += `<path d="${polyD([[0, 0], pts[0], pts[1]])}" fill="#fff" fill-opacity=".3"/>`;
  return { svg: s, rx: R * 1.25, ry: R * 0.95 };
}
function itemFragment(r) {
  return { ...shardArt(r, r.range(6, 12)), h: 2, q: 0.9, rot: 180 };
}
function itemShard(r) {
  return { ...shardArt(r, r.range(15, 27)), h: 4, q: 0.88, rot: 180 };
}

function itemFlipflop(r) {
  const c = r.pick(['#2F78B7', '#E0607E', '#E8C53B', '#3E9A62', '#2B3338', '#E8892F', '#49B3C4', '#F2EFE6']);
  const strap = r.pick(['#F4F2EA', '#22302f', '#D9483B', '#2F6FB0', '#E8C53B'].filter((x) => x !== c));
  const sole = 'M-40,-2 C-40,-12 -30,-13.5 -18,-11.5 C-6,-9.5 4,-17 20,-17 C36,-17 43,-8 43,1 C43,11 34,17 20,16 C6,15 -6,10 -18,11.5 C-30,13 -40,8 -40,-2 Z';
  let s = `<path d="${sole}" transform="translate(0 4.5)" fill="${darken(c, 0.5)}"/>`;
  s += `<path d="${sole}" fill="${c}" stroke="${darken(c, 0.35)}" stroke-width="1.1"/>`;
  s += `<path d="${sole}" transform="scale(.8)" fill="none" stroke="${lighten(c, 0.4)}" stroke-width="1.2" stroke-opacity=".6"/>`;
  s += `<path d="M27,-1 C15,-11 1,-15 -9,-12.5 M27,-1 C15,8 3,12.5 -7,11.5" fill="none" stroke="${darken(strap, 0.35)}" stroke-width="6" stroke-linecap="round"/>`;
  s += `<path d="M27,-1 C15,-11 1,-15 -9,-12.5 M27,-1 C15,8 3,12.5 -7,11.5" fill="none" stroke="${strap}" stroke-width="4.2" stroke-linecap="round"/>`;
  s += `<circle cx="27" cy="-1" r="3" fill="${strap}" stroke="${darken(strap, 0.4)}" stroke-width=".8"/>`;
  return { svg: s, rx: 43, ry: 19, h: 5, q: 0.82, rot: 180 };
}

function itemNet(r) {
  const c = r.pick(['#3F8F6A', '#2F8C7E', '#4C9A5A', '#3C7FA0', '#5B8F4E']);
  const dk = darken(c, 0.4);
  const id = 'c' + uid++;
  const pts = blobPts(r, 0, 0, 62, 34, 12, 0.28);
  const d = smooth(pts, true);
  let s = '';
  // loose strands trailing off
  for (let i = 0; i < 3; i++) {
    const p = r.pick(pts);
    const ex = p[0] * r.range(1.25, 1.6) + r.range(-10, 10);
    const ey = p[1] * r.range(1.25, 1.6) + r.range(-6, 6);
    s += `<path d="M${pt(p[0] * 0.8, p[1] * 0.8)} Q${pt(p[0] * 1.2 + r.range(-12, 12), p[1] * 1.1 + r.range(-10, 10))} ${pt(ex, ey)}" fill="none" stroke="${dk}" stroke-width="2.2" stroke-linecap="round"/>`;
  }
  s += `<clipPath id="${id}"><path d="${d}"/></clipPath>`;
  s += `<path d="${d}" fill="${c}" fill-opacity=".62"/>`;
  let mesh = '';
  for (let i = -120; i <= 120; i += 8.5) mesh += `M${num(i - 42)},-46 L${num(i + 42)},46 M${num(i + 42)},-46 L${num(i - 42)},46 `;
  s += `<g clip-path="url(#${id})">`;
  for (let i = 0; i < 4; i++) s += `<path d="${blob(r, r.range(-40, 40), r.range(-16, 18), r.range(14, 30), r.range(6, 13), 8, 0.3)}" fill="${dk}" fill-opacity=".4"/>`;
  s += `<path d="${mesh}" stroke="${dk}" stroke-width="1.6" fill="none" stroke-opacity=".9"/>`;
  s += `<path d="${blob(r, -14, -12, 26, 9, 8, 0.3)}" fill="${lighten(c, 0.5)}" fill-opacity=".35"/>`;
  s += `</g>`;
  s += `<path d="${d}" fill="none" stroke="${dk}" stroke-width="3.2" stroke-linejoin="round"/>`;
  // small floats strung along one edge
  const fc = r.pick(['#E8892F', '#F4F2EA', '#E8C53B']);
  for (let i = 0; i < 3; i++) {
    const p = pts[(i * 2 + 1) % pts.length];
    s += `<ellipse cx="${num(p[0])}" cy="${num(p[1])}" rx="6.5" ry="4.5" fill="${fc}" stroke="${darken(fc, 0.4)}" stroke-width="1"/>`;
  }
  return { svg: s, rx: 70, ry: 40, h: 12, q: 0.82, rot: 25 };
}

function itemRope(r) {
  const c = r.pick(['#2F6FB0', '#E8892F', '#D9B23B', '#3E9A62', '#E9E4D2', '#C9483B']);
  const p1 = r.range(0, 6.28);
  const p2 = r.range(0, 6.28);
  const pts = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    pts.push([-52 + 104 * t + 16 * Math.sin(t * Math.PI * 4 + p1), 20 * Math.sin(t * Math.PI * 3 + p2) * (1 - 0.3 * t)]);
  }
  const d = smooth(pts);
  let s = `<path d="${d}" fill="none" stroke="${darken(c, 0.45)}" stroke-width="8" stroke-linecap="round"/>`;
  s += `<path d="${d}" fill="none" stroke="${c}" stroke-width="5.6" stroke-linecap="round"/>`;
  s += `<path d="${d}" fill="none" stroke="${lighten(c, 0.55)}" stroke-width="5.6" stroke-dasharray="2.4 5.2" stroke-opacity=".6"/>`;
  const a = pts[0];
  const b = pts[pts.length - 1];
  s += `<path d="M${pt(a[0], a[1])} l-9,-5 M${pt(a[0], a[1])} l-10,1 M${pt(a[0], a[1])} l-8,6 M${pt(b[0], b[1])} l9,-5 M${pt(b[0], b[1])} l10,1 M${pt(b[0], b[1])} l8,6" stroke="${c}" stroke-width="1.6" stroke-linecap="round" fill="none"/>`;
  return { svg: s, rx: 62, ry: 26, h: 4, q: 0.8, rot: 180 };
}

function itemBuoy(r) {
  const c = r.pick(['#E8632F', '#E8892F', '#D9483B', '#E89A3B', '#F0C23B', '#E6694E']);
  const rc = r.pick(['#2F6FB0', '#C9BFA5', '#3E9A62']);
  let s = `<path d="M0,-24 C${num(r.range(-30, 30))},-46 ${num(r.range(-52, -30))},-30 ${num(r.range(-58, -40))},-${num(r.range(2, 14))}" fill="none" stroke="${darken(rc, 0.4)}" stroke-width="5" stroke-linecap="round"/>`;
  s += `<path d="M0,-24 C0,-40 -40,-30 -48,-8" fill="none" stroke="${rc}" stroke-width="0" />`;
  s += `<rect x="-6" y="-31" width="12" height="10" rx="2.5" fill="${darken(c, 0.45)}"/>`;
  s += `<circle cx="0" cy="0" r="24" fill="${c}" stroke="${darken(c, 0.35)}" stroke-width="1.4"/>`;
  s += `<path d="M-22.6,8 A24,24 0 0 0 22.6,8 A34,34 0 0 1 -22.6,8 Z" fill="${darken(c, 0.5)}" fill-opacity=".5"/>`;
  s += `<path d="M-24,0 Q0,8 24,0" fill="none" stroke="${darken(c, 0.4)}" stroke-width="1.3" stroke-opacity=".5"/>`;
  s += `<ellipse cx="-8" cy="-11" rx="7.5" ry="5" fill="#fff" fill-opacity=".6" transform="rotate(-25 -8 -11)"/>`;
  return { svg: s, rx: 27, ry: 26, h: 24, q: 1, rot: 25 };
}

function itemFloat(r) {
  const c = r.pick(['#F4F0E2', '#E8892F', '#F0C23B', '#F4F0E2']);
  const rc = r.pick(['#2F6FB0', '#3E9A62', '#C9BFA5']);
  let s = `<path d="M-46,3 C-34,-6 -30,2 -22,0 M22,0 C32,-3 36,7 48,-2" fill="none" stroke="${darken(rc, 0.25)}" stroke-width="4.4" stroke-linecap="round"/>`;
  s += `<rect x="-24" y="-12" width="48" height="24" rx="11" fill="${c}" stroke="${darken(c, 0.38)}" stroke-width="1.4"/>`;
  s += `<path d="M-20,5 L20,5 Q22,11 14,11.5 L-14,11.5 Q-22,11 -20,5 Z" fill="${darken(c, 0.5)}" fill-opacity=".35"/>`;
  s += `<path d="M-15,-6 L12,-6" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-opacity=".7"/>`;
  s += `<path d="M-8,-12 V12 M8,-12 V12" stroke="${darken(c, 0.4)}" stroke-width="1" stroke-opacity=".4"/>`;
  return { svg: s, rx: 46, ry: 14, h: 10, q: 0.9, rot: 180 };
}

function itemCan(r) {
  const bandC = r.pick(['#C8473C', '#3E8E5C', '#2F6FB0', '#D9A93B', null, null]);
  const crushed = r.chance(0.4);
  const body = crushed ? 'M-24,-13 L-7,-12 L0,-6.5 L7,-12 L22,-13 L22,13 L7,12 L0,8.5 L-8,12 L-24,13 Q-27,0 -24,-13 Z' : 'M-24,-13 L22,-13 L22,13 L-24,13 Q-27,0 -24,-13 Z';
  let s = `<path d="${body}" fill="#C6CCCE" stroke="#7F898D" stroke-width="1.3" stroke-linejoin="round"/>`;
  if (bandC) s += crushed ? `<path d="M-17,-12.4 L-7,-12 L0,-6.5 L7,-12 L13,-12.4 L13,12.3 L7,12 L0,8.5 L-8,12 L-17,12.5 Z" fill="${bandC}" fill-opacity=".9"/>` : `<rect x="-17" y="-13" width="30" height="26" fill="${bandC}" fill-opacity=".9"/>`;
  s += `<path d="M-24,6 L22,6 L22,13 L-24,13 Z" fill="#4F5A5F" fill-opacity=".3"/>`;
  s += `<path d="M-20,-7.5 L17,-7.5" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-opacity=".75"/>`;
  s += `<ellipse cx="22" cy="0" rx="4.8" ry="13" fill="#DDE1E2" stroke="#7F898D" stroke-width="1.2"/>`;
  s += `<ellipse cx="22.6" cy="-3.5" rx="1.9" ry="4" fill="#3b4347"/>`;
  return { svg: s, rx: 27, ry: 14, h: 12, q: 0.88, rot: 180 };
}

function itemJug(r) {
  const c = r.pick(['#3D78B5', '#E9E4D6', '#D9A93B', '#3E9A82']);
  const e = darken(c, 0.4);
  let s = `<rect x="33" y="-22" width="13" height="13" rx="2" fill="#D9483B" stroke="#8a2f28" stroke-width="1"/>`;
  s += `<rect x="-42" y="-27" width="78" height="54" rx="9" fill="${c}" stroke="${e}" stroke-width="1.6"/>`;
  s += `<path d="M-42,12 L36,12 L36,18 Q36,27 27,27 L-33,27 Q-42,27 -42,18 Z" fill="${e}" fill-opacity=".35"/>`;
  s += `<rect x="4" y="-21" width="25" height="11" rx="5" fill="${darken(c, 0.55)}"/>`;
  s += `<path d="M-32,-14 L-6,14 M-6,-14 L-32,14" stroke="${e}" stroke-width="2" stroke-opacity=".4" fill="none"/>`;
  s += `<path d="M-34,-21 L-4,-21" stroke="#fff" stroke-width="3" stroke-linecap="round" stroke-opacity=".6"/>`;
  return { svg: s, rx: 46, ry: 29, h: 22, q: 0.9, rot: 30 };
}

function itemTyre(r, sand) {
  let s = `<path d="M-78,0 A78,40 0 0 0 78,0 L78,24 A78,40 0 0 1 -78,24 Z" fill="#232628"/>`;
  for (let a = 12; a <= 168; a += 9) {
    const x = 78 * Math.cos((a * Math.PI) / 180);
    const y = 40 * Math.sin((a * Math.PI) / 180);
    s += `<path d="M${pt(x, y + 4)} L${pt(x * 0.985, y + 22)}" stroke="#40464a" stroke-width="3" stroke-linecap="round"/>`;
  }
  s += `<ellipse cx="0" cy="0" rx="78" ry="40" fill="#33383b" stroke="#1c1f21" stroke-width="1.5"/>`;
  s += `<path d="M-70,-12 A78,40 0 0 1 20,-38" fill="none" stroke="#6a7277" stroke-width="4" stroke-linecap="round" stroke-opacity=".8"/>`;
  s += `<ellipse cx="0" cy="1" rx="50" ry="23" fill="none" stroke="#4a5055" stroke-width="2"/>`;
  s += `<ellipse cx="0" cy="2" rx="44" ry="20" fill="#16181a"/>`;
  s += `<ellipse cx="2" cy="10" rx="38" ry="12" fill="${darken(sand, 0.3)}"/>`;
  s += `<path d="${blob(r, -30, 56, 70, 15, 11, 0.14)}" fill="${sand}"/>`;
  s += `<path d="${blob(r, -40, 47, 40, 4.5, 8, 0.2)}" fill="${lighten(sand, 0.4)}" fill-opacity=".75"/>`;
  return { svg: s, rx: 82, ry: 46, h: 22, q: 1, rot: 0, noContact: true };
}

function itemSack(r, c) {
  const e = darken(c, 0.45);
  let s = `<path d="M-9,-25 C-20,-42 -5,-45 0,-31 C5,-45 20,-42 9,-25 Z" fill="${lighten(c, 0.12)}" stroke="${e}" stroke-width="1.2"/>`;
  s += `<path d="M-31,27 C-42,6 -32,-21 -9,-26 C-4,-29 4,-29 9,-26 C32,-21 42,6 31,27 C16,33 -16,33 -31,27 Z" fill="${c}" stroke="${e}" stroke-width="1.4"/>`;
  s += `<path d="M-31,27 C-36,16 -34,8 -30,2 C-20,22 14,26 34,10 C35,17 34,22 31,27 C16,33 -16,33 -31,27 Z" fill="${e}" fill-opacity=".45"/>`;
  s += `<path d="${blob(r, -13, -6, 8, 14, 7, 0.25)}" fill="${lighten(c, 0.4)}" fill-opacity=".5"/>`;
  s += `<path d="M0,-27 Q-8,-12 -18,-2 M0,-27 Q4,-10 2,6 M0,-27 Q12,-14 22,-6" fill="none" stroke="${lighten(c, 0.3)}" stroke-width="1.4" stroke-opacity=".55" stroke-linecap="round"/>`;
  s += `<rect x="-6" y="-29.5" width="12" height="5" rx="2" fill="${e}"/>`;
  return { svg: s, rx: 38, ry: 34, h: 30, q: 1, rot: 8 };
}

const ITEMS = {
  bottle: itemBottle,
  glass: itemGlass,
  cup: itemCup,
  straw: itemStraw,
  bag: itemBag,
  wrapper: itemWrapper,
  foambox: itemFoamBox,
  foam: itemFoam,
  cap: itemCap,
  fragment: itemFragment,
  shard: itemShard,
  flipflop: itemFlipflop,
  net: itemNet,
  rope: itemRope,
  buoy: itemBuoy,
  float: itemFloat,
  can: itemCan,
  jug: itemJug,
  tyre: itemTyre,
};
/** Relative size per type (after perspective). */
const SIZE = { bottle: 1, glass: 0.95, cup: 0.85, straw: 0.85, bag: 1.1, wrapper: 0.95, foambox: 1, foam: 1, cap: 1.6, fragment: 1.5, shard: 1.15, flipflop: 1, net: 1.25, rope: 1.05, buoy: 1.05, float: 0.9, can: 1.25, jug: 1.15, tyre: 1.5 };

// ───────────────────────────── backdrop pieces ─────────────────────────────

const GREENS = ['#3F7A54', '#356B49', '#4E8A5E', '#5C9666', '#2F6245'];
const ROCK = { base: '#B9AD9C', dark: '#8A8072', light: '#D9CFBF', streak: '#5F574D' };
const DARKROCK = { base: '#7C7366', dark: '#544E46', light: '#A39888', streak: '#3d3832' };

/** One arching coconut frond: a rib with a comb of drooping leaflets. */
function frond(tx, ty, a, len, col, rib) {
  const dir = Math.cos(a) >= 0 ? 1 : -1;
  const reach = Math.max(Math.abs(Math.cos(a)), 0.34) * len * dir;
  const p0 = [tx, ty];
  const p1 = [tx + reach, ty + Math.sin(a) * len * 0.55 + len * 0.4];
  const c = [tx + reach * 0.45, ty + Math.sin(a) * len * 0.78 - len * 0.14];
  if (len < 38) {
    return `<path d="M${pt(p0[0], p0[1])}Q${pt(c[0], c[1])} ${pt(p1[0], p1[1])}Q${pt(c[0] + reach * 0.1, c[1] + len * 0.34)} ${pt(p0[0], p0[1])}Z" fill="${col}"/>`;
  }
  const M = Math.round(clamp(len / 5.2, 9, 30));
  let d = '';
  for (let i = 1; i <= M; i++) {
    const t = i / (M + 1);
    const mt = 1 - t;
    const x = mt * mt * p0[0] + 2 * mt * t * c[0] + t * t * p1[0];
    const y = mt * mt * p0[1] + 2 * mt * t * c[1] + t * t * p1[1];
    let dx = 2 * mt * (c[0] - p0[0]) + 2 * t * (p1[0] - c[0]);
    let dy = 2 * mt * (c[1] - p0[1]) + 2 * t * (p1[1] - c[1]);
    const l = Math.hypot(dx, dy) || 1;
    dx /= l;
    dy /= l;
    const L = len * 0.24 * Math.pow(Math.sin(Math.PI * (0.07 + 0.9 * t)), 0.8);
    for (const side of [1, -1]) {
      let vx = -dy * side + dx * 0.6;
      let vy = dx * side + dy * 0.6 + 0.55;
      const vl = Math.hypot(vx, vy) || 1;
      const k = (L * (vy > 0 ? 1 : 0.7)) / vl;
      d += `M${pt(x, y)}l${num(vx * k)},${num(vy * k)}`;
    }
  }
  const sw = len * 0.024 + 0.9;
  return `<path d="${d}" fill="none" stroke="${col}" stroke-width="${num(sw)}" stroke-linecap="round"/><path d="M${pt(p0[0], p0[1])}Q${pt(c[0], c[1])} ${pt(p1[0], p1[1])}" fill="none" stroke="${rib}" stroke-width="${num(sw * 0.9)}" stroke-linecap="round"/>`;
}

/** Coconut palm. o.tx/o.ty place the crown explicitly; o.curve 'out' = leaning trunk. */
function palm(r, bx, by, h, o = {}) {
  const tx = o.tx ?? bx + (o.lean ?? r.range(-0.14, 0.14)) * h;
  const ty = o.ty ?? by - h;
  const out = o.curve === 'out';
  const cxp = out ? bx + (tx - bx) * 0.62 : bx + (tx - bx) * 0.1;
  const cyp = out ? by - (by - ty) * 0.22 : by - (by - ty) * 0.55;
  const w0 = o.w ?? Math.max(3, h * 0.05);
  const Q = (t) => [(1 - t) * (1 - t) * bx + 2 * (1 - t) * t * cxp + t * t * tx, (1 - t) * (1 - t) * by + 2 * (1 - t) * t * cyp + t * t * ty];
  const dQ = (t) => [2 * (1 - t) * (cxp - bx) + 2 * t * (tx - cxp), 2 * (1 - t) * (cyp - by) + 2 * t * (ty - cyp)];
  const L = [];
  const R = [];
  const N = 12;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const [x, y] = Q(t);
    const [dx, dy] = dQ(t);
    const l = Math.hypot(dx, dy) || 1;
    const w = w0 * (1 - 0.5 * t) * (i === 0 ? 1.5 : 1);
    L.push([x + (-dy / l) * w * 0.5, y + (dx / l) * w * 0.5]);
    R.push([x - (-dy / l) * w * 0.5, y - (dx / l) * w * 0.5]);
  }
  const trunk = o.trunk || '#8C7659';
  let s = `<path d="${lineD(L)}L${R.slice().reverse().map((p) => pt(p[0], p[1])).join('L')}Z" fill="${trunk}"/>`;
  s += `<path d="${lineD(R)}" fill="none" stroke="${darken(trunk, 0.4)}" stroke-width="${num(w0 * 0.3)}" stroke-opacity=".55"/>`;
  if (h > 90) {
    let rings = '';
    for (let i = 1; i < 22; i++) {
      const t = i / 22;
      const [x, y] = Q(t);
      const [dx, dy] = dQ(t);
      const l = Math.hypot(dx, dy) || 1;
      const w = w0 * (1 - 0.5 * t) * 0.5;
      rings += `M${pt(x + (-dy / l) * w, y + (dx / l) * w)}L${pt(x - (-dy / l) * w, y - (dx / l) * w)}`;
    }
    s += `<path d="${rings}" stroke="${darken(trunk, 0.45)}" stroke-width="${num(Math.max(0.8, w0 * 0.1))}" stroke-opacity=".4" fill="none"/>`;
  }
  const fl = o.frond ?? h * 0.4;
  const n = o.n ?? (h > 120 ? 11 : 8);
  const fr = [];
  for (let i = 0; i < n; i++) {
    const a = ((-205 + (i + 0.5) * (230 / n) + r.range(-7, 7)) * Math.PI) / 180;
    fr.push({ a, k: Math.sin(a), len: fl * r.range(0.85, 1.12) });
  }
  fr.sort((p, q) => q.k - p.k);
  fr.forEach((f, i) => {
    const col = i < n * 0.3 ? GREENS[4] : i < n * 0.65 ? r.pick([GREENS[0], GREENS[1]]) : r.pick([GREENS[2], GREENS[3], GREENS[0]]);
    s += frond(tx, ty, f.a, f.len, col, darken(col, 0.25));
  });
  s += `<circle cx="${num(tx)}" cy="${num(ty)}" r="${num(fl * 0.07 + 1)}" fill="${GREENS[4]}"/>`;
  if (h > 110) for (let i = 0; i < 3; i++) s += `<circle cx="${num(tx + r.range(-0.03, 0.03) * h)}" cy="${num(ty + r.range(0.012, 0.04) * h)}" r="${num(h * 0.014 + 1)}" fill="#6B5236"/>`;
  return s;
}

/** Lumpy tree-canopy skyline following a polyline. */
function canopy(r, pts, size, cols = GREENS) {
  let s = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / (size * 1.1)));
    for (let j = 0; j < n; j++) {
      const t = (j + r()) / n;
      const rad = size * r.range(0.7, 1.3);
      s += `<path d="${blob(r, x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + rad * 0.35, rad * 1.25, rad * 0.8, 8, 0.2)}" fill="${r.pick(cols)}"/>`;
    }
  }
  return s;
}

/** Rounded granite boulder with shading, streaks and a ground shadow. */
function boulder(r, cx, cy, rx, ry, C = ROCK, o = {}) {
  const id = 'c' + uid++;
  const flatY = cy + ry * 0.62;
  const pts = blobPts(r, cx, cy, rx, ry, 10, 0.08).map(([x, y]) => [x, y > flatY ? flatY + (y - flatY) * 0.35 : y]);
  const d = smooth(pts, true);
  let s = '';
  if (!o.noShadow) s += `<ellipse cx="${num(cx + rx * (o.shx ?? 0.14))}" cy="${num(flatY + ry * 0.1)}" rx="${num(rx * 1.06)}" ry="${num(ry * 0.17)}" fill="#3b3323" fill-opacity=".3"/>`;
  s += `<clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" fill="${C.base}"/><g clip-path="url(#${id})">`;
  s += `<path d="${blob(r, cx + rx * 0.3, cy + ry * 0.5, rx * 1.02, ry * 0.62, 9, 0.12)}" fill="${C.dark}" fill-opacity=".55"/>`;
  s += `<path d="${blob(r, cx - rx * 0.28, cy - ry * 0.45, rx * 0.62, ry * 0.4, 9, 0.15)}" fill="${C.light}" fill-opacity=".65"/>`;
  const ns = o.streaks ?? r.int(2, 4);
  for (let i = 0; i < ns; i++) {
    const x = cx + r.range(-0.6, 0.6) * rx;
    const y0 = cy - ry * 1.1;
    const len = ry * r.range(0.8, 1.5);
    const w = rx * r.range(0.025, 0.06);
    s += `<path d="M${pt(x - w, y0)} Q${pt(x + r.range(-w, w), y0 + len * 0.5)} ${pt(x + r.range(-w * 2, w * 2), y0 + len)} Q${pt(x + w * 1.6, y0 + len * 0.5)} ${pt(x + w, y0)} Z" fill="${C.streak}" fill-opacity=".28"/>`;
  }
  if (o.wet) s += `<rect x="${num(cx - rx * 1.3)}" y="${num(flatY - ry * 0.16)}" width="${num(rx * 2.6)}" height="${num(ry)}" fill="#2f3d3a" fill-opacity=".4"/>`;
  s += `</g>`;
  if (o.wet) s += `<path d="${lens(cx, flatY + ry * 0.2, rx * 2.1, ry * 0.07)}" fill="#F6F2E4" fill-opacity=".6"/>`;
  return s;
}

/** Angular dark rock. */
function crag(r, cx, cy, rx, ry, C = DARKROCK) {
  const k = r.int(6, 8);
  const pts = [];
  for (let i = 0; i < k; i++) {
    const a = Math.PI + (i / (k - 1)) * Math.PI; // top arc, left to right
    const rad = r.range(0.72, 1.1);
    pts.push([cx + Math.cos(a) * rx * rad, cy + Math.sin(a) * ry * rad]);
  }
  const base = [[cx + rx * 1.05, cy + ry * 0.25], [cx - rx * 1.05, cy + ry * 0.25]];
  let s = `<path d="${polyD([...pts, ...base])}" fill="${C.base}"/>`;
  const mid = Math.floor(k / 2);
  s += `<path d="${polyD([pts[0], ...pts.slice(1, mid + 1), [cx - rx * 0.1, cy - ry * 0.1], [cx - rx * 0.7, cy + ry * 0.1]])}" fill="${C.light}" fill-opacity=".6"/>`;
  s += `<path d="${polyD([pts[k - 1], [cx + rx * 1.05, cy + ry * 0.25], [cx, cy + ry * 0.25], [cx + rx * 0.3, cy - ry * 0.2]])}" fill="${C.dark}" fill-opacity=".6"/>`;
  return s;
}

/** Row of bushes whose feet sit on fn(x). */
function bushes(r, fn, x0, x1, S, o = {}) {
  let s = '';
  const dir = x1 > x0 ? 1 : -1;
  let x = x0;
  let guard = 0;
  while ((x - x1) * dir < 0 && guard++ < 400) {
    const y = fn(x);
    const hgt = (o.base ?? 8) + (o.k ?? 0.5) * Math.max(0, y - S.HY);
    s += `<path d="${blob(r, x, y - hgt * 0.45, hgt * 0.95, hgt * 0.62, 8, 0.2)}" fill="${r.pick(GREENS)}"/>`;
    if (hgt > 14) s += `<path d="${blob(r, x - hgt * 0.2, y - hgt * 0.7, hgt * 0.5, hgt * 0.28, 7, 0.25)}" fill="${GREENS[3]}" fill-opacity=".7"/>`;
    x += dir * Math.max(5, hgt * 0.9);
  }
  return s;
}

/** Thai longtail boat, bow to the right, origin at the waterline amidships, 200 units long. */
function longtail(r, x, y, len, flip, hull, stripe, tarp) {
  const k = len / 200;
  let s = `<g transform="translate(${num(x)} ${num(y)}) scale(${num2(flip ? -k : k)} ${num2(k)})">`;
  s += `<path d="${lens(0, 13, 250, 7)}" fill="#0c3f4a" fill-opacity=".38"/>`;
  s += `<path d="M-88,-17 L-150,-44" stroke="#3d4347" stroke-width="2.6" stroke-linecap="round"/>`;
  s += `<path d="M-52,-12 V-44 M-4,-12 V-46" stroke="#6a5a48" stroke-width="2.4"/>`;
  s += `<path d="M-64,-45 L10,-48 L8,-41 L-66,-38 Z" fill="${tarp}" stroke="${darken(tarp, 0.35)}" stroke-width="1"/>`;
  s += `<path d="M-102,-10 L-97,6 Q-40,17 40,12 Q78,8 95,-21 L106,-54 L99,-52 Q85,-21 60,-12 Z" fill="${hull}"/>`;
  s += `<path d="M-97,6 Q-40,17 40,12 Q78,8 95,-21 L92,-17 Q74,2 38,6 Q-40,10 -99,0 Z" fill="${darken(hull, 0.45)}" fill-opacity=".7"/>`;
  s += `<path d="M-102,-10 L60,-12 Q85,-21 99,-52" fill="none" stroke="${stripe}" stroke-width="4.5" stroke-linejoin="round"/>`;
  s += `<path d="M-100,-5 L58,-7 Q80,-13 92,-32" fill="none" stroke="#F1ECDD" stroke-width="1.6" stroke-opacity=".85"/>`;
  s += `<rect x="-96" y="-22" width="14" height="11" rx="2" fill="#3d4347"/>`;
  // bow ribbons
  s += `<path d="M97,-41 l9,-2" stroke="#D9483B" stroke-width="4.5"/><path d="M95,-36 l9,-2" stroke="#E8C53B" stroke-width="4"/><path d="M93,-31 l9,-2" stroke="#3E9A62" stroke-width="4"/>`;
  s += `<path d="M103,-41 q6,10 2,22 M101,-36 q8,8 6,18" fill="none" stroke="#D9483B" stroke-width="1.8" stroke-linecap="round"/>`;
  return s + '</g>';
}

// ───────────────────────────── scenes ─────────────────────────────

const BASE_PAL = {
  skyTop: '#A9CBDB',
  skyMid: '#CFE2E3',
  skyLow: '#EEEAD9',
  seaFar: '#0B5C6B',
  seaMid: '#2E8C97',
  seaNear: '#86C4BE',
  foam: '#F6F2E4',
  sandFar: '#EADBB8',
  sandNear: '#D9C292',
  wet: '#BFA57A',
  sheen: '#DDE5DC',
  cloud: '#F8F4EA',
  cloudShade: '#D3DAD8',
};

const inEllipse = (x, y, e, pad = 1) => ((x - e[0]) / (e[2] * pad)) ** 2 + ((y - e[1]) / (e[3] * pad)) ** 2 < 1;

const SCENES = {};

// a — wide sandy bay at sunrise, low green headland on the right
SCENES.a = (() => {
  const HY = 305;
  const shore = (x) => 327 + 235 * Math.pow(Math.max(0, (1000 - x) / 1000), 1.6) + Math.max(0, x - 1000) * 0.03;
  return {
    HY,
    cx: 600,
    pal: { ...BASE_PAL, skyTop: '#B5C8D6', skyMid: '#EFD2C3', skyLow: '#F8CB9F', seaFar: '#2A6878', seaMid: '#4B929A', seaNear: '#A3CBBE', sandFar: '#EBD5B5', sandNear: '#DDBE95', wet: '#C2A182', sheen: '#F4CDB0', cloud: '#F5C3AE', cloudShade: '#C8B2C6' },
    shore,
    wrack: (x) => shore(x) + 14 + 0.34 * (shore(x) - HY),
    light: { dx: 1.5, dy: 0.45 },
    clouds: 'streak',
    sun: { x: 300, y: HY - 34, r: 23, col: '#FFF0C4', glow: '#FFDDA8' },
    frames: { 'heavy-2': { x: 60 }, 'medium-2': { x: 150 }, 'light-2': { x: 300 } },
    sacks: [1050, 600],
    far(sr) {
      const top = [[612, HY + 10], [680, HY - 6], [760, HY - 30], [850, HY - 52], [960, HY - 70], [1060, HY - 78], [1160, HY - 70], [1270, HY - 86], [1440, HY - 70]];
      let s = `<path d="${smooth(top)}L1440,${HY + 30} L1000,${HY + 24} L612,${HY + 10}Z" fill="#4C7C62"/>`;
      s += canopy(sr, top.slice(1), 9, ['#4C7C62', '#4C7C62', '#5A8A6C', '#41705A']);
      for (let i = 0; i < 26; i++) {
        const x = sr.range(660, 1400);
        const u = (x - 612) / 800;
        const ytop = HY + 10 - Math.min(90, 95 * Math.pow(Math.min(1, u), 0.75));
        const y = sr.range(ytop + 8, HY + 12);
        const w = sr.range(22, 60);
        s += `<path d="${blob(sr, x, y, w, w * 0.32, 8, 0.22)}" fill="${sr.chance(0.5) ? '#6C9A75' : '#39664E'}" fill-opacity=".55"/>`;
      }
      s += `<path d="M612,${HY + 10} L1000,${HY + 24} L1440,${HY + 30}" fill="none" stroke="#7A6E5C" stroke-width="5" stroke-opacity=".8"/>`;
      return s;
    },
  };
})();

// b — beach beside a concrete pier, ferry far out
SCENES.b = (() => {
  const HY = 300;
  const cx = 600;
  const shore = (x) => 478 - 0.035 * (x - 600) + 7 * Math.sin(x / 140);
  const A = { X: 7.5, Z: 5 };
  const B = { X: -8, Z: 90 };
  const hw = 1.7;
  const ax = (Z) => A.X + ((B.X - A.X) * (Z - A.Z)) / (B.Z - A.Z);
  const S = {
    HY,
    cx,
    pal: { ...BASE_PAL },
    shore,
    wrack: (x) => shore(x) + 80 + 5 * Math.sin(x / 90),
    light: { dx: -0.7, dy: 0.35 },
    clouds: 'puffy',
    frames: { 'heavy-2': { x: 340 }, 'medium-2': { x: 250 }, 'light-2': { x: 390 } },
    blocked(x, y) {
      if (y <= HY + 4) return true;
      const Z = (F * HC) / (y - HY);
      const X = ((x - cx) * Z) / F;
      return Z >= A.Z - 1 && X > ax(Z) - hw - 0.7;
    },
    far() {
      const x = 250;
      const y = HY + 1;
      const c = '#58798A';
      let s = `<g opacity=".9"><path d="M${x - 37},${y - 6} L${x + 33},${y - 6} L${x + 39},${y} L${x - 34},${y} Z" fill="${c}"/>`;
      s += `<rect x="${x - 26}" y="${y - 12}" width="48" height="6.5" fill="${lighten(c, 0.25)}"/><rect x="${x - 17}" y="${y - 17}" width="30" height="5.5" fill="${lighten(c, 0.35)}"/>`;
      s += `<rect x="${x + 1}" y="${y - 23}" width="7" height="6.5" fill="${c}"/><path d="M${x - 20},${y - 17} v-7" stroke="${c}" stroke-width="1.4"/></g>`;
      return s;
    },
    mid() {
      const q = (side, Z, h) => prj(S, ax(Z) + side * hw, Z, h);
      const h1 = 1.45;
      const h0 = 1.0;
      let s = `<path d="${polyD([q(-1, A.Z, 0), q(1, A.Z, 0), q(1, B.Z, 0), q(-1, B.Z, 0)])}" fill="#22302f" fill-opacity=".24"/>`;
      const Zs = [88, 76, 65, 55, 46, 38, 31, 25, 20, 16, 12.6, 9.6, 7];
      for (const Z of Zs) {
        for (const side of [1, -1]) {
          const X = ax(Z) + side * hw * 0.8;
          const pw = 0.3;
          const col = side === 1 ? '#77736A' : '#A29E92';
          s += `<path d="${polyD([prj(S, X - pw, Z, h0), prj(S, X + pw, Z, h0), prj(S, X + pw, Z, 0), prj(S, X - pw, Z, 0)])}" fill="${col}"/>`;
          s += `<path d="${polyD([prj(S, X - pw, Z, 0.34), prj(S, X + pw, Z, 0.34), prj(S, X + pw, Z, 0), prj(S, X - pw, Z, 0)])}" fill="#4d4a44" fill-opacity=".55"/>`;
        }
        s += `<path d="${polyD([q(-0.85, Z, h0), q(0.85, Z, h0), q(0.85, Z, h0 - 0.28), q(-0.85, Z, h0 - 0.28)])}" fill="#8A867B"/>`;
      }
      s += `<path d="${polyD([q(-1, A.Z, h1), q(-1, B.Z, h1), q(-1, B.Z, h0), q(-1, A.Z, h0)])}" fill="#B3AFA3"/>`;
      s += `<path d="${polyD([q(-1, A.Z, h0 + 0.14), q(-1, B.Z, h0 + 0.14), q(-1, B.Z, h0), q(-1, A.Z, h0)])}" fill="#8F8B80"/>`;
      s += `<path d="${polyD([q(-1, B.Z, h1), q(1, B.Z, h1), q(1, B.Z, h0), q(-1, B.Z, h0)])}" fill="#9D998E"/>`;
      s += `<path d="${polyD([q(-1, A.Z, h1), q(1, A.Z, h1), q(1, B.Z, h1), q(-1, B.Z, h1)])}" fill="#D8D4C8"/>`;
      s += `<path d="${polyD([q(1, A.Z, h1), q(1, B.Z, h1), q(1, B.Z, h1 + 0.5), q(1, A.Z, h1 + 0.5)])}" fill="#C6C2B6"/>`;
      s += `<path d="${polyD([q(-1, A.Z, h1), q(-1, B.Z, h1), q(-1, B.Z, h1 + 0.2), q(-1, A.Z, h1 + 0.2)])}" fill="#DEDACE"/>`;
      for (const Z of [70, 44, 27, 17, 11.2]) {
        const a = q(1, Z, h1 + 0.5);
        const b = q(1, Z, h1 + 3.6);
        const w = Math.max(1.2, 110 / Z / 3);
        s += `<path d="M${pt(a[0], a[1])} L${pt(b[0], b[1])} l${num(-w * 5)},${num(w * 0.6)}" fill="none" stroke="#6F7C80" stroke-width="${num(w)}" stroke-linecap="round" stroke-linejoin="round"/>`;
        s += `<ellipse cx="${num(b[0] - w * 5)}" cy="${num(b[1] + w * 1.1)}" rx="${num(w * 1.6)}" ry="${num(w * 0.8)}" fill="#EDE7CF"/>`;
      }
      return s;
    },
  };
  return S;
})();

// c — calm shallow west-facing beach, late-afternoon light, driftwood
SCENES.c = (() => {
  const HY = 290;
  const shore = (x) => 452 + 7 * Math.sin(x / 230 + 1);
  const log = [355, 634, 190, 34];
  return {
    HY,
    cx: 600,
    pal: { ...BASE_PAL, skyTop: '#BACDCE', skyMid: '#ECDCB6', skyLow: '#F4C68E', seaFar: '#2C7A86', seaMid: '#64A8A2', seaNear: '#BAD4BB', sandFar: '#EAD2A0', sandNear: '#D9BA82', wet: '#C3A274', sheen: '#F7DDAA', cloud: '#F9E7C0', cloudShade: '#D9C0A2', foam: '#FBF3DD' },
    shore,
    wrack: (x) => shore(x) + 108 + 8 * Math.sin(x / 150),
    light: { dx: -0.8, dy: 1.25 },
    clouds: 'streak',
    wetK: 1.9,
    sun: { x: 830, y: 148, r: 30, col: '#FFF6D8', glow: '#FFE2A6' },
    frames: { 'heavy-2': { x: 80 }, 'medium-2': { x: 180 }, 'light-2': { x: 40 } },
    blocked: (x, y) => inEllipse(x, y, log, 1.05),
    mid(sr) {
      const cl = [[185, 657], [280, 643], [395, 629], [525, 611]];
      const wd = [30, 25, 21, 15];
      const up = cl.map((p, i) => [p[0], p[1] - wd[i] / 2]);
      const dn = cl.map((p, i) => [p[0] + 2, p[1] + wd[i] / 2]);
      const body = smooth(up) + 'L' + dn.reverse().map((p) => pt(p[0], p[1])).join('L') + 'Z';
      let s = `<path d="${body}" transform="translate(-16 15)" fill="#4a3a22" fill-opacity=".24"/>`;
      s += `<path d="${lens(350, 655, 380, 13)}" fill="#4a3a22" fill-opacity=".12"/>`;
      s += `<path d="M408,626 L452,582 L463,588 L426,633 Z" fill="#BFAF95"/><path d="M416,629 L458,585 L463,588 L426,633 Z" fill="#978569"/>`;
      s += `<path d="${body}" fill="#CBBCA2"/>`;
      s += `<path d="${smooth(cl.map((p, i) => [p[0], p[1] + wd[i] * 0.12]))}L${cl.map((p, i) => [p[0] + 2, p[1] + wd[i] / 2]).reverse().map((p) => pt(p[0], p[1])).join('L')}Z" fill="#9C8A6E"/>`;
      s += `<path d="M196,650 Q300,634 510,608 M230,653 Q330,640 420,628 M300,632 Q380,622 470,609" fill="none" stroke="#8a785e" stroke-width="1.6" stroke-opacity=".55"/>`;
      s += `<path d="M186,642 L160,628 L164,640 L150,646 L166,654 L158,668 L188,670 Z" fill="#BBAA90"/><path d="M186,656 L166,654 L158,668 L188,670 Z" fill="#978569"/>`;
      s += `<ellipse cx="318" cy="636" rx="7" ry="4.5" fill="#8a785e" fill-opacity=".7"/>`;
      s += `<path d="${smooth(up)}" fill="none" stroke="#E6DAC2" stroke-width="2.4" stroke-opacity=".8"/>`;
      void sr;
      return s;
    },
  };
})();

// d — fishing-village bay with moored longtail boats
SCENES.d = (() => {
  const HY = 300;
  const shore = (x) => 492 - 0.05 * x + 9 * Math.sin(x / 170 + 2);
  return {
    HY,
    cx: 600,
    pal: { ...BASE_PAL, skyTop: '#B4CED8', skyMid: '#D8E4DE', skyLow: '#F1E9D3', seaFar: '#1C6B76', seaMid: '#3C929A', seaNear: '#8DC5BC', sandFar: '#E6D6B2', sandNear: '#D6BF90' },
    shore,
    wrack: (x) => shore(x) + 74 + 6 * Math.sin(x / 110),
    light: { dx: 0.7, dy: 0.4 },
    clouds: 'puffy',
    frames: { 'heavy-2': { x: 200 }, 'medium-2': { x: 120 }, 'light-2': { x: 300 } },
    sacks: [150, 650],
    blocked: (x, y) => inEllipse(x, y, [700, 500, 26, 16]),
    far(sr) {
      const back = [];
      for (let x = -220; x <= 1420; x += 40) back.push([x, HY - (24 + 30 * Math.sin(x / 210 + 1) ** 2 + 12 * Math.sin(x / 83))]);
      let s = `<path d="${smooth(back)}L1420,${HY + 2}L-220,${HY + 2}Z" fill="#93B3B1"/>`;
      const hillL = [];
      for (let x = -220; x <= 560; x += 30) hillL.push([x, HY + 2 - 100 * Math.exp(-(((x - 110) / 235) ** 2)) - 6 * Math.sin(x / 40)]);
      s += `<path d="${smooth(hillL)}L560,${HY + 3}L-220,${HY + 3}Z" fill="#5C8D72"/>`;
      const hillR = [];
      for (let x = 880; x <= 1420; x += 30) hillR.push([x, HY + 2 - 62 * Math.exp(-(((x - 1260) / 200) ** 2)) - 4 * Math.sin(x / 35)]);
      s += `<path d="${smooth(hillR)}L1420,${HY + 3}L880,${HY + 3}Z" fill="#5A8A6E"/>`;
      for (let i = 0; i < 22; i++) {
        const left = i < 15;
        const x = left ? sr.range(-150, 420) : sr.range(1050, 1400);
        const top = left ? HY - 100 * Math.exp(-(((x - 110) / 235) ** 2)) : HY - 62 * Math.exp(-(((x - 1260) / 200) ** 2));
        const y = sr.range(top + 12, HY - 6);
        if (y < top + 8) continue;
        const w = sr.range(18, 44);
        s += `<path d="${blob(sr, x, y, w, w * 0.34, 8, 0.2)}" fill="${sr.chance(0.5) ? '#74A07E' : '#447459'}" fill-opacity=".55"/>`;
      }
      s += `<rect x="-220" y="${HY - 1}" width="1640" height="5" fill="#DCCEA8"/>`;
      // village huts on stilts along the left shore
      const roofs = ['#A85B3F', '#7F96A0', '#B8744A', '#8C6A4F', '#C9C2B0'];
      const walls = ['#CDB89B', '#B98B66', '#DAD4C4', '#A9B8B6', '#C9A77E'];
      [[40, 1.25], [92, 1.1], [150, 1.3], [214, 1], [262, 1.15], [322, 0.95], [372, 0.85]].forEach(([x, k], i) => {
        const w = 26 * k;
        const h = 12 * k;
        const y = HY - 2 - (i % 2) * 3;
        s += `<path d="M${num(x - w * 0.35)},${num(y)} v${num(7 * k)} M${num(x + w * 0.35)},${num(y)} v${num(7 * k)}" stroke="#5d4c3a" stroke-width="${num(1.6 * k)}"/>`;
        s += `<rect x="${num(x - w / 2)}" y="${num(y - h)}" width="${num(w)}" height="${num(h)}" fill="${walls[i % walls.length]}"/>`;
        s += `<path d="M${num(x - w * 0.62)},${num(y - h)} L${num(x - w * 0.2)},${num(y - h - 9 * k)} L${num(x + w * 0.3)},${num(y - h - 9 * k)} L${num(x + w * 0.62)},${num(y - h)} Z" fill="${roofs[i % roofs.length]}"/>`;
      });
      for (const [x, h] of [[18, 46], [120, 40], [190, 52], [290, 38], [400, 34], [1150, 40], [1235, 48]]) s += palm(sr, x, HY - 8, h, { w: 2.6, n: 8, frond: h * 0.42 });
      // moored longtails
      s += longtail(sr, 215, 329, 112, false, '#6E5038', '#2F6FB0', '#C9D2CD');
      s += longtail(sr, 860, 350, 190, true, '#7A5236', '#B8523C', '#D9D3BF');
      s += `<path d="M506,378 Q590,440 698,497" fill="none" stroke="#E4DCC6" stroke-width="2" stroke-opacity=".9"/>`;
      s += longtail(sr, 395, 390, 330, false, '#825A3C', '#2E8C8C', '#BFD3D6');
      return s;
    },
    mid() {
      let s = `<ellipse cx="712" cy="505" rx="20" ry="5" fill="#3b3323" fill-opacity=".28"/>`;
      s += `<path d="M696,503 L699,468 L707,467 L706,504 Z" fill="#7A644A"/><path d="M702,503 L703,468 L707,467 L706,504 Z" fill="#59483A"/>`;
      s += `<path d="M698,497 q6,4 9,0 M698,492 q6,4 9,0" fill="none" stroke="#E4DCC6" stroke-width="2"/>`;
      return s;
    },
  };
})();

// e — long pale beach, rocks at the far end, leaning palms (sea on the right)
SCENES.e = (() => {
  const HY = 310;
  const shore = (x) => 320 + 520 * Math.pow(Math.max(0, (x - 380) / 900), 1.7);
  const veg = (x) => 322 + Math.max(0, 420 - x) * 0.37;
  const trunks = [[70, 452, 22, 10], [215, 398, 15, 7], [300, 366, 10, 5]];
  return {
    HY,
    cx: 380,
    pal: { ...BASE_PAL, skyTop: '#93C3DA', skyMid: '#C2DEE4', skyLow: '#E3EDE2', seaFar: '#0E6676', seaMid: '#2E98A0', seaNear: '#8FD0C6', sandFar: '#F3E9CF', sandNear: '#E7D6AB', wet: '#CDB98E' },
    shore,
    wrack: (x) => shore(x) + 16 + 0.36 * (shore(x) - HY),
    onSand: (x, y) => y > shore(x) + 5 && y > veg(x) + 8,
    blocked: (x, y) => trunks.some((t) => inEllipse(x, y, t, 1.6)) || inEllipse(x, y, [500, 322, 120, 34]),
    light: { dx: 0.5, dy: 0.22 },
    clouds: 'puffy',
    frames: { 'heavy-2': { x: 230 }, 'medium-2': { x: 120 }, 'light-2': { x: 330 } },
    sacks: [250, 610],
    mid(sr) {
      const top = [[-240, HY - 178], [-60, HY - 160], [60, HY - 128], [170, HY - 96], [270, HY - 62], [350, HY - 34], [410, HY - 14], [456, HY - 2]];
      let s = `<path d="${smooth(top)}L456,${num(veg(456))}L-240,${num(veg(-240))}Z" fill="#3F7A54"/>`;
      s += canopy(sr, top, 17);
      for (let i = 0; i < 34; i++) {
        const x = sr.range(-200, 430);
        const yt = HY - 2 - Math.max(0, 456 - x) * 0.26;
        const y = sr.range(yt + 10, veg(x) - 6);
        const w = sr.range(26, 70) * (0.5 + (456 - x) / 700);
        s += `<path d="${blob(sr, x, y, w, w * 0.4, 8, 0.22)}" fill="${sr.pick(['#5C9666', '#2F6245', '#4E8A5E', '#2F6245'])}" fill-opacity=".6"/>`;
      }
      // rocks where the beach ends
      for (const [x, y, rx, ry] of [[430, 318, 38, 26], [485, 322, 46, 34], [548, 326, 34, 22], [590, 329, 22, 13], [392, 322, 26, 16]]) s += crag(sr, x, y, rx, ry);
      s += `<path d="${lens(520, 337, 250, 4)}" fill="#F6F2E4" fill-opacity=".8"/>`;
      s += bushes(sr, veg, 440, -230, { HY }, { base: 8, k: 0.42 });
      // palm shadows on the sand
      for (const [x, y, w, h] of [[230, 474, 90, 9], [330, 466, 70, 7], [150, 482, 60, 8], [410, 414, 60, 5], [350, 420, 40, 4]]) s += `<path d="${blob(sr, x, y, w, h, 10, 0.35)}" fill="#5b5236" fill-opacity=".13"/>`;
      s += palm(sr, 300, 366, 150, { tx: 452, ty: 256, curve: 'out', w: 9, frond: 70 });
      s += palm(sr, 215, 398, 240, { tx: 428, ty: 196, curve: 'out', w: 14, frond: 105 });
      s += palm(sr, 70, 456, 380, { tx: 356, ty: 116, curve: 'out', w: 21, frond: 160 });
      return s;
    },
  };
})();

// f — low-tide flat, coconut palms, dark wet-sand foreground
SCENES.f = (() => {
  const HY = 300;
  const shore = (x) => 334 + 5 * Math.sin(x / 190);
  const dry = (x) => (x < 560 ? 333 + 0.085 * Math.pow(560 - x, 1.25) : 333);
  const veg = (x) => 331 + Math.max(0, 540 - x) * 0.2;
  const palms = [[-70, 440], [30, 350], [118, 285], [200, 230], [272, 182], [336, 142], [392, 108], [440, 80], [480, 58]].map(([x, h]) => [x, veg(x) + h * 0.03, h]);
  return {
    HY,
    cx: 560,
    pal: { ...BASE_PAL, skyTop: '#B9CCD3', skyMid: '#DAE3E0', skyLow: '#F0EBDD', seaFar: '#1F6F7B', seaMid: '#3F96A0', seaNear: '#8FC3BF', sandFar: '#B8A888', sandNear: '#A08F72', wet: '#A8946F', sheen: '#CFD9D4', cloud: '#F6F3EA', cloudShade: '#CDD5D4' },
    shore,
    wrack: dry,
    onSand: (x, y) => y > shore(x) + 6 && y > veg(x) + 6,
    blocked: (x, y) => palms.some((p) => inEllipse(x, y, [p[0], p[1], p[2] * 0.05 + 4, p[2] * 0.025 + 3], 1.5)),
    light: { dx: 0.35, dy: 0.3 },
    clouds: 'haze',
    noWet: true,
    darkSand: true,
    scatterBias: 0.55,
    frames: { 'heavy-2': { x: -20 }, 'medium-2': { x: 40 }, 'light-2': { x: -60 }, 'light-1': { x: -40 }, 'medium-1': { x: 40 } },
    far(sr) {
      const x0 = 880;
      const isl = [[x0, HY + 1], [x0 + 40, HY - 12], [x0 + 95, HY - 25], [x0 + 150, HY - 20], [x0 + 205, HY - 9], [x0 + 250, HY + 1]];
      let s = `<path d="${smooth(isl)}Z" fill="#7FA3A6"/>`;
      // wooded rise behind the palms
      const hill = [[-240, HY - 96], [-80, HY - 86], [60, HY - 70], [200, HY - 50], [330, HY - 30], [450, HY - 12], [545, HY + 4]];
      s += `<path d="${lineD(hill)}L545,${HY + 40}L-240,${HY + 40}Z" fill="#4A7F5E"/>`;
      s += canopy(sr, hill, 16, ['#4A7F5E', '#4A7F5E', '#5B8F69', '#3F7353']);
      return s;
    },
    mid(sr) {
      let s = '';
      // dry upper beach
      s += `<path d="${band((x) => veg(x) - 2, (x) => dry(x) + 5 + 0.03 * (dry(x) - HY), -220, 546)}" fill="#C8B58D"/>`;
      s += `<path d="${band((x) => veg(x) - 2, (x) => dry(x) - 0.02 * (dry(x) - HY), -220, 546)}" fill="#E9D9B5"/>`;
      // sky sheen on the wet flat
      for (let i = 0; i < 22; i++) {
        const y = 345 + 560 * Math.pow(sr(), 0.9);
        const x = sr.range(-150, 1350);
        if (x < 560 && y < dry(x) + 14) continue;
        const t = persp({ HY }, y);
        s += `<path d="${lens(x, y, sr.range(160, 520) * (0.35 + t), sr.range(3, 9) * (0.3 + t))}" fill="#CFD9D4" fill-opacity="${num2(sr.range(0.12, 0.26))}"/>`;
      }
      for (let i = 0; i < 14; i++) {
        const x = sr.range(-200, 500);
        const y = sr.range(veg(x) + 4, dry(x) - 6);
        if (y < veg(x) + 4) continue;
        const t = persp({ HY }, y);
        s += `<path d="${lens(x, y, sr.range(60, 200) * (0.3 + t), sr.range(3, 8) * (0.3 + t))}" fill="${sr.chance(0.5) ? '#F3E8CC' : '#D6C297'}" fill-opacity=".5"/>`;
      }
      // tidal pools and ripple marks on the flat
      const pools = [[760, 380, 250, 7], [1010, 420, 300, 10], [640, 468, 260, 12], [980, 540, 380, 17], [420, 590, 300, 17], [760, 680, 430, 24], [250, 760, 360, 26], [1090, 790, 380, 28], [620, 850, 420, 26]];
      for (const [x, y, w, h] of pools) {
        s += `<path d="${blob(sr, x, y, w / 2, h, 12, 0.2)}" fill="#8C7A5C" fill-opacity=".45"/>`;
        s += `<path d="${blob(sr, x, y - h * 0.12, w * 0.47, h * 0.82, 12, 0.2)}" fill="#C4D3D0"/>`;
        s += `<path d="${blob(sr, x - w * 0.08, y - h * 0.25, w * 0.25, h * 0.32, 9, 0.25)}" fill="#E6ECE4" fill-opacity=".75"/>`;
      }
      let rip = '';
      for (let i = 0; i < 90; i++) {
        const y = 350 + 560 * Math.pow(sr(), 0.8);
        const x = sr.range(-150, 1350);
        if (x < 560 && y < dry(x) + 10) continue;
        const t = persp({ HY }, y);
        const w = sr.range(30, 90) * (0.3 + t);
        rip += `M${pt(x - w, y)}q${num(w)},${num(-4 * t - 1)} ${num(w * 2)},0`;
      }
      s += `<path d="${rip}" fill="none" stroke="#7d6b4f" stroke-width="2" stroke-opacity=".28" stroke-linecap="round"/>`;
      // undergrowth and palms
      s += `<path d="${band((x) => veg(x) - (22 + 0.42 * (veg(x) - HY)) * clamp((540 - x) / 90, 0, 1), veg, -220, 548)}" fill="#356B49"/>`;
      s += bushes(sr, veg, 540, -230, { HY }, { base: 7, k: 0.36 });
      for (let i = palms.length - 1; i >= 0; i--) {
        const [x, y, h] = palms[i];
        s += `<path d="${lens(x + h * 0.16, y + 2, h * 0.5, h * 0.022 + 2)}" fill="#3b3323" fill-opacity=".2"/>`;
        s += palm(sr, x, y, h, { lean: sr.range(-0.06, 0.16) });
      }
      return s;
    },
  };
})();

// g — beach with big rounded granite boulders
SCENES.g = (() => {
  const HY = 300;
  const shore = (x) => 458 + 0.035 * (x - 600) + 7 * Math.sin(x / 150);
  const onSandB = [[770, 392, 118, 96], [705, 478, 48, 36], [940, 392, 195, 158], [1130, 492, 135, 108], [95, 655, 115, 74]];
  return {
    HY,
    cx: 600,
    pal: { ...BASE_PAL, skyTop: '#8FBFDB', skyMid: '#BEDCE6', skyLow: '#E6EEE4', seaFar: '#0B5C6B', seaMid: '#2A8A96', seaNear: '#7CC0BC' },
    shore,
    wrack: (x) => shore(x) + 84 + 6 * Math.sin(x / 100),
    blocked: (x, y) => onSandB.some((b) => inEllipse(x, y, [b[0], b[1] + b[3] * 0.1, b[2], b[3] * 0.72], 1.08)),
    light: { dx: 0.45, dy: 0.25 },
    clouds: 'puffy',
    frames: { 'heavy-2': { x: 330 }, 'medium-2': { x: 240 }, 'light-2': { x: 390 } },
    far(sr) {
      let s = '';
      for (const [x, y, rx, ry] of [[255, 394, 36, 22], [150, 374, 95, 58], [52, 402, 62, 40]]) s += boulder(sr, x, y, rx, ry, ROCK, { noShadow: true, wet: true });
      return s;
    },
    mid(sr) {
      let s = palm(sr, 1085, 420, 330, { tx: 985, ty: 96, curve: 'out', w: 16, frond: 135 });
      s += palm(sr, 1190, 430, 260, { tx: 1235, ty: 150, w: 13, frond: 115 });
      for (const [x, y, rx, ry] of onSandB) s += boulder(sr, x, y, rx, ry, ROCK, { streaks: rx > 100 ? 5 : 2 });
      return s;
    },
  };
})();

// h — long beach, row of palms, small wooden jetty in the distance (sea on the left)
SCENES.h = (() => {
  const HY = 305;
  const shore = (x) => 315 + 500 * Math.pow(Math.max(0, (820 - x) / 900), 1.7);
  const veg = (x) => 317 + Math.max(0, x - 800) * 0.42;
  const palms = [[1222, 494, 410], [1124, 453, 335], [1042, 419, 268], [976, 391, 210], [926, 370, 165], [888, 354, 126], [860, 342, 96], [840, 334, 72], [826, 328, 52]];
  return {
    HY,
    cx: 820,
    pal: { ...BASE_PAL, skyTop: '#A6D0D4', skyMid: '#D3E6DC', skyLow: '#F2EBD2', seaFar: '#136775', seaMid: '#3393A0', seaNear: '#92CDC3', sandFar: '#EAD6A6', sandNear: '#D8BC80', wet: '#BE9F6C' },
    shore,
    wrack: (x) => shore(x) + 16 + 0.36 * (shore(x) - HY),
    onSand: (x, y) => y > shore(x) + 5 && y > veg(x) + 8,
    blocked: (x, y) => palms.some((p) => inEllipse(x, y, [p[0], p[1], p[2] * 0.05 + 4, p[2] * 0.025 + 3], 1.5)),
    light: { dx: -0.6, dy: 0.3 },
    clouds: 'streak',
    frames: { 'heavy-2': { x: 120 }, 'medium-2': { x: 220 }, 'light-2': { x: 160 } },
    sacks: [1010, 650],
    far() {
      const far = [[520, HY + 1], [600, HY - 9], [700, HY - 15], [790, HY - 12], [860, HY - 4]];
      let s = `<path d="${smooth(far)}L860,${HY + 4}L520,${HY + 4}Z" fill="#86AAA6"/>`;
      // jetty
      const y = HY + 9;
      const x0 = 452;
      const x1 = 722;
      let st = '';
      for (let x = x0 + 6; x < x1; x += 19) st += `M${x},${y} V${HY + 27}`;
      s += `<path d="${lens((x0 + x1) / 2, HY + 28, x1 - x0 + 20, 3)}" fill="#0c3f4a" fill-opacity=".4"/>`;
      s += `<path d="${st}" stroke="#5A4230" stroke-width="2.6" fill="none"/>`;
      s += `<path d="M${x0 + 6},${HY + 19} H${x1}" stroke="#5A4230" stroke-width="1.4" stroke-opacity=".8"/>`;
      s += `<rect x="${x0}" y="${y - 3}" width="${x1 - x0}" height="5.5" fill="#8A6A4A"/><rect x="${x0}" y="${y - 3}" width="${x1 - x0}" height="1.8" fill="#B3926A"/>`;
      s += `<path d="M${x0 + 8},${y - 3} v-17 M${x0 + 40},${y - 3} v-17" stroke="#5A4230" stroke-width="2.4"/>`;
      s += `<path d="M${x0 - 2},${y - 19} L${x0 + 24},${y - 32} L${x0 + 50},${y - 19} Z" fill="#9A5B3E"/><path d="M${x0 + 24},${y - 32} L${x0 + 50},${y - 19} L${x0 + 30},${y - 19} Z" fill="#7C452E"/>`;
      return s;
    },
    mid(sr) {
      let s = `<path d="${band((x) => veg(x) - 26 - 0.5 * (veg(x) - HY), veg, 790, 1420)}" fill="#356B49"/>`;
      s += bushes(sr, veg, 800, 1430, { HY }, { base: 7, k: 0.4 });
      for (let i = palms.length - 1; i >= 0; i--) {
        const [x, y, h] = palms[i];
        s += `<path d="${lens(x - h * 0.2, y + 2, h * 0.55, h * 0.022 + 2)}" fill="#3b3323" fill-opacity=".2"/>`;
        s += palm(sr, x, y, h, { lean: sr.range(-0.2, 0.02) });
      }
      return s;
    },
  };
})();

// i — small cove, turquoise water, boulders on both sides
SCENES.i = (() => {
  const HY = 285;
  const shore = (x) => Math.max(HY + 30, 505 - 0.0003 * (x - 600) ** 2);
  const armL = [[432, 299, 26, 16], [384, 326, 40, 27], [314, 366, 54, 38], [232, 414, 68, 50], [128, 468, 84, 60], [14, 522, 100, 72], [-104, 580, 116, 84]];
  const armR = [[788, 297, 26, 16], [842, 322, 42, 28], [918, 362, 58, 40], [1004, 412, 70, 52], [1106, 468, 86, 62], [1216, 528, 102, 74], [1332, 586, 116, 84]];
  const fg = [[150, 640, 78, 52], [1090, 668, 98, 66]];
  const edge = (arm, y) => {
    for (let i = 0; i < arm.length - 1; i++) {
      const a = arm[i];
      const b = arm[i + 1];
      if (y >= a[1] && y <= b[1]) return a[0] + ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]);
    }
    return y < arm[0][1] ? arm[0][0] : arm[arm.length - 1][0];
  };
  return {
    HY,
    cx: 600,
    pal: { ...BASE_PAL, skyTop: '#8EC3DC', skyMid: '#BFE0E6', skyLow: '#E4EFE3', seaFar: '#167E90', seaMid: '#35ADAF', seaNear: '#A3E0CE', sandFar: '#F0E2BF', sandNear: '#E0CB9C', wet: '#C9B487' },
    shore,
    wrack: (x) => shore(x) + 78 + 5 * Math.sin(x / 95),
    blocked(x, y) {
      if ([...armL, ...armR, ...fg].some((b) => inEllipse(x, y, [b[0], b[1] + b[3] * 0.1, b[2], b[3] * 0.72], 1.1))) return true;
      if (y < 600 && x < edge(armL, y) + 10) return true;
      if (y < 600 && x > edge(armR, y) - 10) return true;
      return false;
    },
    light: { dx: 0.3, dy: 0.28 },
    clouds: 'puffy',
    seaDepth: 150,
    frames: { 'heavy-2': { x: 185 }, 'medium-2': { x: 110 }, 'light-2': { x: 260 } },
    mid(sr) {
      let s = '';
      const topL = [[-240, 96], [-40, 128], [110, 172], [230, 218], [330, 256], [410, 280], [456, HY + 8]];
      s += `<path d="${smooth(topL)}L400,${HY + 40}L250,430L-240,640Z" fill="#3F7A54"/>`;
      s += canopy(sr, topL, 20);
      const topR = [[764, HY + 8], [810, 276], [900, 240], [1010, 190], [1130, 140], [1280, 104], [1440, 86]];
      s += `<path d="${smooth(topR)}L1440,640L960,430L810,${HY + 40}Z" fill="#3B7450"/>`;
      s += canopy(sr, topR, 20);
      for (let i = 0; i < 44; i++) {
        const left = i % 2 === 0;
        const u = sr();
        const x = left ? 430 - u * 620 : 780 + u * 620;
        const yt = left ? HY - u * 175 : HY - u * 195;
        const yb = left ? 300 + u * 250 : 300 + u * 250;
        const y = sr.range(yt + 16, yb - 20);
        const w = sr.range(22, 64) * (0.5 + u);
        s += `<path d="${blob(sr, x, y, w, w * 0.4, 8, 0.22)}" fill="${sr.pick(['#5C9666', '#2F6245', '#4E8A5E', '#2F6245'])}" fill-opacity=".6"/>`;
      }
      s += palm(sr, 150, 260, 150, { lean: 0.25, w: 7 });
      s += palm(sr, 1040, 230, 160, { lean: -0.2, w: 7 });
      s += palm(sr, 1180, 210, 190, { lean: 0.1, w: 8 });
      const all = [...armL.map((b) => [...b, 1]), ...armR.map((b) => [...b, -1])].sort((p, q) => p[1] - q[1]);
      for (const [x, y, rx, ry, side] of all) {
        // a second boulder tucked behind for a lumpier skyline
        s += boulder(sr, x - side * rx * 0.75, y - ry * 0.55, rx * 0.72, ry * 0.7, ROCK, { noShadow: true, streaks: 1 });
        s += boulder(sr, x, y, rx, ry, ROCK, { wet: y < shore(x) - 6, noShadow: y < shore(x) - 6, shx: side * 0.1 });
      }
      for (const [x, y, rx, ry] of fg) s += boulder(sr, x, y, rx, ry, ROCK, { streaks: 3 });
      return s;
    },
  };
})();

// j — plain midday beach with a clear wrack line
SCENES.j = (() => {
  const HY = 270;
  const shore = (x) => 405 + 0.085 * x + 6 * Math.sin(x / 120);
  return {
    HY,
    cx: 600,
    pal: { ...BASE_PAL, skyTop: '#9CC8E2', skyMid: '#C6E0EA', skyLow: '#E3EEEA', seaFar: '#0B5C6B', seaMid: '#2E8C97', seaNear: '#86C4BE', sandFar: '#EFE0BC', sandNear: '#E0CC9F', wet: '#C4AD82' },
    shore,
    wrack: (x) => shore(x) + 102 + 0.02 * x + 7 * Math.sin(x / 85),
    wrack2: (x) => shore(x) + 228 + 0.03 * x + 10 * Math.sin(x / 130 + 2),
    strongWrack: true,
    light: { dx: 0.12, dy: 0.2 },
    clouds: 'wisp',
    foamK: 1.8,
    frames: { 'heavy-2': { x: 100 }, 'medium-2': { x: 260 }, 'light-2': { x: 30 } },
    sacks: [990, 700],
  };
})();

// which litter turns up where
const LITTER = {
  a: { mix: { bottle: 5, cup: 4, straw: 4, glass: 3, cap: 1 }, big: ['bottle', 'glass', 'cup', 'bottle', 'cup'] },
  b: { mix: { bag: 5, bottle: 4, wrapper: 3, foambox: 2, foam: 4 }, big: ['bag', 'foambox', 'foam', 'bottle', 'bag'] },
  c: { mix: { cap: 6, fragment: 6, shard: 3 }, big: ['shard', 'shard', 'cap', 'shard'], must: { light: ['flipflop'], medium: ['flipflop'], heavy: ['flipflop', 'flipflop'] } },
  d: { mix: { net: 3, rope: 4, buoy: 4, foam: 4, float: 3 }, big: ['net', 'buoy', 'rope', 'foam', 'net'] },
  e: { mix: { bottle: 5, bag: 4, foam: 3, flipflop: 2 }, big: ['bag', 'flipflop', 'bottle', 'foam'], must: { heavy: ['tyre'] } },
  f: { mix: { bag: 5, can: 5, wrapper: 3, foambox: 2 }, big: ['bag', 'can', 'foambox', 'can', 'wrapper'] },
  g: { mix: { bottle: 4, can: 2, bag: 3, foam: 2, cap: 2, flipflop: 1, rope: 1, wrapper: 2, cup: 1 }, big: ['jug', 'bag', 'bottle', 'flipflop', 'can'] },
  h: { mix: { bottle: 4, cup: 2, bag: 3, wrapper: 3, flipflop: 1, net: 1, can: 2, straw: 1, foam: 1 }, big: ['bag', 'net', 'bottle', 'foambox', 'flipflop'] },
  i: { mix: { bottle: 4, buoy: 2, rope: 2, foam: 3, bag: 2, fragment: 3, cap: 1, flipflop: 1, float: 1 }, big: ['buoy', 'jug', 'rope', 'bottle', 'foam'] },
  j: { mix: { bottle: 4, cap: 3, fragment: 3, bag: 3, foam: 2, straw: 2, flipflop: 1, can: 2, rope: 1, wrapper: 2, glass: 1 }, big: ['bag', 'jug', 'bottle', 'flipflop', 'foam'] },
};

// ───────────────────────────── painting the backdrop ─────────────────────────────

function drawClouds(S, vr) {
  const P = S.pal;
  const HY = S.HY;
  let o = '';
  const style = S.clouds || 'puffy';
  if (style === 'puffy') {
    const n = vr.int(4, 6);
    for (let i = 0; i < n; i++) {
      const cx = vr.range(-120, 1320);
      const cy = HY - vr.range(60, 255);
      const w = vr.range(110, 280) * (0.6 + (HY - cy) / 300);
      const k = vr.int(4, 7);
      let g = `<path d="${lens(cx, cy + w * 0.03, w * 1.05, w * 0.07)}" fill="${P.cloudShade}"/>`;
      for (let j = 0; j < k; j++) {
        const u = (j + 0.5) / k - 0.5;
        const rx = w * vr.range(0.16, 0.25);
        const ry = rx * vr.range(0.5, 0.75) * (1 - Math.abs(u) * 0.9);
        g += `<ellipse cx="${num(cx + u * w * 0.9)}" cy="${num(cy - ry * 0.55)}" rx="${num(rx)}" ry="${num(ry)}" fill="${P.cloud}"/>`;
      }
      o += `<g opacity="${num2(vr.range(0.72, 0.92))}">${g}</g>`;
    }
  } else if (style === 'streak') {
    const n = vr.int(8, 12);
    for (let i = 0; i < n; i++) {
      const cy = HY - vr.range(28, 260);
      const w = vr.range(180, 620);
      const h = vr.range(4, 13) * (0.6 + (HY - cy) / 260);
      o += `<path d="${lens(vr.range(-150, 1350), cy, w, h)}" fill="${vr.chance(0.6) ? P.cloud : P.cloudShade}" fill-opacity="${num2(vr.range(0.45, 0.8))}"/>`;
    }
  } else if (style === 'haze') {
    const n = vr.int(6, 9);
    for (let i = 0; i < n; i++) {
      const cy = HY - vr.range(40, 270);
      const w = vr.range(260, 620);
      o += `<path d="${blob(vr, vr.range(-150, 1350), cy, w / 2, vr.range(18, 46), 12, 0.2)}" fill="${vr.chance(0.65) ? P.cloud : P.cloudShade}" fill-opacity="${num2(vr.range(0.45, 0.75))}"/>`;
    }
  } else {
    const n = vr.int(5, 8);
    for (let i = 0; i < n; i++) {
      const cy = HY - vr.range(70, 250);
      o += `<path d="${lens(vr.range(-150, 1350), cy, vr.range(120, 380), vr.range(3, 8))}" fill="${P.cloud}" fill-opacity="${num2(vr.range(0.5, 0.8))}"/>`;
    }
  }
  return o;
}

function drawBackdrop(S, sr, vr, defs) {
  const P = S.pal;
  const HY = S.HY;
  const shore = S.shore;
  let o = '';
  let maxShore = HY + 40;
  for (const x of XS) maxShore = Math.max(maxShore, shore(x));
  const seaD = S.seaDepth ?? Math.min(200, maxShore - HY);

  defs.push(`<linearGradient id="gSky" gradientUnits="userSpaceOnUse" x1="0" y1="${HY - 330}" x2="0" y2="${HY}"><stop offset="0" stop-color="${P.skyTop}"/><stop offset=".62" stop-color="${P.skyMid}"/><stop offset="1" stop-color="${P.skyLow}"/></linearGradient>`);
  defs.push(`<linearGradient id="gSea" gradientUnits="userSpaceOnUse" x1="0" y1="${HY}" x2="0" y2="${num(HY + seaD)}"><stop offset="0" stop-color="${P.seaFar}"/><stop offset=".45" stop-color="${P.seaMid}"/><stop offset="1" stop-color="${mix(P.seaMid, P.seaNear, 0.55)}"/></linearGradient>`);
  defs.push(`<linearGradient id="gSand" gradientUnits="userSpaceOnUse" x1="0" y1="${HY + 20}" x2="0" y2="900"><stop offset="0" stop-color="${P.sandFar}"/><stop offset="1" stop-color="${P.sandNear}"/></linearGradient>`);

  // sky
  o += `<rect x="-300" y="-300" width="2000" height="${HY + 302}" fill="url(#gSky)"/>`;
  for (let i = 0; i < 10; i++) o += `<path d="${lens(vr.range(-200, 1400), HY - vr.range(10, 300), vr.range(500, 1100), vr.range(10, 30))}" fill="${vr.chance(0.5) ? P.skyLow : P.skyTop}" fill-opacity=".16"/>`;
  if (S.sun) {
    defs.push(`<radialGradient id="gSun" gradientUnits="userSpaceOnUse" cx="${S.sun.x}" cy="${S.sun.y}" r="${S.sun.r * 8}"><stop offset="0" stop-color="${S.sun.glow}" stop-opacity=".85"/><stop offset=".35" stop-color="${S.sun.glow}" stop-opacity=".35"/><stop offset="1" stop-color="${S.sun.glow}" stop-opacity="0"/></radialGradient>`);
    o += `<circle cx="${S.sun.x}" cy="${S.sun.y}" r="${S.sun.r * 8}" fill="url(#gSun)"/>`;
    o += `<circle cx="${S.sun.x}" cy="${S.sun.y}" r="${S.sun.r}" fill="${S.sun.col}"/>`;
  }
  o += drawClouds(S, vr);

  // sea
  o += `<rect x="-300" y="${HY}" width="2000" height="${num(maxShore - HY + 40)}" fill="url(#gSea)"/>`;
  o += `<rect x="-300" y="${HY + 0.5}" width="2000" height="3" fill="${lighten(P.seaFar, 0.45)}" fill-opacity=".35"/>`;
  const dShal = (x) => 18 + 0.5 * (shore(x) - HY);
  o += `<path d="${band((x) => Math.max(HY + 3, shore(x) - dShal(x)), shore)}" fill="${P.seaNear}" fill-opacity=".34"/>`;
  o += `<path d="${band((x) => Math.max(HY + 3, shore(x) - dShal(x) * 0.5), shore)}" fill="${P.seaNear}" fill-opacity=".45"/>`;
  for (let i = 0; i < 150; i++) {
    const y = HY + 3 + (maxShore - HY) * Math.pow(vr(), 1.5);
    const t = (y - HY) / 200;
    const w = vr.range(30, 210) * (0.25 + t);
    const h = 0.8 + t * 2.6;
    const lightS = vr.chance(0.55);
    o += `<path d="${lens(vr.range(-200, 1400), y, w, h)}" fill="${lightS ? lighten(P.seaNear, 0.35) : P.seaFar}" fill-opacity="${num2(lightS ? vr.range(0.14, 0.3) : vr.range(0.1, 0.2))}"/>`;
  }
  if (S.sun) {
    const reach = (S.shore(S.sun.x) - HY) * (S.wetK ? 1 : 0.96);
    for (let i = 0; i < 70; i++) {
      const u = Math.pow(vr(), 0.8);
      const y = HY + 2 + reach * u;
      const w = (10 + 70 * u) * vr.range(0.5, 1.3);
      o += `<path d="${lens(S.sun.x + vr.gauss() * (7 + 34 * u), y, w, 1 + 2.6 * u)}" fill="${S.sun.col}" fill-opacity="${num2(vr.range(0.4, 0.8))}"/>`;
    }
  }
  if (S.far) o += S.far(sr, vr);

  // a wave line a little way out
  const ph = vr.range(0, 6.28);
  {
    let d = '';
    const off = (x) => (shore(x) - HY) * 0.3 + 6;
    for (let x = -200; x < 1400; ) {
      const seg = vr.range(50, 190);
      if (shore(x) - off(x) > HY + 6 && vr.chance(0.7)) {
        const y0 = shore(x) - off(x) + 3 * Math.sin(x / 60 + ph);
        const y1 = shore(x + seg) - off(x + seg) + 3 * Math.sin((x + seg) / 60 + ph);
        d += `M${pt(x, y0)}Q${pt(x + seg / 2, (y0 + y1) / 2 - 4)} ${pt(x + seg, y1)}`;
      }
      x += seg + vr.range(20, 80);
    }
    o += `<path d="${d}" fill="none" stroke="${P.foam}" stroke-width="${num(2.2 * (S.foamK || 1))}" stroke-opacity=".75" stroke-linecap="round"/>`;
  }

  // sand
  const sandPath = band(shore, () => 990);
  defs.push(`<clipPath id="cSand"><path d="${sandPath}"/></clipPath>`);
  o += `<path d="${sandPath}" fill="url(#gSand)"/>`;
  let tex = '';
  for (let i = 0; i < 56; i++) {
    const y = HY + 15 + (920 - HY) * Math.pow(vr(), 0.8);
    const t = persp(S, y);
    const w = vr.range(140, 460) * (0.35 + t * 0.9);
    const h = vr.range(4, 15) * (0.3 + t);
    tex += `<path d="${lens(vr.range(-200, 1400), y, w, h)}" fill="${vr.chance(0.5) ? lighten(P.sandFar, 0.45) : darken(P.sandNear, 0.2)}" fill-opacity="${num2(vr.range(0.12, 0.26))}"/>`;
  }
  let dotsD = '';
  let dotsL = '';
  for (let i = 0; i < 520; i++) {
    const y = HY + 12 + (900 - HY) * Math.pow(vr(), 0.7);
    const t = persp(S, y);
    const rad = vr.range(0.7, 1.9) * (0.25 + t);
    const c = `<circle cx="${num(vr.range(-100, 1300))}" cy="${num(y)}" r="${num(rad)}"/>`;
    if (i % 3) dotsD += c;
    else dotsL += c;
  }
  tex += `<g fill="${darken(P.sandNear, 0.45)}" fill-opacity=".3">${dotsD}</g><g fill="${lighten(P.sandFar, 0.7)}" fill-opacity=".55">${dotsL}</g>`;
  o += `<g clip-path="url(#cSand)">${tex}</g>`;

  // wet sand, swash and foam
  const p1 = vr.range(0, 6.28);
  const p2 = vr.range(0, 6.28);
  const wob = (x) => 1 + 0.36 * Math.sin(x * 0.012 + p1) + 0.2 * Math.sin(x * 0.031 + p2);
  if (!S.noWet) {
    const wet = (x) => (10 + 0.2 * (shore(x) - HY)) * (S.wetK || 1) * (0.85 + 0.15 * wob(x));
    o += `<path d="${band(shore, (x) => shore(x) + wet(x) * 1.25)}" fill="${P.wet}" fill-opacity=".4"/>`;
    o += `<path d="${band(shore, (x) => shore(x) + wet(x))}" fill="${P.wet}" fill-opacity=".85"/>`;
    o += `<path d="${band(shore, (x) => shore(x) + wet(x) * 0.5)}" fill="${P.sheen}" fill-opacity=".42"/>`;
    if (S.sun && S.wetK) {
      for (let i = 0; i < 16; i++) {
        const y = shore(S.sun.x) + 4 + vr() * wet(S.sun.x) * 0.9;
        o += `<path d="${lens(S.sun.x + vr.gauss() * 46, y, vr.range(40, 120), vr.range(1.5, 3.5))}" fill="${S.sun.col}" fill-opacity="${num2(vr.range(0.3, 0.6))}"/>`;
      }
    }
  }
  const fk = S.foamK || 1;
  const foam = (x) => (2 + 0.034 * (shore(x) - HY)) * wob(x) * fk;
  o += `<path d="${band(shore, (x) => shore(x) + foam(x) * 2.6)}" fill="${P.foam}" fill-opacity=".38"/>`;
  o += `<path d="${band((x) => shore(x) - foam(x), (x) => shore(x) + foam(x) * 0.8)}" fill="${P.foam}"/>`;

  // natural wrack: seaweed scraps and shells along the tide line
  const wrackLine = (fn, n, sig, op) => {
    let d1 = '';
    let d2 = '';
    let shells = '';
    for (let i = 0; i < n; i++) {
      const x = vr.range(-150, 1350);
      const base = fn(x);
      const y = base + vr.gauss() * (3 + sig * (base - HY));
      if (!(S.onSand ? S.onSand(x, y) : y > shore(x) + 4)) continue;
      const t = persp(S, y);
      const l = vr.range(4, 13) * (0.3 + t);
      const seg = `M${pt(x - l, y)}q${num(l)},${num(vr.range(-3, 3) * (0.3 + t))} ${num(l * 2)},${num(vr.range(-2, 2))}`;
      if (i % 2) d1 += seg;
      else d2 += seg;
      if (i % 9 === 0) shells += `<circle cx="${num(x + 6)}" cy="${num(y + 2)}" r="${num(1 + 1.6 * t)}"/>`;
    }
    return `<g fill="none" stroke-linecap="round" stroke-opacity="${op}"><path d="${d1}" stroke="#6E6240" stroke-width="2.2"/><path d="${d2}" stroke="#84754F" stroke-width="3"/></g><g fill="#F3ECDD" fill-opacity=".8">${shells}</g>`;
  };
  if (S.strongWrack) {
    const sg = (x) => 4 + 0.03 * (S.wrack(x) - HY);
    o += `<path d="${band((x) => S.wrack(x) - sg(x), (x) => S.wrack(x) + sg(x) * 1.3)}" fill="#8C7B55" fill-opacity=".34"/>`;
    o += wrackLine(S.wrack, 520, 0.022, 0.62);
    o += wrackLine(S.wrack2, 200, 0.03, 0.34);
  } else {
    o += wrackLine(S.wrack, 110, 0.03, 0.42);
  }

  if (S.mid) o += S.mid(sr, vr);
  return o;
}

// ───────────────────────────── litter placement ─────────────────────────────

function placeLitter(id, S, level, crop, r) {
  const cfg = LITTER[id];
  const HY = S.HY;
  const onSand = S.onSand || ((x, y) => y > S.shore(x) + 5);
  const blocked = S.blocked || (() => false);
  const N = level === 'light' ? r.int(6, 8) : level === 'medium' ? r.int(21, 27) : r.int(62, 78);
  const must = (cfg.must && cfg.must[level]) || [];
  const nFg = level === 'heavy' ? r.int(4, 5) : level === 'medium' ? r.int(1, 2) : 0;
  const rest = N - nFg - must.length;
  const tideShare = level === 'light' ? 0.5 : (S.scatterBias ? 1 - S.scatterBias : 0.64);
  const nTide = Math.round(rest * tideShare);
  const nScatter = rest - nTide;
  const xmin = crop.x + crop.w * 0.035;
  const xmax = crop.x + crop.w * 0.965;
  const ymin = crop.y + crop.h * 0.06;
  const ymax = crop.y + crop.h * 0.955;
  const placed = [];

  const fits = (x, y, rad, tight) => {
    if (x < xmin + rad * 0.4 || x > xmax - rad * 0.4 || y < ymin || y > ymax - rad * 0.25) return false;
    if (!onSand(x, y) || blocked(x, y)) return false;
    for (const p of placed) if (Math.hypot(p.x - x, (p.y - y) * 1.6) < (p.rad + rad) * tight) return false;
    return true;
  };
  const add = (type, sampler, mul = 1) => {
    for (let tries = 0; tries < 400; tries++) {
      const [x, y] = sampler(tries);
      const s = itemScale(S, y) * SIZE[type] * mul * (level === 'heavy' ? 1.08 : 1);
      const rad = 46 * s * (type === 'cap' || type === 'fragment' ? 0.3 : type === 'tyre' ? 1.6 : 1);
      const tight = tries < 120 ? 0.55 : tries < 260 ? 0.35 : 0.18;
      if (fits(x, y, rad, tight)) {
        placed.push({ type, x, y, s, rad });
        return true;
      }
    }
    return false;
  };

  const centres = [];
  const nC = level === 'heavy' ? 7 : level === 'medium' ? 4 : 2;
  for (let i = 0; i < nC; i++) centres.push(r.range(xmin, xmax));
  const sigK = level === 'heavy' ? 0.075 : 0.05;
  const tide = (tries) => {
    let x = r.chance(level === 'heavy' ? 0.45 : 0.65) ? r.pick(centres) + r.gauss() * crop.w * 0.06 : r.range(xmin, xmax);
    x = clamp(x, xmin, xmax);
    const base = S.wrack(x);
    const spread = (4 + sigK * (base - HY)) * (tries > 150 ? 2.2 : 1);
    return [x, base + r.gauss() * spread];
  };
  const scatter = () => {
    const x = r.range(xmin, xmax);
    const lo = level === 'light' ? crop.y + crop.h * 0.5 : ymin;
    return [x, r.range(lo, ymax)];
  };
  const near = () => [r.range(xmin, xmax), r.range(crop.y + crop.h * 0.74, crop.y + crop.h * 0.93)];
  const midfield = () => [r.range(crop.x + crop.w * 0.2, crop.x + crop.w * 0.8), r.range(crop.y + crop.h * 0.58, crop.y + crop.h * 0.84)];

  for (const type of must) add(type, midfield) || add(type, scatter);
  for (let i = 0; i < nFg; i++) add(cfg.big[i % cfg.big.length], near) || add(r.weighted(cfg.mix), scatter);
  for (let i = 0; i < nTide; i++) {
    const type = r.weighted(cfg.mix);
    add(type, tide) || add(type, scatter);
  }
  for (let i = 0; i < nScatter; i++) add(r.weighted(cfg.mix), scatter);
  // top up if anything failed to find a spot
  for (let guard = 0; placed.length < N && guard < 40; guard++) add(r.weighted(cfg.mix), scatter);
  return placed;
}

function renderItems(S, list, r) {
  const L = S.light;
  const sand = mix(S.pal.sandFar, S.pal.sandNear, 0.7);
  let shadows = '';
  let bodies = '';
  list.sort((a, b) => a.y - b.y);
  for (const it of list) {
    const art = it.type === 'sack' ? itemSack(r, it.col) : it.type === 'tyre' ? itemTyre(r, sand) : ITEMS[it.type](r);
    const rot = art.rot === 0 ? 0 : r.range(-art.rot, art.rot);
    const tf = (dx, dy) => `translate(${num(it.x + dx)} ${num(it.y + dy)}) scale(${num2(it.s)} ${num2(it.s * art.q)}) rotate(${num(rot)})`;
    const hs = art.h * it.s;
    shadows += `<ellipse transform="${tf(L.dx * hs, L.dy * hs + art.ry * it.s * 0.18)}" rx="${num(art.rx * 0.98)}" ry="${num(art.ry * 0.95)}" fill="#3b3020" fill-opacity=".34"/>`;
    if (!art.noContact) shadows += `<ellipse transform="${tf(L.dx * hs * 0.3, art.ry * it.s * 0.3)}" rx="${num(art.rx * 0.9)}" ry="${num(art.ry * 0.7)}" fill="#3b3020" fill-opacity=".3"/>`;
    bodies += `<g transform="${tf(0, 0)}">${art.svg}</g>`;
  }
  return `<g filter="url(#fShadow)">${shadows}</g>${bodies}`;
}

function sackPile(S, r) {
  const [x0, y0] = S.sacks;
  const cols = ['#3F6F94', '#3A4A4F', '#3F6F94', '#46565A'];
  const n = r.int(3, 4);
  const list = [];
  const s0 = itemScale(S, y0) * 1.35;
  const spots = [[0, 0], [62, 6], [-54, 10], [24, -34]];
  for (let i = 0; i < n; i++) {
    const [dx, dy] = spots[i];
    list.push({ type: 'sack', x: x0 + dx * s0 + r.range(-4, 4), y: y0 + dy * s0, s: s0 * r.range(0.9, 1.08), col: cols[i] });
  }
  return list;
}

// ───────────────────────────── assembling an image ─────────────────────────────

function buildSVG(id, variant) {
  uid = 0;
  const S = SCENES[id];
  const level = variant.split('-')[0];
  const crop = cropFor(S, variant);
  const sr = makeRng('scene:' + id); // the place itself: identical for all seven shots
  const vr = makeRng('shot:' + id + ':' + variant); // the weather/water on the day
  const lr = makeRng('litter:' + id + ':' + variant);
  const defs = [];
  const backdrop = drawBackdrop(S, sr, vr, defs);

  let litter = '';
  let count = 0;
  if (level === 'clean') {
    if (S.sacks) litter = renderItems(S, sackPile(S, lr), lr);
  } else {
    const list = placeLitter(id, S, level, crop, lr);
    count = list.length;
    litter = renderItems(S, list, lr);
  }

  const seed = hash32('tex:' + id + ':' + variant) % 997;
  const filters = `
<filter id="fWob" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.016" numOctaves="2" seed="${seed}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="6" xChannelSelector="R" yChannelSelector="G"/></filter>
<filter id="fWobS" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="1" seed="${seed + 3}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" xChannelSelector="R" yChannelSelector="G"/></filter>
<filter id="fShadow" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="2.4"/></filter>
<filter id="fGrain" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.62" numOctaves="2" seed="${seed + 11}"/><feColorMatrix type="matrix" values="1.6 0 0 0 -0.3  1.6 0 0 0 -0.3  1.6 0 0 0 -0.3  0 0 0 0 1"/></filter>
<filter id="fBrush" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.004 0.09" numOctaves="3" seed="${seed + 23}"/><feColorMatrix type="matrix" values="1.7 0 0 0 -0.35  1.7 0 0 0 -0.35  1.7 0 0 0 -0.35  0 0 0 0 1"/></filter>
<filter id="fMottle" x="0" y="0" width="100%" height="100%"><feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves="3" seed="${seed + 31}"/><feColorMatrix type="matrix" values="1.7 0 0 0 -0.35  1.7 0 0 0 -0.35  1.7 0 0 0 -0.35  0 0 0 0 1"/></filter>`;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${OUT_W}" height="${OUT_H}" viewBox="0 0 ${OUT_W} ${OUT_H}">
<defs>${filters}</defs>
<svg x="0" y="0" width="${OUT_W}" height="${OUT_H}" viewBox="${num(crop.x)} ${num(crop.y)} ${num(crop.w)} ${num(crop.h)}" preserveAspectRatio="none">
<defs>${defs.join('')}</defs>
<g filter="url(#fWob)">${backdrop}</g>
<g filter="url(#fWobS)">${litter}</g>
</svg>
<rect width="${OUT_W}" height="${OUT_H}" filter="url(#fBrush)" opacity=".22" style="mix-blend-mode:soft-light"/>
<rect width="${OUT_W}" height="${OUT_H}" filter="url(#fMottle)" opacity=".26" style="mix-blend-mode:soft-light"/>
<rect width="${OUT_W}" height="${OUT_H}" filter="url(#fGrain)" opacity=".2" style="mix-blend-mode:soft-light"/>
</svg>`;
  return { svg, count };
}

const pageHTML = (svg) => `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:#EADBB8;overflow:hidden}svg{display:block}</style></head><body>${svg}</body></html>`;

/** Debug sheet: every litter item drawn large on sand. */
function itemSheetHTML() {
  uid = 0;
  const r = makeRng('sheet');
  const types = [...Object.keys(ITEMS), 'sack'];
  let s = '';
  let i = 0;
  for (const type of types) {
    for (let k = 0; k < 4; k++) {
      const x = 110 + (i % 8) * 220;
      const y = 100 + Math.floor(i / 8) * 170;
      const scale = type === 'tyre' ? 1.1 : type === 'cap' || type === 'fragment' ? 3 : 1.7;
      s += renderItems({ light: { dx: 0.5, dy: 0.3 }, pal: BASE_PAL }, [{ type, x, y, s: scale, col: k % 2 ? '#3A4A4F' : '#3F6F94' }], r);
      i++;
    }
  }
  const h = 100 + Math.ceil(i / 8) * 170;
  return { html: `<!doctype html><html><body style="margin:0"><svg xmlns="http://www.w3.org/2000/svg" width="1800" height="${h}"><defs><filter id="fShadow"><feGaussianBlur stdDeviation="2.4"/></filter></defs><rect width="1800" height="${h}" fill="#E3D0A6"/>${s}</svg></body></html>`, w: 1800, h };
}

// ───────────────────────────── main ─────────────────────────────

function loadPlaywright() {
  const attempts = [
    () => createRequire(import.meta.url)('playwright'),
    () => createRequire('/')('playwright'),
    () => createRequire(path.join(execSync('npm root -g', { encoding: 'utf8' }).trim(), 'noop.js'))('playwright'),
  ];
  let lastErr;
  for (const attempt of attempts) {
    try {
      return attempt();
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error('Could not resolve the globally installed "playwright" package: ' + lastErr.message);
}

function parseArgs(argv) {
  const args = { only: null, out: null, items: null, svg: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--only') args.only = argv[++i].split(',').map((s) => s.trim()).filter(Boolean);
    else if (argv[i] === '--out') args.out = argv[++i];
    else if (argv[i] === '--debug-items') args.items = argv[++i];
    else if (argv[i] === '--svg') args.svg = true;
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const here = path.dirname(fileURLToPath(import.meta.url));
  const outDir = path.resolve(args.out || path.join(here, '..', 'public', 'photos'));
  await mkdir(outDir, { recursive: true });

  const jobs = [];
  for (const id of Object.keys(SCENES)) {
    for (const variant of VARIANTS) {
      const name = `${id}-${variant}`;
      if (args.only && !args.only.includes(name) && !args.only.includes(id) && !args.only.includes(variant)) continue;
      jobs.push({ id, variant, name });
    }
  }

  const { chromium } = loadPlaywright();
  const browser = await chromium.launch();
  try {
    if (args.items) {
      const sheet = itemSheetHTML();
      const ctx = await browser.newContext({ viewport: { width: sheet.w, height: sheet.h }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      await page.setContent(sheet.html);
      await page.screenshot({ path: args.items, type: 'jpeg', quality: 88 });
      await ctx.close();
      console.log('item sheet ->', args.items);
      return;
    }
    const context = await browser.newContext({ viewport: { width: OUT_W, height: OUT_H }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    let total = 0;
    for (const job of jobs) {
      const { svg, count } = buildSVG(job.id, job.variant);
      if (args.svg) await writeFile(path.join(outDir, job.name + '.svg'), svg);
      await page.setContent(pageHTML(svg), { waitUntil: 'load' });
      const file = path.join(outDir, job.name + '.jpg');
      let bytes = 0;
      for (const quality of [JPEG_QUALITY, 72, 66, 60]) {
        await page.screenshot({ path: file, type: 'jpeg', quality });
        bytes = (await stat(file)).size;
        if (bytes <= MAX_BYTES) break;
      }
      total += bytes;
      console.log(`${job.name}.jpg  ${(bytes / 1024).toFixed(0).padStart(4)} KB  items: ${count}`);
    }
    console.log(`\n${jobs.length} images, ${(total / 1024 / 1024).toFixed(2)} MB -> ${outDir}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
