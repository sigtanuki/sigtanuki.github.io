// 忍び連戦 — コレクション（ランの記録・忍具図鑑・宝具図鑑・敵図鑑・実績）
// game.js より先に読み込む。中の関数は game.js のもの（S, loadRuns など）を呼んだときに使う。
//
// 図鑑は「出会ったもの」だけ中身が見える。記録は localStorage の DEX_KEY に1つのJSONで保存：
//   tools{忍具: 手に入れた回数} used{忍具: 使った回数} treasures{宝具: 取った回数}
//   seen{敵: 出会った回数} kills{敵: 倒した回数} ach{実績: 解除した日時} wins runs maxBurst
// 自動プレイ（window.BOT_MODE）では記録しない。

const DEX_KEY = 'shinobi-rensen-dex';
let coll = null; // null | 'menu' | 'history' | 'tools' | 'treasures' | 'enemies' | 'ach'
let dexCache = null;

// ---------- 図鑑に並べるもの ----------
const RARITY_NAME = { C: 'コモン', UC: 'アンコモン', R: 'レア' };
function dexToolList() {
  const keys = [];
  const add = k => { if (TOOLS[k] && !keys.includes(k)) keys.push(k); };
  for (const id of CHAR_ORDER) {
    const c = CHARS[id];
    if (!c.toolRows) continue;
    c.toolRows.flat().forEach(add);
    if (c.rewardPool) for (const g of ['C', 'UC', 'R']) for (const items of c.rewardPool[g] || []) Object.keys(items).forEach(add);
  }
  return keys;
}
function dexTreasureList() {
  const keys = [];
  for (const id of CHAR_ORDER) for (const k of CHARS[id].treasures || []) if (TREASURES[k] && !keys.includes(k)) keys.push(k);
  return keys;
}
const dexEnemyList = () => [...Object.keys(ENEMIES).map(k => ({ key: k, boss: false })), ...Object.keys(BOSSES).map(k => ({ key: k, boss: true }))];
const enemyId = (key, boss) => (boss ? 'boss:' : '') + key;

// ---------- 実績 ----------
function achList() {
  const L = [
    { id: 'firstWin', name: '初陣', desc: '初めて戦闘に勝つ' },
    { id: 'firstBoss', name: '強敵討ち', desc: '初めて強敵を倒す' },
    { id: 'clear', name: '十番勝負', desc: `いずれかのキャラで${CONFIG.clearAt}勝する（クリア）` },
    { id: 'complete', name: '完全制覇', desc: `いずれかのキャラで${CONFIG.finalAt}勝する` }
  ];
  for (const id of CHAR_ORDER) if (CHARS[id].ready) {
    L.push({ id: `clear_${id}`, name: `${CHARS[id].name}の免許`, desc: `${CHARS[id].name}でクリアする` });
    L.push({ id: `complete_${id}`, name: `${CHARS[id].name}の皆伝`, desc: `${CHARS[id].name}で完全制覇する` });
  }
  L.push(
    { id: 'allBosses', name: '強敵総なめ', desc: 'すべての強敵を一度は倒す' },
    { id: 'runs10', name: '場数を踏む', desc: 'ランを10回終える' },
    { id: 'wins100', name: '百戦錬磨', desc: '通算100勝する' },
    { id: 'thrift', name: '温存の極意', desc: `${CONFIG.clearAt}勝した時点で忍具を20個以上持っている` },
    { id: 'multiKill', name: '一網打尽', desc: '1回の行動で敵を3体以上倒す' },
    { id: 'poison10', name: '猛毒', desc: '1体の敵に毒を10以上ためる' },
    { id: 'bigBurst', name: '大輪の華', desc: '1回の炸裂で10以上のダメージを与える' },
    { id: 'dexTools', name: '忍具通', desc: '忍具図鑑をすべて埋める' },
    { id: 'dexTreasures', name: '宝具蒐集家', desc: '宝具図鑑をすべて埋める' },
    { id: 'dexEnemies', name: '妖怪博士', desc: '敵図鑑をすべて埋める' }
  );
  return L;
}

