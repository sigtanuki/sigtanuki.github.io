'use strict';
// =====================================================
// 忍び連戦 ゲームロジック & 描画
// =====================================================

const BEST_KEY = 'shinobi-rensen-best';
const $app = document.getElementById('app');

let S = null;          // ラン中の状態（null ならタイトル）
let showRules = false;
let uidSeq = 0;

// ---------- 汎用 ----------
const pick = arr => arr[Math.floor(Math.random() * arr.length)];
function weightedPick(weights) {
  const entries = Object.entries(weights).filter(([, w]) => w > 0);
  const total = entries.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [k, w] of entries) { if ((r -= w) < 0) return k; }
  return entries[entries.length - 1][0];
}
const tierFor = (table, wins) => table.filter(t => t.minWins <= wins).pop();
const has = key => S.treasures.includes(key);
const best = () => Number(localStorage.getItem(BEST_KEY) || 0);
function updateBest() { if (S.wins > best()) localStorage.setItem(BEST_KEY, S.wins); }
const totalInv = () => Object.values(S.inv).reduce((a, b) => a + b, 0);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isBossBattle = no => no % CONFIG.bossEvery === 0;

function log(text, cls = '') {
  S.log.unshift({ text, cls }); if (S.log.length > 120) S.log.pop();
  // 直近の行動（または戦闘開始）のログだけを画面に出す
  const fx = S.battle && S.battle.fx;
  if (fx) fx.lines.push({ text, cls });
}

// ---------- 敵生成 ----------
function makeEnemy(key, hp, opts = {}) {
  const def = ENEMIES[key];
  const e = { ...def, key, uid: ++uidSeq, hp, maxHp: hp, poison: 0, rageStacks: 0, revived: false, dead: false };
  if (def.learn) e.learned = [];
  if (def.split && opts.spawnHp) e.split = { ...def.split, hp: opts.spawnHp };
  return e;
}

// パーティのメンバー定義から敵を作る（狛犬は2体に展開）
function buildMembers(members) {
  const out = [];
  for (const [key, hp, opts] of members) {
    const def = ENEMIES[key];
    if (def.linked) {
      const linkId = ++uidSeq;
      for (const name of def.linked) out.push({ ...makeEnemy(key, hp, opts), name: `${def.name}（${name}）`, linkId });
    } else {
      out.push(makeEnemy(key, hp, opts));
    }
  }
  return out;
}

function makeBoss(key) {
  const def = BOSSES[key];
  const n = Math.min(S.bossesFought, def.hp.length - 1);
  const hp = def.hp[n];
  if (def.orochi) {
    return Array.from({ length: def.heads }, (_, i) => ({
      ...def, key, name: `オロチの首${i + 1}`, uid: ++uidSeq, hp, maxHp: hp, poison: 0, rageStacks: 0, dead: false, boss: true
    }));
  }
  const boss = { ...def, key, uid: ++uidSeq, hp, maxHp: hp, poison: 0, rageStacks: 0, revived: false, dead: false, boss: true, phase: 0 };
  const minions = (def.minions || []).map(k => makeEnemy(k, def.minionHp[n]));
  return [boss, ...minions];
}

// 通常戦：戦闘番号のグループから抽選（同じパーティは連続しない）
function rollParty(no) {
  const gi = ENEMY_GROUPS.findIndex(g => g.battles.includes(no));
  const g = ENEMY_GROUPS[gi] || ENEMY_GROUPS[ENEMY_GROUPS.length - 1];
  let cands = g.parties.map((p, i) => i).filter(i => !(S.lastParty && S.lastParty.g === gi && S.lastParty.i === i));
  if (!cands.length) cands = g.parties.map((p, i) => i);
  const weights = {};
  for (const i of cands) weights[i] = g.parties[i].w || 1;
  const i = Number(weightedPick(weights));
  S.lastParty = { g: gi, i };
  return buildMembers(g.parties[i].members);
}

function rollBoss(exclude) {
  return pick(Object.keys(BOSSES).filter(k => k !== exclude));
}

function nextBossBattleNo() {
  return Math.min(CONFIG.finalAt, Math.ceil((S.wins + 1) / CONFIG.bossEvery) * CONFIG.bossEvery);
}

// ---------- ラン進行 ----------
function newRun() {
  S = {
    screen: 'battle', wins: 0, inv: {}, treasures: [], kanpaUsed: false, lastParty: null,
    bossesFought: 0, nextBoss: null, battle: null, log: [], selected: null,
    rewardOptions: null, treasureOptions: null, afterReward: null, newRecord: false,
    pendingClear: false, cleared: false,
    record: { start: Date.now(), battles: [], rewards: [] }, saved: false
  };
  for (const k of TOOL_ORDER) S.inv[k] = CONFIG.startInventory[k] || 0;
  S.nextBoss = rollBoss(null);
  startBattle();
}

function startBattle() {
  const no = S.wins + 1;
  const isBoss = isBossBattle(no);
  const bossKey = isBoss ? S.nextBoss : null;
  const enemies = isBoss ? makeBoss(bossKey) : rollParty(no);
  S.battle = { no, enemies, isBoss, bossKey, smoke: 0, orochiKills: 0, actionDealt: new Map(), killsThisAction: 0, makibishiUsed: false, stolen: {}, fx: { hits: {}, lines: [], shown: false } };
  S.record.battles.push({ no, boss: isBoss, foes: foesLabel(isBoss, bossKey, enemies), startInv: totalInv(), used: 0, won: false });
  S.selected = null;
  S.screen = 'battle';
  log(`── 第${no}戦${isBoss ? '（強敵）' : ''} ──`, 'sep');
  log(isBoss ? `${BOSSES[bossKey].label || BOSSES[bossKey].name}が現れた！` : `${enemies.map(e => e.name).join('、')}が現れた`);
  // 看破の術：次の強敵戦で強敵の特性を無効化（1回）
  if (isBoss && has('kanpa') && !S.kanpaUsed) {
    S.kanpaUsed = true;
    for (const e of enemies) if (e.boss) sealTraits(e);
    log('看破の術：強敵の特性を見破った！', 'good');
  }
  if (has('hiroimono')) {
    const k = Math.random() < 0.5 ? 'shuriken' : 'makibishi';
    log(addTool(k, 1) ? `拾い物：${TOOLS[k].name}を1つ拾った` : `拾い物：${TOOLS[k].name}は上限のため拾えなかった`, 'good');
  }
  if (has('doton')) dotonStrike();
  if (S.battle.enemies.every(e => e.dead)) winBattle();
  render();
}

function sealTraits(e) {
  Object.assign(e, { immune: [], weak: null, poisonImmune: false, halfPhys: false, cap: 0, threshold: 0, kyubi: false, sealed: true });
}

