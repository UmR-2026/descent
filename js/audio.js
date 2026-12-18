// 程序生成的声音:没有任何音频文件。水声、低频、深海里的钟声,最后一刻转为明亮的大调。
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const sstep = (a, b, x) => { x = clamp((x - a) / (b - a)); return x * x * (3 - 2 * x); };
const rnd = (a, b) => a + Math.random() * (b - a);

const MINOR = [220, 261.63, 293.66, 329.63, 392, 440, 523.25, 587.33, 659.25, 880];
const BRIGHT = [554.37, 659.25, 830.61, 880, 1108.73, 1318.51, 1661.22, 1760];

export class Sound {
  constructor() { this.ctx = null; this.enabled = false; this.next = 0; }

  async enable() {
    if (!this.ctx) this._build();
    await this.ctx.resume();
    this.enabled = true;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(.9, this.ctx.currentTime, 1.2);
  }
  disable() {
    if (!this.ctx) return;
    this.enabled = false;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.setTargetAtTime(0, this.ctx.currentTime, .35);
  }
  suspend(s) {
    if (!this.ctx || !this.enabled) return;
    s ? this.ctx.suspend() : this.ctx.resume();
  }

  _build() {
    const ctx = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    const master = this.master = ctx.createGain(); master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20; comp.ratio.value = 3;
    master.connect(comp); comp.connect(ctx.destination);

    // 混响
    const verb = this.verb = ctx.createConvolver();
    const len = ctx.sampleRate * 6, ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = ir.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.8);
    }
    verb.buffer = ir;
    const verbOut = ctx.createGain(); verbOut.gain.value = .8;
    verb.connect(verbOut); verbOut.connect(master);
    const dry = this.dry = ctx.createGain(); dry.gain.value = .8; dry.connect(master);

    // 低频铺底(A–E 空五度,不带大小调色彩)
    const lp = this.lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = .6; lp.frequency.value = 2600;
    const droneG = this.droneG = ctx.createGain(); droneG.gain.value = .3;
    lp.connect(droneG); droneG.connect(dry); droneG.connect(verb);
    [[55, 'sine', .5], [55.3, 'sine', .45], [82.41, 'triangle', .16], [110.1, 'sine', .22], [164.8, 'sine', .05]].forEach(([f, t, g]) => {
      const o = ctx.createOscillator(); o.type = t; o.frequency.value = f;
      const gg = ctx.createGain(); gg.gain.value = g; o.connect(gg); gg.connect(lp); o.start();
    });
    const lfo = ctx.createOscillator(); lfo.frequency.value = .06;
    const lg = ctx.createGain(); lg.gain.value = .08; lfo.connect(lg); lg.connect(droneG.gain); lfo.start();

    // 水声:循环噪声
    const nb = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), nd = nb.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < nd.length; i++) { // 粉红噪声
      const w = Math.random() * 2 - 1;
      b0 = .99765 * b0 + w * .099046; b1 = .963 * b1 + w * .2965164; b2 = .57 * b2 + w * 1.0526913;
      nd[i] = (b0 + b1 + b2 + w * .1848) * .2;
    }
    const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const bp = this.bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 700; bp.Q.value = .5;
    const wg = this.waterG = ctx.createGain(); wg.gain.value = 0;
    ns.connect(bp); bp.connect(wg); wg.connect(dry); wg.connect(verb); ns.start();

    // 深处的次声
    const sub = ctx.createOscillator(); sub.frequency.value = 36.7;
    const sg = this.subG = ctx.createGain(); sg.gain.value = 0;
    sub.connect(sg); sg.connect(master); sub.start();

    // 终章的明亮和弦:A – E – C# – G# – B,大三度带来的“转亮”
    const padG = this.padG = ctx.createGain(); padG.gain.value = 0;
    const padF = ctx.createBiquadFilter(); padF.type = 'lowpass'; padF.frequency.value = 2400;
    padF.connect(padG); padG.connect(dry); padG.connect(verb);
    [220, 329.63, 554.37, 830.61, 987.77, 1108.73].forEach((f, i) => {
      [-3, 3].forEach(dt => {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.detune.value = dt;
        const g = ctx.createGain(); g.gain.value = .12 / (1 + i * .35);
        const l = ctx.createOscillator(); l.frequency.value = .05 + i * .013;
        const lgg = ctx.createGain(); lgg.gain.value = .05; l.connect(lgg); lgg.connect(g.gain); l.start();
        o.connect(g); g.connect(padF); o.start();
      });
    });
  }

  _ping(star) {
    const ctx = this.ctx, t = ctx.currentTime;
    const set = star > .5 ? BRIGHT : MINOR;
    const f = set[Math.floor(Math.random() * set.length)] * (Math.random() < .15 ? .5 : 1);
    const o = ctx.createOscillator(), o2 = ctx.createOscillator();
    o.type = 'sine'; o2.type = 'sine'; o.frequency.value = f; o2.frequency.value = f * 2.756; // 钟的非谐泛音
    const g = ctx.createGain(), g2 = ctx.createGain(), pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    const peak = rnd(.05, .11), dur = rnd(3.5, 6.5);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + .012); g.gain.exponentialRampToValueAtTime(.0005, t + dur);
    g2.gain.setValueAtTime(0, t); g2.gain.linearRampToValueAtTime(peak * .2, t + .006); g2.gain.exponentialRampToValueAtTime(.0005, t + dur * .25);
    o.connect(g); o2.connect(g2);
    const out = ctx.createGain(); out.gain.value = 1; g.connect(out); g2.connect(out);
    let node = out;
    if (pan) { pan.pan.value = rnd(-.8, .8); out.connect(pan); node = pan; }
    node.connect(this.verb); const dd = ctx.createGain(); dd.gain.value = .25; node.connect(dd); dd.connect(this.dry);
    o.start(t); o2.start(t); o.stop(t + dur + .2); o2.stop(t + dur + .2);
  }

  update(depth, vel, star) {
    if (!this.ctx || !this.enabled) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const sh = sstep(0, 220, depth), deep = sstep(800, 6500, depth);
    this.lp.frequency.setTargetAtTime(150 + 2800 * Math.exp(-depth / 140) + star * 600, t, .4);
    this.droneG.gain.setTargetAtTime(.28 * (1 - star * .6), t, .6);
    this.waterG.gain.setTargetAtTime((.5 * Math.exp(-depth / 260) + vel * .9) * .22, t, .25);
    this.bp.frequency.setTargetAtTime(380 + vel * 2600 + (1 - sh) * 500, t, .2);
    this.subG.gain.setTargetAtTime(deep * .26 * (1 - star * .8), t, .8);
    this.padG.gain.setTargetAtTime(star * .55, t, 1.6);

    const rate = depth < 120 ? 0 : (.05 + sstep(700, 4200, depth) * .22 + star * .55); // 每秒几次
    if (rate > 0 && this.next > t + 4 / rate) this.next = t + rnd(.3, 1) / rate;
    if (rate > 0 && t > this.next) {
      this._ping(star);
      this.next = t + rnd(.6, 1.7) / rate;
    }
  }
}
