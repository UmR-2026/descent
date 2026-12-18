import { Water } from './water.js';
import { Sound } from './audio.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;

const world = $('#world');
const water = new Water($('#gl'));
const sound = new Sound();

/* ------------------------------------------------------------------ 调色板:深度 → 颜色 */
const K = [
  // d,    top,                 bot,                 rays, caustic, snow, snowI, bio, surface
  [0,     [.84,.98,.96],       [.09,.55,.66],       .45, 1.0, 0.0, .8, 0, 1.0],
  [14,    [.58,.91,.94],       [.05,.46,.62],       .65, 1.0, 0.0, .8, 0, .5],
  [60,    [.20,.62,.82],       [.02,.28,.50],       .85, .55, .15, .8, 0, 0],
  [200,   [.07,.38,.62],       [.02,.15,.33],       .75, .12, .45, .7, 0, 0],
  [500,   [.03,.19,.38],       [.01,.07,.16],       .38, 0,   .65, .55, 0, 0],
  [1000,  [.012,.068,.15],     [.003,.016,.04],     .12, 0,   .75, .42, .1, 0],
  [1800,  [.004,.02,.045],     [0,.004,.012],       .02, 0,   .65, .34, .55, 0],
  [4000,  [.006,.018,.042],    [0,.002,.01],        0,   0,   .6,  .3, 1, 0],
  [7000,  [.016,.012,.046],    [0,0,.006],          0,   0,   .55, .28, 1, 0],
  [10900, [.012,.01,.036],     [0,0,0],             0,   0,   .5,  .26, 1, 0],
];
function palette(d) {
  let i = 0;
  while (i < K.length - 2 && d > K[i + 1][0]) i++;
  const a = K[i], b = K[i + 1];
  const t = sstep(a[0], b[0], d);
  const mix = (x, y) => x.map((v, j) => lerp(v, y[j], t));
  return {
    top: mix(a[1], b[1]), bot: mix(a[2], b[2]),
    rays: lerp(a[3], b[3], t), caustic: lerp(a[4], b[4], t), snow: lerp(a[5], b[5], t),
    snowI: lerp(a[6], b[6], t), bio: lerp(a[7], b[7], t), surface: lerp(a[8], b[8], t),
  };
}

/* ------------------------------------------------------------------ 布局缓存 */
let vh = innerHeight, vw = innerWidth, docH = 0, maxY = 1;
let secs = [], reveals = [], pars = [], pins = [], creatures = [], bands = [], ticks = [];
const absTop = el => { let y = 0; while (el && el !== world) { y += el.offsetTop; el = el.offsetParent; } return y; };

// 把标题拆成逐字(保留 <br>)
function splitChars(el) {
  const out = [];
  const walk = node => {
    [...node.childNodes].forEach(n => {
      if (n.nodeType === 3) {
        const frag = document.createDocumentFragment();
        for (const ch of n.textContent) {
          const s = document.createElement('span'); s.className = 'c'; s.textContent = ch; s.setAttribute('aria-hidden', 'true');
          frag.appendChild(s); out.push(s);
        }
        n.replaceWith(frag);
      } else if (n.nodeType === 1 && n.tagName !== 'BR') walk(n);
    });
  };
  el.setAttribute('aria-label', el.textContent.trim());
  walk(el);
  return out;
}

function build() {
  secs = $$('.sec').map(el => ({ el, d0: +el.dataset.d0, d1: +el.dataset.d1, ease: +(el.dataset.ease || 1), zone: el.dataset.zone || '' }));
  reveals = $$('[data-r]').map(el => {
    const kind = el.dataset.r || 'rise';
    return { el, kind, chars: kind === 'chars' ? splitChars(el) : null, last: '' };
  });
  pars = $$('.ghost').map(el => ({ el, speed: +el.dataset.speed || 0 }));
  creatures = $$('[data-cr]').map(el => ({ el, speed: +el.dataset.speed || 0 }));
  pins = $$('.pinwrap').map(w => ({ w, p: w.firstElementChild }));
  bands = $$('.band').map(el => ({ el, gone: +el.dataset.gone, i: $('.bar i', el) }));
  // 刻度
  const g = $('#gauge'); $$('.tick', g).forEach(t => t.remove());
  ticks = secs.filter(s => s.zone).map(s => { const t = document.createElement('div'); t.className = 'tick'; t.textContent = s.zone; g.appendChild(t); return { t, s }; });
}