// 土遁の術：ランダムな敵1体に4、他の敵（最大3体）に1
function dotonStrike() {
  const b = S.battle;
  b.actionDealt = new Map();
  b.killsThisAction = 0;
  const alive = b.enemies.filter(e => !e.dead);
  if (!alive.length) return;
  const main = pick(alive);
  const others = alive.filter(e => e !== main).sort(() => Math.random() - 0.5).slice(0, 3);
  dealDamage(main, 4, d => [`土遁の術：${main.name}に${d}ダメージ`, 'good']);
  for (const e of others) {
    if (!e.dead) dealDamage(e, 1, d => [`土遁の術：${e.name}に${d}ダメージ`, 'good']);
  }
}

// 鎖鎌：撃破時の余剰ダメージを他のランダムな敵へ（さらに倒せば連鎖）
function spillOver(amount) {
  while (amount > 0) {
    const cands = S.battle.enemies.filter(x => !x.dead);
    if (!cands.length) return;
    const t = pick(cands);
    const before = t.hp;
    const r = dealDamage(t, amount, d => [`鎖鎌：${t.name}に${d}ダメージ`, 'good']);
    amount = r.killed ? r.dealt - before : 0;
  }
}

// ---------- ダメージ計算 ----------
function currentImmune(e) {
  return e.kyubi ? KYUBI_PHASES[e.phase] : (e.immune || []);
}

// 盾：盾鬼が生きている間、ほかの敵は攻撃・毒・煙玉・宝具の効果を受けない
function isProtected(e) {
  return !e.shield && S.battle.enemies.some(x => x.shield && !x.dead && x !== e);
}

// 直撃ダメージの計算（毒・がしゃどくろの上限・硬化は含まない）
function calcHit(e, toolKey) {
  const t = TOOLS[toolKey];
  const notes = [];
  if (!t.dmg) return { dmg: 0, notes };
  if (isProtected(e)) return { dmg: 0, notes: ['盾に防がれた'] };
  if (e.learn && e.learned.includes(toolKey)) return { dmg: 0, notes: ['学習済み'] };
  let d = t.dmg;
  if (toolKey === 'shuriken' && has('toishi')) { d += 1; notes.push('研ぎ石+1'); }
  if (toolKey === 'makibishi' && has('tetsuMakibishi') && !S.battle.makibishiUsed) { d *= 2; notes.push('鉄まきびし1発目×2'); }
  if (currentImmune(e).includes(t.type)) {
    if (toolKey === 'makibishi' && t.type === 'phys' && has('tetsuMakibishi')) notes.push('無効貫通');
    else return { dmg: 0, notes: [`${DMG_TYPES[t.type]}無効`] };
  }
  if (e.weak && e.weak.includes(t.type)) { d *= 2; notes.push('弱点×2'); }
  if (e.rage && e.rageStacks) { d += e.rageStacks; notes.push(`怒り+${e.rageStacks}`); }
  const sm = smokeOf(e);
  if (sm) { d *= 2 ** sm; notes.push(`煙玉×${2 ** sm}`); }
  if (e.reduce) { d = Math.max(0, d - e.reduce); notes.push(`軽減-${e.reduce}`); }
  if (e.halfPhys && t.type === 'phys') { d = Math.floor(d / 2); notes.push('物理半減'); }
  if (e.threshold && d <= e.threshold) { d = 0; notes.push(`${e.threshold}以下無効`); }
  return { dmg: d, notes };
}

// 煙玉の効果段数（不死者の復活・分裂で生まれた敵はそれまでの煙玉を受けない。鎌鼬は煙払い）
function smokeOf(e) {
  if (e.smokeImmune || isProtected(e)) return 0;
  return Math.max(0, S.battle.smoke - (e.smokeOffset || 0));
}

function capRemaining(e) {
  if (!e.cap) return Infinity;
  return Math.max(0, e.cap - (S.battle.actionDealt.get(e.uid) || 0));
}

// describe(dealt, capped) を渡すと、撃破・再生のログより先にダメージのログを書く
// 盾・硬化はここで判定するので、毒や宝具のダメージにも効く
function dealDamage(e, amount, describe) {
  let capped = false, blocked = null;
  if (amount > 0 && isProtected(e)) { amount = 0; blocked = '盾に防がれた'; }
  else if (amount > 0 && e.harden && !e.cracked) { e.cracked = true; amount = 0; blocked = '硬化で無効・殻が割れた'; }
  if (e.cap) {
    const rem = capRemaining(e);
    if (amount > rem) { amount = Math.max(0, rem); capped = true; }
    S.battle.actionDealt.set(e.uid, (S.battle.actionDealt.get(e.uid) || 0) + amount);
  }
  if (describe) {
    const [text, cls] = describe(Math.max(0, amount), capped);
    log(text + (blocked ? `（${blocked}）` : ''), cls);
  }
  const fx = S.battle.fx;
  const note = (x, d) => { if (fx) fx.hits[x.uid] = (fx.hits[x.uid] || 0) + d; };
  if (amount <= 0) { note(e, 0); return { dealt: 0, killed: false, capped }; }
  // 一心同体：HPを共有する仲間にも同じだけ入る
  const group = e.linkId ? S.battle.enemies.filter(x => x.linkId === e.linkId && !x.dead) : [e];
  for (const x of group) { x.hp -= amount; note(x, amount); }
  let killed = false;
  if (e.hp <= 0) {
    for (const x of group) { const k = onDeath(x); if (x === e) killed = k; }
  }
  return { dealt: amount, killed, capped };
}

function onDeath(e) {
  const b = S.battle;
  e.hp = 0;
  if (e.revive && !e.revived) {
    e.revived = true; e.hp = e.maxHp;
    e.poison = 0; e.smokeOffset = b.smoke;
    log(`${e.name}がHP満タンで蘇った！（毒・煙玉の効果が消えた）`, 'warn');
    return false;
  }
  e.dead = true;
  b.killsThisAction++;
  log(`${e.name}を倒した`, 'good');
  if (e.orochi && !e.sealed) {
    b.orochiKills++;
    if (b.orochiKills % CONFIG.orochiReviveEvery === 0) {
      const h = pick(b.enemies.filter(x => x.orochi && x.dead));
      h.dead = false; h.hp = h.maxHp; h.poison = 0;
      log(`${h.name}が再生した！`, 'warn');
    }
  }
  // 分裂：倒すと子が生まれる（煙玉は引き継がない）
  if (e.split) {
    const def = ENEMIES[e.split.key];
    for (let i = 0; i < e.split.count; i++) {
      const c = makeEnemy(e.split.key, e.split.hp);
      c.smokeOffset = b.smoke;
      b.enemies.push(c);
    }
    log(`${e.name}から${def.name}が${e.split.count}体生まれた！`, 'warn');
  }
  return true;
}