// ---------- 保存 ----------
function dexLoad() {
  if (dexCache) return dexCache;
  let d = null;
  try { d = JSON.parse(localStorage.getItem(DEX_KEY)); } catch { d = null; }
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  if (d && typeof d === 'object') {
    dexCache = { tools: obj(d.tools), used: obj(d.used), treasures: obj(d.treasures), seen: obj(d.seen), kills: obj(d.kills), ach: obj(d.ach),
      wins: Number(d.wins) || 0, runs: Number(d.runs) || 0, maxBurst: Number(d.maxBurst) || 0 };
  } else {
    dexCache = dexBackfill(); // 図鑑を入れる前に遊んだ分を、ランの記録から拾っておく
    dexSave();
  }
  return dexCache;
}
function dexSave() { if (dexCache) localStorage.setItem(DEX_KEY, JSON.stringify(dexCache)); }
const dexOff = () => !!window.BOT_MODE;

function dexBackfill() {
  const d = { tools: {}, used: {}, treasures: {}, seen: {}, kills: {}, ach: {}, wins: 0, runs: 0, maxBurst: 0 };
  const runs = typeof loadRuns === 'function' ? loadRuns() : [];
  const tNames = Object.fromEntries(Object.entries(TREASURES).map(([k, t]) => [t.name, k]));
  const toolKeys = dexToolList();
  for (const r of runs) {
    d.runs++;
    d.wins += r.wins;
    for (const n of r.treasures) if (tNames[n]) d.treasures[tNames[n]] = (d.treasures[tNames[n]] || 0) + 1;
    const c = CHARS[r.char];
    if (c && c.startInventory) for (const k of Object.keys(c.startInventory)) d.tools[k] = d.tools[k] || 1;
    for (const x of r.rewards) for (const k of toolKeys) if (x.pick.includes(TOOLS[k].name)) d.tools[k] = (d.tools[k] || 0) + 1;
    for (const b of r.battles) {
      if (b.boss) {
        for (const [k, def] of Object.entries(BOSSES)) if (b.foes.startsWith(def.label || def.name)) {
          const id = enemyId(k, true);
          d.seen[id] = (d.seen[id] || 0) + 1;
          if (b.won) d.kills[id] = (d.kills[id] || 0) + 1;
        }
      } else {
        for (const [k, def] of Object.entries(ENEMIES)) if (b.foes.includes(def.name)) {
          d.seen[k] = (d.seen[k] || 0) + 1;
          if (b.won) d.kills[k] = (d.kills[k] || 0) + 1;
        }
      }
    }
  }
  dexCache = d;
  achCheckAll(true);
  return d;
}