function measure() {
  vh = innerHeight; vw = innerWidth;
  docH = world.offsetHeight;
  document.body.style.height = docH + 'px';
  maxY = Math.max(1, docH - vh);
  secs.forEach(s => { s.top = absTop(s.el); s.h = s.el.offsetHeight; });
  reveals.forEach(r => { r.top = absTop(r.el); r.h = r.el.offsetHeight; });
  pars.forEach(p => { p.top = absTop(p.el); p.h = p.el.offsetHeight; });
  creatures.forEach(c => { c.top = absTop(c.el); c.h = c.el.offsetHeight; });
  pins.forEach(p => { p.top = absTop(p.w); p.h = p.w.offsetHeight; p.ph = p.p.offsetHeight; });
  ticks.forEach(({ t, s }) => { t.style.top = (clamp(s.top / maxY) * 100) + '%'; t.pos = clamp(s.top / maxY); });
  water.resize();
}

/* ------------------------------------------------------------------ 状态 */
let y = 0, ty = 0, prevY = 0, vel = 0, time = 0, last = performance.now();
let mx = 0, my = 0, tmx = 0, tmy = 0;
let started = false, ascending = false;
let depth = 0, hudDepth = -1;
const hud = { d: $('#h-depth'), p: $('#h-press'), l: $('#h-light'), t: $('#h-temp') };
const dot = $('#gauge-dot'), fill = $('#gauge-fill');
const liveKg = $('#live-kg');
const heroChars = $$('.hero-title .c');
const root = document.documentElement;

function depthAt(sy) {
  const c = sy + vh * (maxY > 1 ? sy / maxY : 0); // 把“视线”从顶部平滑过渡到底部,使深度恰好在尽头到达
  let s = secs.find(s => c < s.top + s.h) || secs[secs.length - 1];
  const p = clamp((c - s.top) / s.h);
  return lerp(s.d0, s.d1, Math.pow(p, s.ease));
}

addEventListener('scroll', () => { ty = scrollY; }, { passive: true });
addEventListener('pointermove', e => { tmx = (e.clientX / vw - .5) * (vw / vh); tmy = .5 - e.clientY / vh; }, { passive: true });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { measure(); }, 120); });

function hide(r) {
  r.el.style.opacity = 0;
  if (r.chars) r.chars.forEach(c => { c.style.opacity = 0; });
}

/* ------------------------------------------------------------------ 逐帧 */
const fmt = n => Math.round(n).toLocaleString('en-US');
let lastInk = '';