// 泥棒：忍具を使うたび、生きている泥棒1体につきランダムな種類の忍具を1つ奪う
function thiefSteal() {
  const b = S.battle;
  for (const e of b.enemies) {
    if (e.dead || !e.thief) continue;
    const kinds = TOOL_ORDER.filter(k => S.inv[k] > 0);
    if (!kinds.length) return;
    const k = pick(kinds);
    S.inv[k]--;
    b.stolen[k] = (b.stolen[k] || 0) + 1;
    log(`${e.name}に${TOOLS[k].name}を1つ奪われた！`, 'warn');
  }
}

// ---------- 行動 ----------
function useTool(key, targetUid) {
  const b = S.battle;
  const t = TOOLS[key];
  if (!S.inv[key]) return;
  b.fx = { hits: {}, lines: [], shown: false };
  S.inv[key]--;
  curRec().used++;
  b.actionDealt = new Map();
  b.killsThisAction = 0;
  log(`▶ ${t.name}を使った`, 'act');

  if (t.smoke) { b.smoke++; log(`煙のなかで与ダメージ×${2 ** b.smoke}`, 'good'); }

  const alive = b.enemies.filter(e => !e.dead);
  const targets = t.target === 'single' ? alive.filter(e => e.uid === targetUid)
    : t.target === 'all' ? alive : [];

  const applyPoison = () => {
    if (!t.poison) return;
    for (const e of targets) {
      if (e.dead) continue;
      if (isProtected(e)) { log(`${e.name}への毒は盾に防がれた`); continue; }
      if (e.poisonImmune) { log(`${e.name}に毒は効かない`); continue; }
      e.poison += t.poison;
      log(`${e.name}に毒${t.poison}（計${e.poison}）`);
    }
  };

  for (const e of targets) {
    if (e.dead || !t.dmg) continue;
    const r = calcHit(e, key);
    const before = e.hp;
    const res = dealDamage(e, r.dmg, (d, capped) => {
      const notes = [...r.notes, ...(capped ? ['上限'] : [])];
      return [`${e.name}に${d}ダメージ${notes.length ? `（${notes.join('・')}）` : ''}`];
    });
    if (e.rage) e.rageStacks++;
    if (e.learn && res.dealt > 0 && !e.learned.includes(key)) e.learned.push(key);
    if (has('kusarigama') && res.killed && res.dealt > before) spillOver(res.dealt - before);
  }
  if (key === 'makibishi') b.makibishiUsed = true;

  if (CONFIG.poisonTicksOnApply) applyPoison();
  // 毒：忍具を使うたびに毒の数だけ固定ダメージ（盾に守られている間は入らない）
  for (const e of b.enemies) {
    if (e.dead || e.poison <= 0) continue;
    if (e.learn && e.learned.includes('poison')) {
      log(`毒：${e.name}に0ダメージ（学習済み）`, 'poison');
      continue;
    }
    const res = dealDamage(e, e.poison, (d, capped) => [`毒：${e.name}に${d}ダメージ${capped ? '（上限）' : ''}`, 'poison']);
    if (e.learn && res.dealt > 0) e.learned.push('poison');
  }
  if (!CONFIG.poisonTicksOnApply) applyPoison();

  for (const e of b.enemies) {
    if (e.kyubi && !e.dead) {
      e.phase ^= 1;
      log(`${e.name}の無効が「${KYUBI_PHASES[e.phase].map(x => DMG_TYPES[x]).join('・')}」に入れ替わった`, 'warn');
    }
  }
  // クナイ：この行動中に敵を倒していれば（毒などによる撃破も含む）返ってくる
  if (t.returnOnKill && b.killsThisAction > 0) { addTool('kunai', 1); log('クナイが手元に戻った', 'good'); }

  if (!b.enemies.every(e => e.dead)) thiefSteal();

  if (S.selected && !S.inv[S.selected]) S.selected = null;
  checkEnd();
  render();
}

function checkEnd() {
  const b = S.battle;
  if (b.enemies.every(e => e.dead)) return winBattle();
  if (totalInv() === 0) return gameOver('忍具が尽きた……');
}

function winBattle() {
  const b = S.battle;
  S.wins++;
  curRec().won = true;
  updateBest();
  log(`勝利！（${S.wins}勝）`, 'good');
  // 泥棒に奪われた忍具を取り返す（上限を超えた分は捨てる）
  const stolen = Object.entries(b.stolen || {}).filter(([, n]) => n > 0);
  if (stolen.length) {
    log(`奪われた忍具を取り返した：${itemsLabel(Object.fromEntries(stolen))}`, 'good');
    for (const [k, n] of stolen) {
      const got = addTool(k, n);
      if (got < n) log(`${TOOLS[k].name}は上限${CONFIG.maxPerTool}個のため${n - got}個あふれた`, 'warn');
    }
    b.stolen = {};
  }
  if (b.isBoss) {
    S.bossesFought++;
    S.nextBoss = rollBoss(b.bossKey);
  }
  S.selected = null;
  if (S.wins >= CONFIG.finalAt) {
    S.newRecord = true;
    S.screen = 'complete';
    saveRun('完全制覇');
    return;
  }
  if (S.wins === CONFIG.clearAt) S.pendingClear = true;
  S.rewardOptions = rollRewards(3 + (has('senrihin') ? 1 : 0));
  S.afterReward = b.isBoss ? 'treasure' : null;
  S.screen = 'reward';
}

// 報酬・宝具を選び終えたら次へ（クリア直後はクリア画面を挟む）
function proceed() {
  if (S.pendingClear) {
    S.pendingClear = false;
    S.cleared = true;
    S.screen = 'clear';
    return render();
  }
  startBattle();
}

function gameOver(reason) {
  S.newRecord = S.wins > 0 && S.wins >= best();
  updateBest();
  S.reason = reason;
  S.screen = 'gameover';
  saveRun(reason === '降参した' ? '降参' : S.cleared ? 'クリア後に敗北' : '敗北');
}

// ---------- 報酬 ----------
function rollRewards(n) {
  const rates = tierFor(REWARD_RATES, S.wins).rates;
  const used = new Set();
  const out = [];
  let guard = 0;
  while (out.length < n && guard++ < 500) {
    const g = weightedPick(rates);
    const avail = REWARD_POOL[g].map((_, i) => `${g}:${i}`).filter(id => !used.has(id));
    if (!avail.length) continue;
    const id = pick(avail);
    used.add(id);
    out.push({ group: g, items: REWARD_POOL[g][Number(id.split(':')[1])] });
  }
  return out;
}