// ---------- 記録する（game.js から呼ぶ） ----------
function dexTool(k, n = 1) { if (dexOff() || !TOOLS[k] || n <= 0) return; const d = dexLoad(); d.tools[k] = (d.tools[k] || 0) + n; achCheckDex(); dexSave(); }
function dexUse(k) { if (dexOff()) return; const d = dexLoad(); d.used[k] = (d.used[k] || 0) + 1; if (!d.tools[k]) d.tools[k] = 1; achCheckDex(); dexSave(); }
function dexTreasure(k) { if (dexOff()) return; const d = dexLoad(); d.treasures[k] = (d.treasures[k] || 0) + 1; achCheckDex(); dexSave(); }
function dexSee(enemies) {
  if (dexOff()) return;
  const d = dexLoad();
  let changed = false;
  for (const e of enemies) {
    const id = enemyId(e.key, !!e.boss);
    if (e.dexSeen) continue;
    e.dexSeen = true;
    d.seen[id] = (d.seen[id] || 0) + 1;
    changed = true;
  }
  if (changed) { achCheckDex(); dexSave(); }
}
function dexKill(e) {
  if (dexOff()) return;
  const d = dexLoad();
  if (e.boss) return; // 強敵は戦闘に勝った回数で数える（dexWin）
  d.kills[e.key] = (d.kills[e.key] || 0) + 1;
  dexSave();
}
// 戦闘に勝ったとき（S.wins を増やしたあと）
function dexWin(b) {
  if (dexOff()) return;
  const d = dexLoad();
  d.wins++;
  if (b.isBoss) { const id = enemyId(b.bossKey, true); d.kills[id] = (d.kills[id] || 0) + 1; }
  achGet('firstWin');
  if (b.isBoss) achGet('firstBoss');
  if (Object.keys(BOSSES).every(k => d.kills[enemyId(k, true)])) achGet('allBosses');
  if (d.wins >= 100) achGet('wins100');
  if (S.wins === CONFIG.clearAt) {
    achGet('clear'); achGet(`clear_${S.char}`);
    if (totalInv() >= 20) achGet('thrift');
  }
  if (S.wins >= CONFIG.finalAt) { achGet('complete'); achGet(`complete_${S.char}`); }
  dexSave();
}
function dexRunEnd() { if (dexOff()) return; const d = dexLoad(); d.runs++; if (d.runs >= 10) achGet('runs10'); dexSave(); }
// 1回の行動のあと：一網打尽・猛毒
function dexAction(b) {
  if (dexOff()) return;
  if (b.killsThisAction >= 3) achGet('multiKill');
  if (b.enemies.some(e => !e.dead && e.poison >= 10)) achGet('poison10');
  dexSee(b.enemies);
  dexSave();
}
function dexBurst(dealt) {
  if (dexOff()) return;
  const d = dexLoad();
  if (dealt > d.maxBurst) d.maxBurst = dealt;
  if (dealt >= 10) achGet('bigBurst');
}

// ---------- 実績の判定 ----------
function achGet(id, quiet) {
  const d = dexLoad();
  if (d.ach[id]) return;
  const a = achList().find(x => x.id === id);
  if (!a) return;
  d.ach[id] = new Date().toISOString();
  if (!quiet) achToast(a);
}
function achCheckDex(quiet) {
  const d = dexLoad();
  if (dexToolList().every(k => d.tools[k])) achGet('dexTools', quiet);
  if (dexTreasureList().every(k => d.treasures[k])) achGet('dexTreasures', quiet);
  if (dexEnemyList().every(x => d.seen[enemyId(x.key, x.boss)])) achGet('dexEnemies', quiet);
}
// 過去の記録から取れる実績（図鑑を入れる前の分）。通知は出さない
function achCheckAll(quiet) {
  const d = dexLoad();
  const bestFor = id => (typeof bestOf === 'function' ? bestOf(id) : 0);
  if (d.wins > 0) achGet('firstWin', quiet);
  if (Object.keys(BOSSES).some(k => d.kills[enemyId(k, true)])) achGet('firstBoss', quiet);
  if (Object.keys(BOSSES).every(k => d.kills[enemyId(k, true)])) achGet('allBosses', quiet);
  if (d.wins >= 100) achGet('wins100', quiet);
  if (d.runs >= 10) achGet('runs10', quiet);
  for (const id of CHAR_ORDER) {
    if (bestFor(id) >= CONFIG.clearAt) { achGet('clear', quiet); achGet(`clear_${id}`, quiet); }
    if (bestFor(id) >= CONFIG.finalAt) { achGet('complete', quiet); achGet(`complete_${id}`, quiet); }
  }
  achCheckDex(quiet);
}

// 実績解除の通知（画面の描き直しに巻き込まれないよう、#app の外に出す）
function achToast(a) {
  let box = document.getElementById('toasts');
  if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const el = document.createElement('div');
  el.className = 'toast';
  el.innerHTML = `<small>実績解除</small><b>${esc(a.name)}</b><span>${esc(a.desc)}</span>`;
  box.appendChild(el);
  SFX.play('treasure', 300);
  setTimeout(() => el.remove(), 4200);
}