function frame(now) {
  const dt = Math.min(64, now - last); last = now; time += dt / 1000;
  water.adapt(dt);

  // 缓动滚动
  const k = reduce ? 1 : 1 - Math.pow(.0008, dt / 1000);   // ~ 0.12 / 帧(60fps)
  y = Math.abs(ty - y) < .05 ? ty : lerp(y, ty, k);
  const v = (y - prevY) / vh / Math.max(.001, dt / 1000);   // 屏/秒
  vel = lerp(vel, clamp(Math.abs(v) / 2.2), .08);
  prevY = y;
  world.style.transform = `translate3d(0,${-y.toFixed(2)}px,0)`;

  mx = lerp(mx, tmx, .05); my = lerp(my, tmy, .05);

  depth = depthAt(y);
  const pal = palette(depth);

  // 墨色:水面是深海蓝,往下渐变为冷白
  const inkT = sstep(24, 56, depth);
  const ink = [lerp(4, 226, inkT), lerp(44, 246, inkT), lerp(66, 255, inkT)].map(Math.round).join(',');
  if (ink !== lastInk) { root.style.setProperty('--ink-rgb', ink); lastInk = ink; }

  // 星空:最后一节
  const s7 = secs[secs.length - 1];
  const starP = clamp((y + vh * .5 - (s7.top + s7.h * .30)) / (s7.h * .34));
  const star = starP * starP * (3 - 2 * starP);

  water.draw({
    time, mx, my, fall: y / vh, vel: vel, star,
    top: pal.top, bot: pal.bot, rays: pal.rays, caustic: pal.caustic, snow: pal.snow, snowI: pal.snowI,
    bio: pal.bio, surface: pal.surface,
  });

  sound.update(depth, vel, star);

  /* HUD */
  const dr = Math.round(depth);
  if (dr !== hudDepth) {
    hudDepth = dr;
    hud.d.textContent = fmt(depth);
    hud.p.textContent = (1 + depth / 10.06).toFixed(depth < 1000 ? 1 : 0).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    const lg = 2 - depth / 100;                              // 光强(%)的对数
    hud.l.innerHTML = lg > -1 ? Math.max(0, Math.pow(10, lg)).toFixed(lg > 1 ? 0 : lg > 0 ? 1 : 2) : `10<sup>${Math.round(lg).toString().replace('-', '−')}</sup>`;
    hud.t.textContent = (2 + 26 * Math.exp(-depth / 260)).toFixed(1);
    if (liveKg) liveKg.textContent = Math.round((1 + depth / 10.06) * 1.0332);
  }

  // 刻度尺
  const prog = clamp(y / maxY);
  dot.style.top = (prog * 100) + '%';
  fill.style.transform = `scaleY(${prog})`;
  ticks.forEach(t => t.t.classList.toggle('on', prog + .002 >= t.t.pos));

  /* 首屏巨字:往下坠落并拉长 */
  const hp = clamp(y / (vh * .9));
  heroChars.forEach((c, i) => {
    if (!started) return;
    const fall = y * (i ? 1.45 : .5);
    const o = (1 - sstep(.05 + i * .06, .75, hp));
    c.style.transform = `translate3d(0,${fall.toFixed(1)}px,0) scaleY(${(1 + hp * (.6 + i * .5)).toFixed(3)})`;
    c.style.transformOrigin = '50% 0';
    c.style.opacity = o.toFixed(3);
    c.style.filter = hp > .02 ? `blur(${(hp * (4 + i * 6)).toFixed(1)}px)` : 'none';
  });

  /* 光谱 */
  bands.forEach(b => {
    const s = b.gone > 5000 ? 1 - .8 * sstep(150, 1000, depth) : 1 - sstep(b.gone * .55, b.gone * 1.02, depth);
    b.i.style.transform = `scaleX(${Math.max(.0001, s).toFixed(4)})`;
  });

  /* 文字揭示 */
  for (const r of reveals) {
    const t = r.top - y, b = t + r.h;
    if (b < -vh * .3 || t > vh * 1.2) { if (r.last !== 'off') { hide(r); r.last = 'off'; } continue; }
    const inP = clamp((vh * .96 - t) / (vh * .3));
    const outP = clamp((b - vh * .04) / (vh * .24));
    const sig = inP.toFixed(2) + outP.toFixed(2);
    if (sig === r.last) continue; r.last = sig;
    const ei = inP * inP * (3 - 2 * inP), eo = outP * outP * (3 - 2 * outP);
    if (r.chars) {
      const n = r.chars.length, spread = Math.min(.85, n * .05);
      r.el.style.opacity = 1;
      r.chars.forEach((c, i) => {
        const li = clamp(inP * (1 + spread) - (i / n) * spread);
        const e = li * li * (3 - 2 * li);
        const o = e * eo;
        const bl = (1 - e) * 9 + (1 - eo) * 6;
        c.style.opacity = o.toFixed(3);
        c.style.transform = `translate3d(0,${((1 - e) * .5 * 1).toFixed(3)}em,0)`;
        c.style.filter = bl > .2 ? `blur(${bl.toFixed(1)}px)` : 'none';
      });
    } else {
      const o = ei * eo, bl = (1 - ei) * 10 + (1 - eo) * 6;
      r.el.style.opacity = o.toFixed(3);
      r.el.style.transform = `translate3d(0,${((1 - ei) * 46 - (1 - eo) * 22).toFixed(1)}px,0)`;
      r.el.style.filter = bl > .3 ? `blur(${bl.toFixed(1)}px)` : 'none';
    }
  }

  /* 视差:鬼影数字 & 生物 */
  for (const p of pars) {
    const cy = (p.top + p.h / 2 - y) / vh - .5;
    p.el.style.transform = `translate3d(0,${(-cy * vh * p.speed).toFixed(1)}px,0)`;
  }
  for (const c of creatures) {
    const cy = (c.top + c.h / 2 - y) / vh - .5;       // -∞..∞,0 在屏幕正中
    const fade = 1 - sstep(.25, .85, Math.abs(cy));
    const drift = Math.sin(time * .5 + c.top * .01) * 10;
    c.el.style.opacity = fade.toFixed(3);
    c.el.style.transform = `translate3d(${(mx * -26 * (1 + c.speed)).toFixed(1)}px,${(-cy * vh * c.speed + drift).toFixed(1)}px,0) rotate(${(Math.sin(time * .35 + c.top) * 1.2).toFixed(2)}deg)`;
  }

  /* 固定舞台 */
  for (const p of pins) {
    const off = clamp(y - p.top + (vh - p.ph) / 2, 0, p.h - p.ph);
    p.p.style.transform = `translate3d(0,${off.toFixed(1)}px,0)`;
    const t0 = p.top - y, io = clamp((vh * .9 - t0) / (vh * .3)) * clamp((t0 + p.h - vh * .12) / (vh * .3));
    p.p.style.opacity = io.toFixed(3);
  }

  requestAnimationFrame(frame);
}