// 所持上限を考慮して忍具を加える。実際に増えた数を返す
function addTool(k, n) {
  const before = S.inv[k];
  S.inv[k] = Math.min(CONFIG.maxPerTool, before + n);
  return S.inv[k] - before;
}

function gainItems(items) {
  log(`${itemsLabel(items)}を獲得`, 'good');
  for (const [k, n] of Object.entries(items)) {
    const got = addTool(k, n);
    if (got < n) log(`${TOOLS[k].name}は上限${CONFIG.maxPerTool}個のため${n - got}個あふれた`, 'warn');
  }
}
const itemsLabel = items => Object.entries(items).map(([k, n]) => `${TOOLS[k].name}×${n}`).join('＋');

function chooseReward(i) {
  S.record.rewards.push({ after: S.wins, pick: itemsLabel(S.rewardOptions[i].items), offered: S.rewardOptions.map(o => itemsLabel(o.items)) });
  gainItems(S.rewardOptions[i].items);
  S.rewardOptions = null;
  if (S.afterReward === 'treasure') {
    S.afterReward = null;
    const pool = Object.keys(TREASURES).filter(k => !S.treasures.includes(k));
    const n = Math.min(pool.length, 3 + (has('senrihin') ? 1 : 0));
    if (n > 0) {
      S.treasureOptions = [...pool].sort(() => Math.random() - 0.5).slice(0, n);
      S.screen = 'treasure';
      return render();
    }
  }
  proceed();
}

function chooseTreasure(key) {
  S.treasures.push(key);
  S.treasureOptions = null;
  log(`宝具「${TREASURES[key].name}」を獲得`, 'good');
  if (key === 'hiden') {
    S.rewardOptions = REWARD_POOL.R.map(items => ({ group: 'R', items }));
    S.screen = 'hiden';
    return render();
  }
  proceed();
}

function chooseHiden(i) {
  S.record.rewards.push({ after: S.wins, pick: '秘伝：' + itemsLabel(S.rewardOptions[i].items), offered: [] });
  gainItems(S.rewardOptions[i].items);
  S.rewardOptions = null;
  proceed();
}

// ---------- ランの記録 ----------
const RUNS_KEY = 'shinobi-rensen-runs';
const RUNS_MAX = 300;
let showHistory = false;
let openRun = null;

const curRec = () => S.record.battles[S.record.battles.length - 1];

// 戦闘の相手を「霊9・小鬼5・小鬼5」の形で残す（HPも残すのはバランス変更前後を見分けるため）
function foesLabel(isBoss, bossKey, enemies) {
  if (isBoss) {
    const def = BOSSES[bossKey];
    return `${def.label || def.name}（HP${enemies[0].maxHp}${def.orochi ? '×' + def.heads : ''}）`;
  }
  const seen = new Set();
  return enemies.filter(e => !e.linkId || (!seen.has(e.linkId) && seen.add(e.linkId)))
    .map(e => `${e.linkId ? ENEMIES[e.key].name : e.name}${e.maxHp}`).join('・');
}

function loadRuns() {
  try { return JSON.parse(localStorage.getItem(RUNS_KEY)) || []; } catch { return []; }
}

function saveRun(outcome) {
  if (S.saved) return;
  S.saved = true;
  const last = curRec();
  const run = {
    date: new Date().toISOString(), outcome, wins: S.wins,
    endAt: last && !last.won ? `第${last.no}戦 ${last.foes}` : '',
    treasures: S.treasures.map(k => TREASURES[k].name),
    endInv: itemsLabel(Object.fromEntries(TOOL_ORDER.filter(k => S.inv[k] > 0).map(k => [k, S.inv[k]]))) || 'なし',
    battles: S.record.battles, rewards: S.record.rewards
  };
  const runs = loadRuns();
  runs.unshift(run);
  localStorage.setItem(RUNS_KEY, JSON.stringify(runs.slice(0, RUNS_MAX)));
}

const fmtDate = iso => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const pct = (a, n) => n ? `${Math.round(a / n * 100)}%` : '-';

function runText(r) {
  const lines = [`■ ${fmtDate(r.date)}  ${r.outcome}  ${r.wins}勝${r.endAt ? '  終了：' + r.endAt : ''}`,
    `宝具：${r.treasures.join('・') || 'なし'}　最後の所持：${r.endInv}`];
  for (const b of r.battles) {
    const rw = r.rewards.filter(x => x.after === b.no).map(x => x.pick).join(' / ');
    lines.push(`  第${b.no}戦 ${b.foes}　開始時${b.startInv}個・使用${b.used}個${b.won ? '' : '（敗北）'}${rw ? '　報酬：' + rw : ''}`);
  }
  return lines.join('\n');
}

function copyRuns(btn) {
  const text = loadRuns().map(runText).join('\n\n');
  const done = () => { btn.textContent = 'コピーしました'; setTimeout(() => { btn.textContent = 'テキストでコピー'; }, 1500); };
  if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => fallbackCopy(text, done));
  else fallbackCopy(text, done);
}
function fallbackCopy(text, done) {
  const ta = document.createElement('textarea');
  ta.value = text; document.body.appendChild(ta); ta.select();
  try { document.execCommand('copy'); done(); } finally { ta.remove(); }
}