// ---------- 画面 ----------
function renderCollection() {
  if (coll === 'history') return renderHistory();
  const d = dexLoad();
  const back = coll === 'menu' ? '<button class="btn primary" data-act="title">タイトルへ</button>' : '<button class="btn primary" data-act="coll" data-to="menu">戻る</button>';
  if (coll === 'menu') {
    const tl = dexToolList(), tr = dexTreasureList(), en = dexEnemyList(), ac = achList();
    const cnt = (list, f) => `${list.filter(f).length} / ${list.length}`;
    const item = (to, name, sub) => `<button class="choice coll-item" data-act="coll" data-to="${to}"><b>${name}</b><span class="mute">${sub}</span></button>`;
    return `
  <main class="panel coll">
    <h2>コレクション</h2>
    <div class="coll-menu">
      ${item('history', 'ランの記録', `${loadRuns().length}回`)}
      ${item('tools', '忍具図鑑', cnt(tl, k => d.tools[k]))}
      ${item('treasures', '宝具図鑑', cnt(tr, k => d.treasures[k]))}
      ${item('enemies', '敵図鑑', cnt(en, x => d.seen[enemyId(x.key, x.boss)]))}
      ${item('ach', '実績', cnt(ac, a => d.ach[a.id]))}
    </div>
    <p class="mute">通算 ${d.wins}勝・${d.runs}ラン</p>
    <div class="row">${back}</div>
  </main>`;
  }
  let title, body;
  if (coll === 'tools') {
    const list = dexToolList();
    title = `忍具図鑑 <small class="mute">${list.filter(k => d.tools[k]).length} / ${list.length}</small>`;
    body = `<div class="dex-grid">${list.map(k => d.tools[k]
      ? `<button class="dex-card" data-act="dexInfo" data-kind="tool" data-key="${k}">${iconImg(k, 'dex-icon')}<span>${esc(TOOLS[k].name)}</span></button>`
      : `<div class="dex-card unknown">${iconImg(k, 'dex-icon')}<span>？？？</span></div>`).join('')}</div>`;
  } else if (coll === 'treasures') {
    const list = dexTreasureList();
    title = `宝具図鑑 <small class="mute">${list.filter(k => d.treasures[k]).length} / ${list.length}</small>`;
    body = `<div class="dex-grid">${list.map(k => d.treasures[k]
      ? `<button class="dex-card" data-act="dexInfo" data-kind="treasure" data-key="${k}">${iconImg(k, 'dex-icon')}<span>${esc(TREASURES[k].name)}</span></button>`
      : `<div class="dex-card unknown">${iconImg(k, 'dex-icon')}<span>？？？</span></div>`).join('')}</div>`;
  } else if (coll === 'enemies') {
    const list = dexEnemyList();
    title = `敵図鑑 <small class="mute">${list.filter(x => d.seen[enemyId(x.key, x.boss)]).length} / ${list.length}</small>`;
    const card = x => {
      const id = enemyId(x.key, x.boss);
      const def = x.boss ? BOSSES[x.key] : ENEMIES[x.key];
      const a = enemyArtUrl(x.key, x.key === 'komainu' ? 'a' : x.key === 'kyubi' ? 0 : undefined);
      const img = a ? `<img class="dex-art" src="${a.url}" alt="" draggable="false">` : '';
      return d.seen[id]
        ? `<button class="dex-card foe-card ${x.boss ? 'boss' : ''}" data-act="dexInfo" data-kind="enemy" data-key="${id}">${img}<span>${esc(x.boss ? def.name : def.name)}</span></button>`
        : `<div class="dex-card foe-card unknown ${x.boss ? 'boss' : ''}">${img}<span>？？？</span></div>`;
    };
    body = `<h3>通常の敵</h3><div class="dex-grid">${list.filter(x => !x.boss).map(card).join('')}</div>
      <h3>強敵</h3><div class="dex-grid">${list.filter(x => x.boss).map(card).join('')}</div>`;
  } else {
    const list = achList();
    title = `実績 <small class="mute">${list.filter(a => d.ach[a.id]).length} / ${list.length}</small>`;
    body = `<div class="ach-list">${list.map(a => {
      const got = d.ach[a.id];
      return `<div class="ach ${got ? 'got' : ''}"><span class="ach-mark">${got ? '★' : '☆'}</span><b>${esc(a.name)}</b><span class="mute">${esc(a.desc)}</span>${got ? `<small class="mute">${fmtDate(got)}</small>` : ''}</div>`;
    }).join('')}</div>`;
  }
  return `
  <main class="panel coll">
    <h2>${title}</h2>
    ${body}
    <div class="row">${back}</div>
  </main>`;
}

