// 忍び連戦 — 効果音（仮）。音声ファイルを使わず、Web Audio でピコピコ音をその場で合成する
// 矩形波・三角波・ノイズの組み合わせ。いずれ音声ファイルに差し替える場合も SFX.play(名前) の呼び出しはそのまま使える
const SFX = (() => {
  const KEY = 'shinobi-rensen-sound';
  let on = localStorage.getItem(KEY) !== 'off';
  let ctx = null, master = null, noiseBuf = null;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.22;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // 音程つきの音：f から f2 へ滑らせる
  function tone({ type = 'square', f = 440, f2 = null, d = 0.1, v = 0.5, at = 0 }) {
    const t0 = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t0);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t0 + d);
    g.gain.setValueAtTime(v, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + d);
    o.connect(g).connect(master);
    o.start(t0);
    o.stop(t0 + d + 0.02);
  }

  // ノイズ：フィルタで「シュッ」「ドン」「バチッ」を作る
  function noise({ d = 0.2, v = 0.5, at = 0, f = 2000, f2 = null, q = 1, type = 'bandpass' }) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const a = noiseBuf.getChannelData(0);
      for (let i = 0; i < a.length; i++) a[i] = Math.random() * 2 - 1;
    }
    const t0 = ctx.currentTime + at;
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    const fl = ctx.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t0);
    if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t0 + d);
    fl.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(v, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + d);
    s.connect(fl).connect(g).connect(master);
    s.start(t0);
    s.stop(t0 + d + 0.02);
  }

  // 短い旋律（0 は休符）
  const notes = (list, step, v = 0.3, type = 'square') =>
    list.forEach((f, i) => { if (f) tone({ type, f, d: step * 0.9, v, at: i * step }); });

  const SE = {
    // 操作
    select: () => tone({ f: 880, d: 0.05, v: 0.25 }),
    grab: () => tone({ f: 660, f2: 990, d: 0.06, v: 0.25 }),
    // 忍具
    shuriken: () => { noise({ d: 0.12, v: 0.5, f: 3000, f2: 6500, q: 2 }); tone({ f: 1200, f2: 2400, d: 0.08, v: 0.12 }); },
    kunai: () => { noise({ d: 0.08, v: 0.5, f: 2500, f2: 5500, q: 3 }); tone({ f: 900, f2: 1800, d: 0.06, v: 0.18 }); },
    makibishi: () => { for (let i = 0; i < 4; i++) tone({ f: 1400 + i * 320, d: 0.03, v: 0.22, at: i * 0.045 }); },
    fukiya: () => { noise({ d: 0.1, v: 0.5, f: 1200, f2: 600, q: 1 }); tone({ type: 'triangle', f: 500, f2: 300, d: 0.1, v: 0.2, at: 0.05 }); },
    bakuchiku: () => { for (let i = 0; i < 5; i++) noise({ d: 0.05, v: 0.6, f: 1500 + Math.random() * 2500, q: 1, at: i * 0.06 }); },
    hyoya: () => { tone({ type: 'triangle', f: 2000, f2: 600, d: 0.18, v: 0.35 }); tone({ f: 3000, d: 0.04, v: 0.12, at: 0.05 }); tone({ f: 2600, d: 0.04, v: 0.12, at: 0.1 }); },
    kemuri: () => { noise({ d: 0.5, v: 0.55, f: 400, f2: 1400, q: 0.7, type: 'lowpass' }); tone({ type: 'triangle', f: 200, f2: 120, d: 0.3, v: 0.2 }); },
    dokugiri: () => { for (let i = 0; i < 5; i++) tone({ f: 300 + Math.random() * 300, f2: 600 + Math.random() * 300, d: 0.06, v: 0.18, at: i * 0.07 }); noise({ d: 0.4, v: 0.22, f: 800, q: 0.8 }); },
    pachinko: () => { tone({ type: 'triangle', f: 300, f2: 900, d: 0.06, v: 0.3 }); noise({ d: 0.05, v: 0.35, f: 2000, q: 2, at: 0.04 }); },
    enmaku: () => { noise({ d: 0.35, v: 0.45, f: 600, f2: 1600, q: 0.7, type: 'lowpass' }); },
    dokubin: () => { tone({ type: 'triangle', f: 1400, d: 0.04, v: 0.25 }); for (let i = 0; i < 3; i++) tone({ f: 400 + Math.random() * 200, f2: 700, d: 0.05, v: 0.15, at: 0.06 + i * 0.06 }); },
    fukumibari: () => { for (let i = 0; i < 3; i++) noise({ d: 0.04, v: 0.4, f: 4000, q: 3, at: i * 0.06 }); },
    makidoku: () => { for (let i = 0; i < 6; i++) tone({ f: 350 + Math.random() * 350, f2: 650, d: 0.05, v: 0.14, at: i * 0.05 }); },
    shibire: () => { tone({ type: 'sawtooth', f: 900, f2: 300, d: 0.15, v: 0.18 }); noise({ d: 0.12, v: 0.3, f: 5000, q: 1, at: 0.05 }); },
    senbonbari: () => { for (let i = 0; i < 8; i++) noise({ d: 0.03, v: 0.35, f: 3500 + Math.random() * 2500, q: 3, at: i * 0.035 }); },
    katana: () => { noise({ d: 0.14, v: 0.55, f: 5000, f2: 1500, q: 1.5 }); tone({ f: 1500, f2: 700, d: 0.1, v: 0.15 }); },
    tsuki: () => { for (let i = 0; i < 3; i++) noise({ d: 0.04, v: 0.45, f: 3000, f2: 5000, q: 2, at: i * 0.05 }); },
    fuigo: () => { noise({ d: 0.4, v: 0.5, f: 300, f2: 900, q: 0.6, type: 'lowpass' }); },
    kanazuchi: () => { tone({ type: 'triangle', f: 1800, d: 0.06, v: 0.35 }); tone({ type: 'triangle', f: 2400, d: 0.1, v: 0.2, at: 0.03 }); },
    shikomi: () => { tone({ type: 'triangle', f: 700, d: 0.04, v: 0.2 }); for (let i = 0; i < 3; i++) tone({ type: 'triangle', f: 400 + i * 60, d: 0.04, v: 0.16, at: 0.06 + i * 0.07 }); },
    nezumi: () => { for (let i = 0; i < 8; i++) tone({ type: 'sawtooth', f: 900 + (i % 2) * 500, d: 0.05, v: 0.1, at: i * 0.05 }); noise({ d: 0.4, v: 0.25, f: 3000, q: 1 }); },
    kanshaku: () => { for (let i = 0; i < 3; i++) noise({ d: 0.04, v: 0.65, f: 2500 + i * 700, q: 1.2, at: i * 0.04 }); },
    dokasen: () => { noise({ d: 0.5, v: 0.25, f: 5000, q: 2 }); tone({ f: 1800, d: 0.03, v: 0.1, at: 0.1 }); },
    yukihanabi: () => { notes([1568, 2093, 2637, 3136], 0.05, 0.16, 'triangle'); noise({ d: 0.2, v: 0.25, f: 6000, q: 2, at: 0.05 }); },
    odama: () => { tone({ type: 'triangle', f: 200, f2: 800, d: 0.25, v: 0.25 }); noise({ d: 0.6, v: 0.7, f: 600, f2: 120, q: 0.7, at: 0.25 }); tone({ f: 120, f2: 40, d: 0.5, v: 0.4, at: 0.25 }); },
    dragon: () => { noise({ d: 0.6, v: 0.5, f: 1500, f2: 3500, q: 0.8 }); tone({ type: 'sawtooth', f: 300, f2: 900, d: 0.5, v: 0.12 }); },
    uchiwa: () => { noise({ d: 0.25, v: 0.45, f: 500, f2: 1200, q: 0.6, type: 'lowpass' }); noise({ d: 0.25, v: 0.4, f: 500, f2: 1200, q: 0.6, type: 'lowpass', at: 0.25 }); },
    sakuretsu: () => { noise({ d: 0.3, v: 0.75, f: 1200, f2: 150, q: 0.8 }); tone({ f: 160, f2: 50, d: 0.25, v: 0.4 }); },
    raiton: () => { noise({ d: 0.35, v: 0.7, f: 4000, f2: 300, q: 0.6 }); tone({ type: 'sawtooth', f: 1600, f2: 80, d: 0.3, v: 0.25 }); },
    // 結果
    hit: () => { tone({ f: 220, f2: 110, d: 0.08, v: 0.4 }); noise({ d: 0.06, v: 0.35, f: 1000, q: 1 }); },
    poisonTick: () => { tone({ type: 'triangle', f: 520, f2: 300, d: 0.09, v: 0.3 }); for (let i = 0; i < 2; i++) tone({ f: 380 + i * 90, f2: 620, d: 0.04, v: 0.12, at: 0.05 + i * 0.05 }); },
    block: () => { tone({ type: 'triangle', f: 1800, d: 0.05, v: 0.3 }); tone({ type: 'triangle', f: 1200, d: 0.08, v: 0.2, at: 0.04 }); },
    kill: () => { tone({ f: 520, f2: 80, d: 0.25, v: 0.4 }); noise({ d: 0.2, v: 0.35, f: 600, f2: 200, q: 1 }); },
    bossKill: () => { noise({ d: 0.7, v: 0.6, f: 900, f2: 90, q: 0.7 }); tone({ f: 300, f2: 40, d: 0.7, v: 0.45 }); },
    spawn: () => { for (let i = 0; i < 3; i++) tone({ f: 500 + i * 160, d: 0.04, v: 0.22, at: i * 0.05 }); },
    revive: () => notes([392, 523, 659, 784], 0.06, 0.28),
    steal: () => { tone({ f: 1200, f2: 600, d: 0.07, v: 0.28 }); tone({ f: 900, f2: 420, d: 0.07, v: 0.28, at: 0.08 }); },
    // 進行
    win: () => notes([523, 659, 784, 1047], 0.08),
    pick: () => { tone({ f: 988, d: 0.06, v: 0.28 }); tone({ f: 1319, d: 0.14, v: 0.28, at: 0.06 }); },
    treasure: () => notes([523, 659, 784, 1047, 0, 1047, 1319], 0.07),
    clear: () => { notes([523, 523, 523, 659, 0, 784, 0, 1047], 0.11); notes([131, 0, 165, 0, 196, 0, 262], 0.125, 0.25, 'triangle'); },
    complete: () => { notes([523, 659, 784, 1047, 784, 1047, 1319, 0, 1568], 0.1); notes([131, 165, 196, 262, 196, 262, 330, 0, 392], 0.1, 0.25, 'triangle'); },
    lose: () => notes([523, 494, 466, 440, 0, 349], 0.15, 0.3, 'triangle')
  };

  // 最初のタップで音を出せる状態にする（ブラウザは操作前の再生を止めるため）
  document.addEventListener('pointerdown', () => { if (on) ensure(); }, { once: true });

  return {
    play(name, delayMs = 0) {
      if (!on || !SE[name]) return;
      const go = () => { if (!ensure()) return; try { SE[name](); } catch (e) { /* 音が出なくてもゲームは続ける */ } };
      delayMs ? setTimeout(go, delayMs) : go();
    },
    isOn: () => on,
    toggle() {
      on = !on;
      localStorage.setItem(KEY, on ? 'on' : 'off');
      if (on) this.play('select');
    }
  };
})();