function renderHistory() {
  const runs = loadRuns();
  const n = runs.length;
  const clears = runs.filter(r => r.wins >= CONFIG.clearAt).length;
  const completes = runs.filter(r => r.wins >= CONFIG.finalAt).length;
  const avg = n ? (runs.reduce((a, r) => a + r.wins, 0) / n).toFixed(1) : '-';
  // どこで負けたか（戦闘番号別・相手別）。降参と帰還は数えない
  const byNo = {}, byFoe = {};
  for (const r of runs) {
    const last = r.battles[r.battles.length - 1];
    if (!last || last.won || r.outcome === '降参') continue;
    byNo[last.no] = (byNo[last.no] || 0) + 1;
    byFoe[last.foes] = (byFoe[last.foes] || 0) + 1;
  }
  const maxNo = Math.max(1, ...Object.values(byNo));
  const noRows = Array.from({ length: CONFIG.finalAt }, (_, i) => i + 1).map(no => {
    const c = byNo[no] || 0;
    return `<div class="hrow"><span class="hno ${isBossBattle(no) ? 'boss' : ''}">${no}</span><span class="hbar"><span style="width:${c / maxNo * 100}%"></span></span><span class="hcnt">${c || ''}</span></div>`;
  }).join('');
  const foeRows = Object.entries(byFoe).sort((a, b) => b[1] - a[1]).slice(0, 8)
    .map(([f, c]) => `<li>${esc(f)} <span class="mute">×${c}</span></li>`).join('');
  const list = runs.map((r, i) => `
    <div class="run ${r.wins >= CONFIG.finalAt ? 'complete' : r.wins >= CONFIG.clearAt ? 'clear' : ''}">
      <button class="run-head" data-act="openRun" data-i="${i}">
        <span class="mute">${fmtDate(r.date)}</span>
        <b>${r.wins}勝</b>
        <span>${esc(r.outcome)}</span>
        <span class="mute grow">${esc(r.endAt)}</span>
        <span class="mute">${esc(r.treasures.join('・'))}</span>
      </button>
      ${openRun === i ? `<pre class="run-detail">${esc(runText(r))}</pre>` : ''}
    </div>`).join('');
  return `
  <main class="panel history">
    <h2>ランの記録</h2>
    ${n ? `
    <div class="hstats">
      <div class="stat"><span class="label">ラン数</span><span class="val">${n}</span></div>
      <div class="stat"><span class="label">平均勝利</span><span class="val">${avg}</span></div>
      <div class="stat"><span class="label">クリア（${CONFIG.clearAt}勝）</span><span class="val">${clears}<small class="mute"> / ${pct(clears, n)}</small></span></div>
      <div class="stat"><span class="label">完全制覇（${CONFIG.finalAt}勝）</span><span class="val">${completes}<small class="mute"> / ${pct(completes, n)}</small></span></div>
    </div>
    <div class="hcols">
      <div><h3>負けた戦闘</h3>${noRows}</div>
      <div><h3>負けた相手（多い順）</h3><ul class="foes">${foeRows || '<li class="mute">なし</li>'}</ul></div>
    </div>
    <h3>ラン一覧（新しい順・クリックで詳細）</h3>
    <div class="runs">${list}</div>` : '<p class="mute">まだ記録がありません。ランを終えると自動で記録されます。</p>'}
    <div class="row">
      <button class="btn primary" data-act="closeHistory">タイトルへ</button>
      ${n ? '<button class="btn" data-act="copyRuns">テキストでコピー</button><button class="btn danger" data-act="clearRuns">記録を消去</button>' : ''}
    </div>
  </main>`;
}

// ---------- 描画 ----------
function traitTags(e) {
  const tags = [];
  const imm = currentImmune(e);
  if (imm.length) {
    const isAllElem = ELEMENTS.every(x => imm.includes(x)) && imm.length === 3;
    tags.push(['bad', isAllElem ? '属性無効' : `${imm.map(x => DMG_TYPES[x]).join('・')}無効`]);
  }
  if (e.weak) tags.push(['weak', `${e.weak.map(x => DMG_TYPES[x]).join('・')}2倍`]);
  if (e.reduce) tags.push(['bad', `被ダメ-${e.reduce}`]);
  if (e.rage) tags.push(['weak', `怒り+${e.rageStacks}`]);
  if (e.revive) tags.push([e.revived ? 'mute' : 'bad', e.revived ? '復活済み' : '復活1回']);
  if (e.poisonImmune) tags.push(['bad', '毒無効']);
  if (e.halfPhys) tags.push(['bad', '物理半減']);
  if (e.cap) tags.push(['bad', `1行動の被ダメ上限${e.cap}`]);
  if (e.threshold) tags.push(['bad', `${e.threshold}以下無効`]);
  if (e.orochi && !e.sealed) tags.push(['bad', `${CONFIG.orochiReviveEvery}体倒すごとに1体再生`]);
  if (e.sealed) tags.push(['weak', '看破：特性無効']);
  if (e.kyubi) tags.push(['mute', '忍具を使うたび無効が入れ替わる']);
  if (e.shield) tags.push(['bad', '盾：仲間を守る']);
  if (!e.dead && isProtected(e)) tags.push(['mute', '盾に守られている']);
  if (e.thief) tags.push(['bad', '泥棒：使うたび忍具を奪う']);
  if (e.harden) tags.push(e.cracked ? ['mute', '殻割れ'] : ['bad', '硬化：最初のダメージ無効']);
  if (e.split) tags.push(['bad', `分裂：倒すと${ENEMIES[e.split.key].name}×${e.split.count}`]);
  if (e.linkId) tags.push(['bad', '一心同体：HP共有']);
  if (e.smokeImmune) tags.push(['bad', '煙払い：煙玉無効']);
  if (e.learn) {
    const names = e.learned.map(k => k === 'poison' ? '毒' : TOOLS[k].name);
    tags.push(['bad', names.length ? `学習済み：${names.join('・')}` : '学習：同じ忍具は1度しか効かない']);
  }
  return tags.map(([c, t]) => `<span class="tag ${c}">${esc(t)}</span>`).join('');
}

function previewFor(e) {
  const key = S.selected;
  if (!key || e.dead) return '';
  const t = TOOLS[key];
  if (!t.dmg || t.target === 'none') return '';
  const r = calcHit(e, key);
  let d = Math.min(r.dmg, e.cap || Infinity);
  if (e.harden && !e.cracked) d = 0;
  return `<div class="preview ${d === 0 ? 'zero' : ''}">直撃 ${d}</div>`;
}

// 直前の行動で受けたダメージを敵カードの上に浮かべる（描画1回だけ）
function damagePop(e) {
  const fx = S.battle.fx;
  if (!fx || fx.shown || !(e.uid in fx.hits)) return '';
  const d = fx.hits[e.uid];
  return `<span class="dmgpop ${d ? '' : 'zero'}">${d ? '-' + d : '0'}</span>`;
}

function enemyCard(e) {
  const pct = Math.max(0, e.hp / e.maxHp * 100);
  const name = e.boss
    ? `<button class="linkish" data-act="info" data-kind="boss" data-key="${e.key}">${esc(e.name)}</button>`
    : esc(e.name);
  return `
  <div class="enemy ${e.dead ? 'dead' : ''} ${e.boss ? 'boss' : ''}" data-uid="${e.uid}">
    <div class="ename">${name}</div>
    <div class="hpbar"><div class="hpfill" style="width:${pct}%"></div></div>
    <div class="hptext">${e.dead ? '撃破' : `HP ${e.hp} / ${e.maxHp}`}</div>
    <div class="tags">${traitTags(e)}${e.poison && !e.dead ? `<span class="tag poison">毒${e.poison}</span>` : ''}</div>
    ${previewFor(e)}${damagePop(e)}
  </div>`;
}