// 図鑑のカードをタップしたときの説明
function dexInfo(kind, key) {
  const d = dexLoad();
  const users = f => CHAR_ORDER.filter(id => f(CHARS[id])).map(id => CHARS[id].name).join('・');
  if (kind === 'tool') {
    const t = TOOLS[key];
    const special = CHAR_ORDER.some(id => CHARS[id].special === key);
    const lines = [t.desc, `${special ? '専用忍具' : RARITY_NAME[t.rarity] || ''}${t.short ? `　${t.short}` : ''}`];
    const who = users(c => (c.toolRows || []).flat().includes(key) || (c.rewardPool && ['C', 'UC', 'R'].some(g => (c.rewardPool[g] || []).some(it => key in it))));
    if (who) lines.push(`使うキャラ：${who}`);
    lines.push(`手に入れた回数：${d.tools[key] || 0}　使った回数：${d.used[key] || 0}`);
    return { kind: 'info', title: t.name, icon: key, lines };
  }
  if (kind === 'treasure') {
    const t = TREASURES[key];
    const lines = [t.desc];
    for (const id of CHAR_ORDER) { const x = CHARS[id].treasureDesc && CHARS[id].treasureDesc[key]; if (x) lines.push(`${CHARS[id].name}：${x}`); }
    const who = users(c => (c.treasures || []).includes(key));
    if (who) lines.push(`出るキャラ：${who}`);
    lines.push(`取った回数：${d.treasures[key] || 0}`);
    return { kind: 'info', title: t.name, icon: key, lines };
  }
  const boss = key.startsWith('boss:');
  const k = boss ? key.slice(5) : key;
  const def = boss ? BOSSES[k] : ENEMIES[k];
  const lines = boss ? [def.desc, `HP：${def.hp.join(' / ')}${def.heads ? `（首1体あたり・${def.heads}体）` : ''}（5戦目 / 10戦目 / 15戦目）`] : enemyDexLines(def);
  lines.push(`出会った回数：${d.seen[key] || 0}　倒した回数：${d.kills[key] || 0}`);
  return { kind: 'info', title: def.label || def.name, lines };
}
function enemyDexLines(e) {
  const L = [];
  if (e.immune) L.push(`${e.immune.map(x => DMG_TYPES[x]).join('・')}のダメージが効かない。`);
  if (e.weak) L.push(`${e.weak.map(x => DMG_TYPES[x]).join('・')}のダメージが2倍。`);
  if (e.reduce) L.push(`受けるダメージを${e.reduce}減らす（毒は除く）。`);
  if (e.rage) L.push('攻撃を受けるたびに怒り、受けるダメージが1ずつ増える。');
  if (e.revive) L.push('倒すと一度だけHP満タンで復活する（毒・炸薬・煙玉の効果は消える）。');
  if (e.shield) L.push('盾：生きている間、ほかの敵への攻撃・毒・煙玉・宝具の効果をすべて防ぐ。');
  if (e.thief) L.push('泥棒：忍具を使うたび、ランダムな忍具を1つ奪う（勝てば取り返せる）。');
  if (e.harden) L.push('硬化：最初に受けるダメージを無効にする。');
  if (e.split) L.push(`分裂：倒すと${ENEMIES[e.split.key].name}が${e.split.count}体生まれる。`);
  if (e.linked) L.push('一心同体：2体でHPを共有する。全体攻撃と毒は1体ずつ入る。');
  if (e.smokeImmune) L.push('煙払い：煙玉・煙幕の効果を受けない。');
  if (e.learn) L.push('学習：一度ダメージを受けた忍具（その忍具の毒も）と、一度受けた煙玉・煙幕は以後効かない。');
  if (!L.length) L.push('特性なし。');
  return L;
}
