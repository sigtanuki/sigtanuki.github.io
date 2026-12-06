// 忍び連戦 — BGM
// bgm/ フォルダに「場面名.mp3」（FILES に書いた曲はそのファイル）を置くと、その場面で流れる。無い場面は代わりの曲（FALLBACK）を順に探す
//   title  : タイトル・クリア・ゲームオーバーなど
//   battle : 通常戦（1〜10戦）と、その間の報酬・宝具・秘伝選び
//   extra  : 11戦目以降の通常戦と、その間の報酬選び
//   boss   : 強敵戦
// 今は title.mp3 と battle.wav（Bit Beats で作った曲）を置いてある。extra・boss は battle が流れる
const BGM = (() => {
  const KEY = 'shinobi-rensen-bgm';
  const FALLBACK = { title: ['title'], battle: ['battle', 'title'], extra: ['extra', 'battle', 'title'], boss: ['boss', 'battle', 'title'] };
  const VOLUME = 0.32;
  const FADE = 0.5; // 秒
  let on = localStorage.getItem(KEY) !== 'off';
  let ctx = null, master = null;
  let unlocked = false;
  let wantScene = 'title';
  let current = null; // { name, src, gain }
  const buffers = {}; // name -> AudioBuffer | null（ファイルが無い）| Promise（読み込み中）
  const ranges = {};  // name -> { start, end }（ループする範囲）| null
  // 曲ごとのループの長さ（秒）。音が鳴り始めた位置からこの長さで頭に戻る。末尾がフェードアウトする曲用
  // 書いていない曲は、末尾の無音の手前までをループする
  const LOOP_LEN = {
    title: 36.455714 // 魔王魂 8bit27：37秒あたりからフェードアウトするので、その手前で頭に戻す（波形を照合して求めた値）
  };
  // mp3 以外のファイルを使う曲
  const FILES = { battle: 'battle.wav' };
  // 曲ごとの「2周目からの戻り先」（秒）。イントロ付きの曲用。ループの終わりはファイルの最後
  // battle：Bit Beats の「イントロ＋ループ1周」書き出し。テンポ140・4拍子で、頭の4小節がイントロ（16拍 = 6.857秒）
  const LOOP_START = { battle: 16 * 60 / 140 };
  // 曲ごとの音量の倍率。曲どうしの大きさをそろえる（battle は title より平均で約6dB小さいので約2倍）
  const TRACK_GAIN = { battle: 1.9 };

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = VOLUME;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function load(name) {
    if (name in buffers) return Promise.resolve(buffers[name]);
    // ファイルが無い（404）ときだけ「無し」と覚える。通信の失敗なら次の機会に読み直す
    const p = fetch(`bgm/${FILES[name] || name + '.mp3'}`)
      .then(r => (r.ok ? r.arrayBuffer() : null))
      .then(ab => (ab ? new Promise((res, rej) => ctx.decodeAudioData(ab, res, rej)) : null))
      .then(buf => (buffers[name] = buf))
      .catch(() => { delete buffers[name]; return null; });
    buffers[name] = p;
    return p;
  }

  // 曲の頭と末尾の無音を探して、ループする範囲を決める（曲そのものは変えない）
  const SILENT = 0.001;
  function loopRange(buf) {
    const chans = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
    const loud = i => chans.some(c => Math.abs(c[i]) >= SILENT);
    let a = 0, z = buf.length - 1;
    while (a < z && !loud(a)) a++;
    while (z > a && !loud(z)) z--;
    if (z - a < buf.sampleRate) return null; // 1秒未満なら何もしない
    return { start: a / buf.sampleRate, end: (z + 1) / buf.sampleRate };
  }

  async function resolve(scene) {
    for (const name of FALLBACK[scene] || [scene]) {
      const buf = await load(name);
      if (buf) return { name, buf };
    }
    return null;
  }

  function stopCurrent() {
    if (!current) return;
    const { src, gain } = current;
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(gain.gain.value, t);
    gain.gain.linearRampToValueAtTime(0, t + FADE);
    src.stop(t + FADE + 0.05);
    current = null;
  }

  let seq = 0;
  async function apply() {
    if (!on || !unlocked || !ensure()) { if (ctx && current) stopCurrent(); return; }
    const my = ++seq;
    const track = await resolve(wantScene);
    if (my !== seq) return; // 読み込み中に場面が変わった
    if (!track) { stopCurrent(); return; }
    if (current && current.name === track.name) return; // 同じ曲なら流し続ける
    stopCurrent();
    const src = ctx.createBufferSource();
    src.buffer = track.buf;
    src.loop = true; // 継ぎ目なくループ。2周目以降は頭の無音とループ範囲の後ろを飛ばす
    if (!(track.name in ranges)) {
      const r = loopRange(track.buf);
      const len = LOOP_LEN[track.name];
      if (r && len && r.start + len < track.buf.duration) r.end = r.start + len;
      const ls = LOOP_START[track.name];
      if (r && ls != null && ls < track.buf.duration - 1) { r.start = ls; r.end = track.buf.duration; }
      ranges[track.name] = r;
    }
    const range = ranges[track.name];
    if (range) { src.loopStart = range.start; src.loopEnd = range.end; }
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(TRACK_GAIN[track.name] || 1, ctx.currentTime + FADE);
    src.connect(gain).connect(master);
    src.start();
    current = { name: track.name, src, gain };
  }

  // ブラウザは操作前の再生を止めるため、最初のタップで鳴らし始める
  document.addEventListener('pointerdown', () => { unlocked = true; apply(); }, { once: true });

  return {
    // 場面を伝える（同じ場面・同じ曲なら何もしない）
    scene(name) {
      if (name === wantScene && (current || !on || !unlocked)) return;
      wantScene = name;
      apply();
    },
    isOn: () => on,
    state: () => ({ scene: wantScene, playing: current && current.name, ctx: ctx && ctx.state, loop: current && ranges[current.name] }),
    toggle() {
      on = !on;
      localStorage.setItem(KEY, on ? 'on' : 'off');
      unlocked = true;
      apply();
    }
  };
})();