function headerHtml() {
  const nb = BOSSES[S.nextBoss];
  const showBoss = S.wins < CONFIG.finalAt;
  const extra = S.wins >= CONFIG.clearAt;
  const winsStat = extra
    ? `<div class="stat extra-stat"><span class="label">EXTRA 完全制覇まで</span><span class="val">${S.wins - CONFIG.clearAt}<small> / ${CONFIG.finalAt - CONFIG.clearAt}</small></span></div>`
    : `<div class="stat"><span class="label">勝利数</span><span class="val">${S.wins}<small class="mute"> / ${CONFIG.clearAt}</small></span></div>`;
  return `
  <header class="topbar ${extra ? 'extra' : ''}">
    ${winsStat}
    <div class="stat"><span class="label">最高</span><span class="val">${best()}</span></div>
    ${showBoss ? `<div class="stat"><span class="label">次の強敵（第${nextBossBattleNo()}戦）</span><span class="val"><button class="linkish" data-act="info" data-kind="boss" data-key="${S.nextBoss}">${esc(nb.label || nb.name)}</button>${has('kanpa') && !S.kanpaUsed ? '<small class="kanpa">（看破済み）</small>' : ''}</span></div>` : ''}
    <div class="topbtns">
      <button class="btn small" data-act="rules">遊び方</button>
      <button class="btn small danger" data-act="surrender">降参</button>
    </div>
    <div class="stat grow"><span class="label">宝具</span><span class="val small">${
      S.treasures.length ? S.treasures.map(k => `<button class="chip ${k === 'kanpa' && S.kanpaUsed ? 'used' : ''}" data-act="info" data-kind="treasure" data-key="${k}">${esc(TREASURES[k].name)}</button>`).join('') : '<span class="mute">なし</span>'
    }</span></div>
  </header>`;
}

// 忍具スロット：1行目 クナイ＋コモン2種、2行目 アンコモン3種、3行目 レア3種。0個は空スロット
const TOOL_ROWS = [['kunai', 'shuriken', 'makibishi'], ['fukiya', 'bakuchiku', 'hyoya'], ['kemuri', 'dokugiri', 'raiton']];
function inventoryHtml(active) {
  return `<div class="inventory">${TOOL_ROWS.flat().map(k => {
    const n = S.inv[k];
    if (!n) return '<div class="tool empty"></div>';
    const t = TOOLS[k];
    const cls = k === 'kunai' ? 'r-SP' : `r-${t.rarity}`;
    const sel = active && S.selected === k;
    return `<div class="tool ${cls} ${active ? 'drag' : ''} ${sel ? 'selected' : ''}" ${active ? `data-tool="${k}"` : ''}>
      ${sel ? `<span class="tshort">${esc(t.short)}</span>` : `<span class="tname">${esc(t.name)}</span>`}<span class="tcount ${n >= CONFIG.maxPerTool ? 'max' : ''}">×${n}</span>
    </div>`;
  }).join('')}</div>`;
}

function renderBattle() {
  const b = S.battle;
  const stolen = Object.entries(b.stolen || {}).filter(([, n]) => n > 0);
  const lines = b.fx ? b.fx.lines.filter(l => l.cls !== 'sep') : [];
  return `${headerHtml()}
  <main class="battle ${b.no > CONFIG.clearAt ? 'extra' : ''}">
    <div class="battle-info">
      <span>${b.no > CONFIG.clearAt ? `<b class="extra-label">EXTRA</b> 第${b.no}戦` : `第${b.no}戦`}${b.isBoss ? ' <b class="bosslabel">強敵戦</b>' : ''}</span>
      ${b.smoke ? `<span class="smoke">煙玉 与ダメ×${2 ** b.smoke}</span>` : ''}
      <span class="mute">残り忍具 ${totalInv()}</span>
      ${stolen.length ? `<span class="stolen">奪われた忍具：${esc(itemsLabel(Object.fromEntries(stolen)))}（勝てば戻る）</span>` : ''}
    </div>
    <div class="enemies">${b.enemies.map(enemyCard).join('')}</div>
    <div class="recent-log">${lines.length ? lines.map(l => `<div class="${l.cls}">${esc(l.text)}</div>`).join('') : '<span class="mute">忍具をタップで説明、敵へドラッグして使う</span>'}</div>
    ${inventoryHtml(true)}
  </main>`;
}

function rewardCards(act) {
  return `<div class="choices">${S.rewardOptions.map((o, i) => `
    <button class="choice g-${o.group}" data-act="${act}" data-i="${i}">
      <span class="grp">${{ C: 'コモン', UC: 'アンコモン', R: 'レア' }[o.group]}</span>
      ${Object.entries(o.items).map(([k, n]) => {
        const over = S.inv[k] + n - CONFIG.maxPerTool;
        return `<span class="item"><b>${esc(TOOLS[k].name)}</b> ×${n}${over > 0 ? `<em class="over">上限で${Math.min(over, n)}個あふれる</em>` : ''}<small>${esc(TOOLS[k].desc)}</small></span>`;
      }).join('')}
    </button>`).join('')}</div>`;
}

function renderReward() {
  return `${headerHtml()}
  <main class="panel">
    <h2>勝利！ 報酬を1つ選んでください</h2>
    ${rewardCards('reward')}
    <h3>現在の所持忍具</h3>${inventoryHtml(false)}
  </main>`;
}

function renderHiden() {
  return `${headerHtml()}
  <main class="panel">
    <h2>秘伝の包み：レア報酬から1つ選んでください</h2>
    ${rewardCards('hiden')}
    <h3>現在の所持忍具</h3>${inventoryHtml(false)}
  </main>`;
}

function renderTreasure() {
  return `${headerHtml()}
  <main class="panel">
    <h2>強敵撃破！ 宝具を1つ選んでください</h2>
    <div class="choices">${S.treasureOptions.map(k => `
      <button class="choice g-T" data-act="treasure" data-key="${k}">
        <span class="grp">宝具</span>
        <span class="item"><b>${esc(TREASURES[k].name)}</b><small>${esc(TREASURES[k].desc)}</small></span>
      </button>`).join('')}</div>
  </main>`;
}

function renderClear() {
  return `
  <main class="center">
    <h1>クリア！</h1>
    <p class="big">${S.wins} 勝</p>
    <p>${CONFIG.clearAt}戦を勝ち抜いた。ここから先は完全制覇（${CONFIG.finalAt}戦）への挑戦。</p>
    <div class="row"><button class="btn primary" data-act="continue">完全制覇に挑む</button><button class="btn" data-act="retire">ここで終える</button></div>
  </main>`;
}

function renderGameOver() {
  const title = S.cleared ? 'クリア' : '敗北';
  return `
  <main class="center">
    <h1>${title}</h1>
    <p>${esc(S.reason || '')}</p>
    <p class="big">${S.wins} 勝</p>
    ${S.newRecord ? '<p class="record">最高記録！</p>' : `<p>最高記録：${best()} 勝</p>`}
    <div class="row"><button class="btn primary" data-act="start">もう一度</button><button class="btn" data-act="title">タイトルへ</button></div>
  </main>`;
}