/* ------------------------------------------------------------------ 入口与交互 */
function enter(withSound) {
  if (started) return;
  started = true;
  document.body.classList.remove('locked');
  document.body.classList.add('in');
  $('#gate').classList.add('out');
  measure();
  // 首屏标题:自上而下“滴”入
  heroChars.forEach((c, i) => {
    c.animate([
      { opacity: 0, transform: 'translate3d(0,-60px,0) scaleY(1.5)', filter: 'blur(14px)' },
      { opacity: 1, transform: 'translate3d(0,0,0) scaleY(1)', filter: 'blur(0)' },
    ], { duration: 2200, delay: 700 + i * 380, easing: 'cubic-bezier(.2,.7,.1,1)', fill: 'backwards' });
  });
  if (withSound) setSound(true);
}

const soundBtn = $('#sound');
async function setSound(on) {
  soundBtn.setAttribute('aria-pressed', on);
  $('em', soundBtn).textContent = on ? '开' : '关';
  if (on) { try { await sound.enable(); } catch (e) { console.warn(e); } } else sound.disable();
}
soundBtn.addEventListener('click', () => setSound(soundBtn.getAttribute('aria-pressed') !== 'true'));
document.addEventListener('visibilitychange', () => sound.suspend(document.hidden));

$('#enter-sound').addEventListener('click', () => enter(true));
$('#enter-mute').addEventListener('click', () => enter(false));

// 上浮:缓慢地、回到水面
function ascend() {
  if (ascending) return;
  ascending = true;
  const from = scrollY, dur = Math.min(26000, 6000 + from * 3.2), t0 = performance.now();
  const stop = () => { ascending = false; removeEventListener('wheel', stop); removeEventListener('touchstart', stop); removeEventListener('keydown', stop); };
  addEventListener('wheel', stop, { once: true, passive: true });
  addEventListener('touchstart', stop, { once: true, passive: true });
  addEventListener('keydown', stop, { once: true });
  const step = now => {
    if (!ascending) return;
    const t = clamp((now - t0) / dur);
    const e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    scrollTo(0, from * (1 - e));
    if (t < 1) requestAnimationFrame(step); else stop();
  };
  requestAnimationFrame(step);
}
$('#ascend').addEventListener('click', ascend);
$('.wordmark').addEventListener('click', e => { e.preventDefault(); ascend(); });

/* ------------------------------------------------------------------ 启动 */
build();
measure();
y = ty = prevY = scrollY;
if (history.scrollRestoration) history.scrollRestoration = 'manual';
scrollTo(0, 0); y = ty = prevY = 0;
document.fonts && document.fonts.ready.then(measure);
addEventListener('load', measure);
$$('img').forEach(i => i.addEventListener('load', measure));
requestAnimationFrame(t => { last = t; frame(t); });