function renderComplete() {
  return `
  <main class="center">
    <h1>完全制覇！</h1>
    <p class="big">${S.wins} 勝</p>
    <p class="record">全${CONFIG.finalAt}戦を勝ち抜いた！</p>
    <div class="row"><button class="btn primary" data-act="start">もう一度</button><button class="btn" data-act="title">タイトルへ</button></div>
  </main>`;
}

function renderTitle() {
  const b = best();
  const badge = b >= CONFIG.finalAt ? '（完全制覇）' : b >= CONFIG.clearAt ? '（クリア）' : '';
  return `
  <main class="center title">
    <h1>忍び連戦</h1>
    <p>忍具はすべて使い切り。切らさずに${CONFIG.clearAt}戦を勝ち抜け。${CONFIG.finalAt}戦で完全制覇。</p>
    <p>最高記録：${b} 勝${badge}</p>
    <div class="row"><button class="btn primary" data-act="start">出陣</button><button class="btn" data-act="rules">遊び方</button><button class="btn" data-act="history">ランの記録</button></div>
  </main>`;
}

// ---------- 遊び方（2ページ） ----------
function rulesHtml(page) {
  const body = page === 1 ? `
    <h2>遊び方 <small class="mute">1 / 2</small></h2>
    <h3>基本ルール</h3>
    <ul>
      <li>忍具を使って敵をすべて倒すと勝利。敵は攻撃してこないが、<b>忍具が尽きた時点で負け</b>。</li>
      <li>${CONFIG.clearAt}戦勝ち抜けばクリア、${CONFIG.finalAt}戦で完全制覇。</li>
      <li>忍具はすべて使い切り。各忍具は最大${CONFIG.maxPerTool}個まで持て、上限を超えた分は捨てられる。</li>
      <li>勝利すると3つの報酬から1つ選んで忍具を補充できる。</li>
      <li>${CONFIG.bossEvery}戦に1度は強敵戦。勝つと宝具を1つ獲得できる。次の強敵は画面上部で確認できる。</li>
      <li>クナイ（紫）：使った行動中に敵を倒すと（毒による撃破も含む）手元に戻る。</li>
    </ul>
    <h3>毒と煙玉</h3>
    <ul>
      <li>毒：忍具を使うたびに、毒の数だけ固定ダメージ${CONFIG.poisonTicksOnApply ? '（付与したその行動から入る）' : '（付与した次の行動から入る）'}。重ねるほど増える。</li>
      <li>毒は煙玉・弱点・怒り・軽減・しきい値の影響を受けない。盾・硬化・がしゃどくろの上限には防がれる。</li>
      <li>煙玉：その戦闘中、忍具の直撃ダメージが×2（重ねるごとに×4、×8…）。毒には乗らない。</li>
      <li>不死者が復活したときや、分裂で生まれた敵には、それまでの毒・煙玉の効果は残らない。</li>
    </ul>
    <h3>操作</h3>
    <ul>
      <li>忍具をタップ：説明と、各敵への直撃ダメージを表示。</li>
      <li>忍具を敵へドラッグ：単体の忍具はその敵に、全体・対象なしの忍具は敵のエリアに落とすと使う。</li>
      <li>強敵の名前・宝具をタップ：特性や効果を表示。</li>
      <li>降参：画面上部のボタンから（確認あり）。</li>
    </ul>` : `
    <h2>遊び方 <small class="mute">2 / 2</small></h2>
    <h3>ダメージ計算の順番</h3>
    <ol>
      <li>基本ダメージ＋宝具ボーナス（研ぎ石は手裏剣+1、鉄まきびしは各戦闘の1発目が×2）</li>
      <li>無効なら0（鉄まきびしは物理無効を貫通）</li>
      <li>弱点×2 → 怒り+n → 煙玉×2ⁿ</li>
      <li>岩鬼の軽減 → 鬼武者の物理半減（切り捨て） → 大天狗の3以下無効</li>
      <li>がしゃどくろは1行動の合計（毒含む）が上限5</li>
      <li>盾に守られている敵・硬化した敵には0</li>
    </ol>
    <h3>敵の特性</h3>
    <ul>
      <li>盾：生きている間、ほかの敵への攻撃・毒・煙玉・宝具の効果をすべて防ぐ。</li>
      <li>泥棒：忍具を使うたび、ランダムな種類の忍具を1つ奪う。勝てば取り返せる。</li>
      <li>硬化：最初に受けるダメージ（毒・宝具も含む）を無効にする。</li>
      <li>分裂：倒すと子が生まれる（煙玉の効果は引き継がない）。</li>
      <li>一心同体：2体でHPを共有する。全体攻撃や毒は2体分入る。</li>
      <li>煙払い：煙玉の効果を受けない。</li>
      <li>学習：一度ダメージを受けた種類の忍具（毒も含む）は、その戦闘中効かない。</li>
    </ul>`;
  return `
  <div class="modal" data-act="closeRules"><div class="modal-body">
    ${body}
    <div class="modal-nav">
      ${page === 2 ? '<button class="btn" data-act="rulesPage" data-page="1">← 前へ</button>' : '<span></span>'}
      <button class="btn" data-act="closeRules">閉じる</button>
      ${page === 1 ? '<button class="btn primary" data-act="rulesPage" data-page="2">次へ →</button>' : '<span></span>'}
    </div>
  </div></div>`;
}

// ---------- 説明・確認のポップアップ ----------
let modal = null; // { kind: 'info', title, lines } | { kind: 'confirm', text, yes }

function bossInfo(key) {
  const d = BOSSES[key];
  const n = Math.min(S.bossesFought, d.hp.length - 1);
  const hp = d.orochi ? `首${d.heads}体・各HP${d.hp[n]}` : `HP${d.hp[n]}${d.minions ? `（小鬼HP${d.minionHp[n]}×${d.minions.length}）` : ''}`;
  const lines = [d.desc, `${hp}（第${(n + 1) * CONFIG.bossEvery}戦の場合）`];
  if (key === S.nextBoss && has('kanpa') && !S.kanpaUsed) lines.push('看破の術により、この強敵の特性は無効になる。');
  return { kind: 'info', title: d.label || d.name, lines };
}

function treasureInfo(key) {
  const lines = [TREASURES[key].desc];
  if (key === 'kanpa' && S.kanpaUsed) lines.push('（使用済み）');
  return { kind: 'info', title: TREASURES[key].name, lines };
}

function modalHtml() {
  if (!modal) return '';
  if (modal.kind === 'info') return `
  <div class="modal" data-act="closeModal"><div class="modal-body small">
    <h2>${esc(modal.title)}</h2>
    ${modal.lines.map(l => `<p>${esc(l)}</p>`).join('')}
    <div class="modal-nav"><span></span><button class="btn primary" data-act="closeModal">閉じる</button><span></span></div>
  </div></div>`;
  return `
  <div class="modal" data-act="closeModal"><div class="modal-body small">
    <p>${esc(modal.text)}</p>
    <div class="modal-nav"><button class="btn" data-act="closeModal">いいえ</button><span></span><button class="btn danger" data-act="confirmYes">はい</button></div>
  </div></div>`;
}

function render() {
  let html;
  if (showHistory) html = renderHistory();
  else if (!S) html = renderTitle();
  else html = ({ battle: renderBattle, reward: renderReward, treasure: renderTreasure, hiden: renderHiden,
    clear: renderClear, complete: renderComplete, gameover: renderGameOver })[S.screen]();
  $app.innerHTML = html + (showRules ? rulesHtml(showRules) : '') + modalHtml();
  if (S && S.battle && S.battle.fx) S.battle.fx.shown = true;
}

// ---------- 入力：クリック ----------
$app.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  if (el.classList.contains('modal') && ev.target.closest('.modal-body')) return;
  const act = el.dataset.act;
  switch (act) {
    case 'start': newRun(); break;
    case 'title': S = null; showHistory = false; render(); break;
    case 'history': showHistory = true; openRun = null; render(); break;
    case 'closeHistory': showHistory = false; render(); break;
    case 'openRun': openRun = openRun === Number(el.dataset.i) ? null : Number(el.dataset.i); render(); break;
    case 'copyRuns': copyRuns(el); break;
    case 'clearRuns':
      modal = { kind: 'confirm', text: 'ランの記録をすべて消去しますか？（元に戻せません）', yes: () => localStorage.removeItem(RUNS_KEY) };
      render();
      break;
    case 'rules': showRules = 1; render(); break;
    case 'rulesPage': showRules = Number(el.dataset.page); render(); break;
    case 'closeRules': showRules = 0; render(); break;
    case 'info':
      modal = el.dataset.kind === 'boss' ? bossInfo(el.dataset.key) : treasureInfo(el.dataset.key);
      render();
      break;
    case 'closeModal': modal = null; render(); break;
    case 'confirmYes': { const f = modal && modal.yes; modal = null; if (f) f(); render(); break; }
    case 'reward': chooseReward(Number(el.dataset.i)); break;
    case 'hiden': chooseHiden(Number(el.dataset.i)); break;
    case 'treasure': chooseTreasure(el.dataset.key); break;
    case 'continue': startBattle(); break;
    case 'retire': S.newRecord = S.wins >= best(); S.reason = `${S.wins}戦を勝ち抜いて帰還した`; S.screen = 'gameover'; saveRun('クリア（帰還）'); render(); break;
    case 'surrender':
      modal = { kind: 'confirm', text: '降参しますか？（このランは負けとして記録されます）', yes: () => gameOver('降参した') };
      render();
      break;
  }
});

// ---------- 入力：忍具のタップ（説明）とドラッグ＆ドロップ（使用） ----------
// タッチでも動くよう Pointer Events で自前実装。8px 以上動いたらドラッグ扱い
let drag = null;
let dropHl = null;
let dragEndAt = 0; // ドラッグ直後に飛んでくる click を無視するため

document.addEventListener('click', ev => {
  if (Date.now() - dragEndAt < 350) { ev.stopPropagation(); ev.preventDefault(); return; }
  if (!S || S.screen !== 'battle' || modal || showRules) return;
  const tool = ev.target.closest('[data-tool]');
  if (tool) { S.selected = S.selected === tool.dataset.tool ? null : tool.dataset.tool; render(); return; }
  if (S.selected) { S.selected = null; if (!ev.target.closest('[data-act]')) render(); }
}, true);

function dropTarget(key, x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  if (TOOLS[key].target === 'single') {
    const card = el.closest('.enemy:not(.dead)');
    return card ? { el: card, uid: Number(card.dataset.uid) } : null;
  }
  const zone = el.closest('.enemies');
  return zone ? { el: zone, uid: null } : null;
}

function setDropHl(t) {
  if (dropHl) dropHl.classList.remove('drop-hover');
  dropHl = t ? t.el : null;
  if (dropHl) dropHl.classList.add('drop-hover');
}

function endDrag() {
  if (drag && drag.ghost) drag.ghost.remove();
  document.body.classList.remove('dragging');
  setDropHl(null);
  drag = null;
}

document.addEventListener('pointerdown', ev => {
  if (drag) { cancelDrag(); return; } // ドラッグ中に別のボタンが押されたら取り消す
  if (ev.button !== 0) return;
  const el = ev.target.closest('[data-tool]');
  if (!el || !S || S.screen !== 'battle' || modal || showRules) return;
  drag = { key: el.dataset.tool, x: ev.clientX, y: ev.clientY, active: false, ghost: null };
});

document.addEventListener('pointermove', ev => {
  if (!drag) return;
  // 左ボタンが離れているのに pointerup が来なかった場合（右クリックのメニューなど）は取り消す
  if (ev.pointerType === 'mouse' && !(ev.buttons & 1)) { cancelDrag(); return; }
  if (!drag.active) {
    if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 8) return;
    drag.active = true;
    S.selected = drag.key;
    render();
    const g = document.createElement('div');
    g.className = 'drag-ghost';
    g.textContent = TOOLS[drag.key].name;
    document.body.appendChild(g);
    drag.ghost = g;
    document.body.classList.add('dragging');
  }
  ev.preventDefault();
  drag.ghost.style.left = `${ev.clientX}px`;
  drag.ghost.style.top = `${ev.clientY}px`;
  setDropHl(dropTarget(drag.key, ev.clientX, ev.clientY));
}, { passive: false });

document.addEventListener('pointerup', ev => {
  if (!drag) return;
  const { key, active } = drag;
  const target = active ? dropTarget(key, ev.clientX, ev.clientY) : null;
  endDrag();
  if (!active) return; // タップは click で処理する
  dragEndAt = Date.now();
  if (target && S.screen === 'battle' && S.inv[key] > 0) useTool(key, target.uid);
  else render();
});

function cancelDrag() {
  if (!drag) return;
  const wasActive = drag.active;
  endDrag();
  if (wasActive) { dragEndAt = Date.now(); render(); }
}
document.addEventListener('pointercancel', cancelDrag);
document.addEventListener('contextmenu', ev => { if (drag) { ev.preventDefault(); cancelDrag(); } });
window.addEventListener('blur', cancelDrag);

render();
