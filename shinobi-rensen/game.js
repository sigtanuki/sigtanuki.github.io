'use strict';
// =====================================================
// 忍び連戦 ゲームロジック & 描画
// =====================================================

const BEST_KEY = 'shinobi-rensen-best'; // 忍者の最高記録（キャラ追加前からの値をそのまま使う）。他のキャラは「BEST_KEY-キャラ名」
const $app = document.getElementById('app');

let S = null;          // ラン中の状態（null ならタイトル）
let showRules = false;
let showSelect = false; // キャラ選択画面

// ---------- キャラ ----------
// キャラを持っているか。今は無料キャラだけ。アプリ版ではここをストアの購入記録（Steam なら DLC）で判定する
const Owned = { has: id => !!(CHARS[id] && CHARS[id].free) };
const playable = id => !!(CHARS[id] && CHARS[id].ready && Owned.has(id));
const CH = () => CHARS[S.char];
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
const bestKey = id => (id === 'ninja' ? BEST_KEY : `${BEST_KEY}-${id}`);
const bestOf = id => Number(localStorage.getItem(bestKey(id)) || 0);
const best = () => bestOf(S.char);
const bestAll = () => Math.max(0, ...CHAR_ORDER.map(bestOf));
function updateBest() { if (S.wins > best()) localStorage.setItem(bestKey(S.char), S.wins); }
const toolMax = k => (TOOLS[k].katana && S && S.kt ? S.kt.uses : TOOLS[k].max || CONFIG.maxPerTool);
// 手元の数（突きは刀と本数を分け合う）
const stock = k => S.inv[TOOLS[k].shareWith || k] || 0;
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
  if (def.summon) boss.summonHp = def.summon.hp[n]; // 土蜘蛛が呼ぶ子蜘蛛のHP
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
  return pick(Object.keys(BOSSES).filter(k => k !== exclude && !CH().bossBan.includes(k)));
}

function nextBossBattleNo() {
  return Math.min(CONFIG.finalAt, Math.ceil((S.wins + 1) / CONFIG.bossEvery) * CONFIG.bossEvery);
}

// ---------- ラン進行 ----------
function newRun(charId) {
  S = {
    char: charId, screen: 'battle', wins: 0, inv: {}, treasures: [], kanpaUsed: false, lastParty: null,
    bossesFought: 0, nextBoss: null, battle: null, log: [], selected: null,
    rewardOptions: null, treasureOptions: null, afterReward: null, newRecord: false,
    pendingClear: false, cleared: false,
    record: { start: Date.now(), battles: [], rewards: [] }, saved: false
  };
  for (const k of TOOL_ORDER) S.inv[k] = CH().startInventory[k] || 0;
  S.kt = CH().katana ? { ...CH().katana } : null; // 刀鍛冶の刀の強さ（鍛錬で育つ）
  for (const [k, n] of Object.entries(CH().startInventory)) dexTool(k, n);
  if (S.kt) dexTool('katana');
  S.nextBoss = rollBoss(null);
  startBattle();
}

function startBattle() {
  const no = S.wins + 1;
  const isBoss = isBossBattle(no);
  const bossKey = isBoss ? S.nextBoss : null;
  const enemies = isBoss ? makeBoss(bossKey) : rollParty(no);
  S.battle = { no, enemies, isBoss, bossKey, smoke: 0, smokeOps: [], pachinkoUsed: false, hammer: 0, fuigo: 0, fireMul: 1, fuses: [], uses: 0, orochiKills: 0, actionDealt: new Map(), killsThisAction: 0, makibishiUsed: false, stolen: {}, fx: { hits: {}, poison: {}, ev: {}, at: {}, bursts: {}, now: 0, kind: 'hit', startHp: {}, lines: [], shown: false, killed: {}, spawned: {}, revived: {}, smoke: false } };
  S.record.battles.push({ no, boss: isBoss, foes: foesLabel(isBoss, bossKey, enemies), startInv: totalInv(), used: 0, won: false });
  S.selected = null;
  S.inspect = null; hoverUid = null; dragUid = null;
  S.screen = 'battle';
  dexSee(enemies);
  log(`── 第${no}戦${isBoss ? '（強敵）' : ''} ──`, 'sep');
  log(isBoss ? `${BOSSES[bossKey].label || BOSSES[bossKey].name}が現れた！` : `${enemies.map(e => e.name).join('、')}が現れた`);
  // 看破の術：次の強敵戦で強敵の特性を無効化（1回）
  if (isBoss && has('kanpa') && !S.kanpaUsed) {
    S.kanpaUsed = true;
    for (const e of enemies) if (e.boss) sealTraits(e);
    log('看破の術：強敵の特性を見破った！', 'good');
  }
  // 刀は持ち越さず、毎戦の始めに使える本数ぶんそろう
  if (S.kt) S.inv.katana = S.kt.uses;
  if (has('hiroimono')) {
    for (const [k, n] of Object.entries(pick(CH().hiroimono))) {
      const got = addTool(k, n);
      log(got ? `拾い物：${TOOLS[k].name}を${got}つ拾った` : `拾い物：${TOOLS[k].name}は上限のため拾えなかった`, 'good');
    }
  }
  if (has('doton')) dotonStrike();
  checkEnd();
  render();
}

// しびれ薬：通常の敵の厄介な特性（赤の印）を、この戦闘中すべて止める
// こちらに得な特性（弱点・怒り）は残す。一心同体のHP共有は体のつくりなので残す
function paralyze(e) {
  Object.assign(e, { immune: [], reduce: 0, revive: false, shield: false, thief: false,
    harden: false, split: null, smokeImmune: false, learn: false, paralyzed: true });
}

function sealTraits(e) {
  Object.assign(e, { immune: [], weak: null, poisonImmune: false, halfPhys: false, cap: 0, threshold: 0, kyubi: false, summon: null, sealed: true });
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
// 鎖鎌の余りは、盾鬼を倒した余りでも他の敵に入る（盾はその時点の生死で判定）
function spillOver(amount) {
  const b = S.battle, snap = b.shieldSnap;
  b.shieldSnap = null;
  try { spillLoop(amount); } finally { b.shieldSnap = snap; }
}
function spillLoop(amount) {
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
// 直撃の間は、忍具を使った時点で生きていた盾鬼で判定する（shieldSnap）。
// その行動で盾鬼を倒しても、同じ全体攻撃は他の敵に入らない（並び順で結果が変わらないように）。鎖鎌の余りと毒は倒れた直後から入る
function isProtected(e) {
  const b = S.battle;
  if (b.shieldSnap) return !e.shield && b.shieldSnap.some(uid => uid !== e.uid);
  return !e.shield && b.enemies.some(x => x.shield && !x.dead && x !== e);
}

// 直撃ダメージの計算（毒・がしゃどくろの上限・硬化は含まない）
function calcHit(e, toolKey) {
  const t = TOOLS[toolKey];
  const notes = [];
  if (!t.dmg) return { dmg: 0, notes };
  if (isProtected(e)) return { dmg: 0, notes: ['盾に防がれた'], blocked: true };
  if (e.learn && e.learned.includes(toolKey)) return { dmg: 0, notes: ['学習済み'], blocked: true };
  let d = toolKey === 'katana' ? katanaPower() : t.dmg;
  const types = hitTypes(toolKey);
  const type = types[0];
  if (toolKey === 'shuriken' && has('toishi')) { d += 1; notes.push('研ぎ石+1'); }
  if (toolKey === 'pachinko' && has('gomu') && !S.battle.pachinkoUsed) { d += 2; notes.push('強弓ゴム1発目+2'); }
  if (toolKey === 'makibishi' && has('tetsuMakibishi') && !S.battle.makibishiUsed) { d *= 2; notes.push('鉄まきびし1発目×2'); }
  // 属性を2つ持つ攻撃（炉の刀）は、どちらか片方が効けば当たり、どちらかが弱点なら2倍
  const imm = currentImmune(e);
  if (types.every(ty => imm.includes(ty))) {
    if (toolKey === 'makibishi' && type === 'phys' && has('tetsuMakibishi')) notes.push('無効貫通');
    else return { dmg: 0, notes: [`${types.map(ty => DMG_TYPES[ty]).join('・')}無効`] };
  }
  if (e.weak && types.some(ty => e.weak.includes(ty))) { d *= 2; notes.push('弱点×2'); }
  if (types.includes('fire') && S.battle.fireMul > 1) { d *= S.battle.fireMul; notes.push(`うちわ×${S.battle.fireMul}`); }
  if (e.rage && e.rageStacks) { d += e.rageStacks; notes.push(`怒り+${e.rageStacks}`); }
  const sm = smokeMul(e);
  if (sm > 1) { d *= sm; notes.push(`煙×${sm}`); }
  if (e.reduce) { d = Math.max(0, d - e.reduce); notes.push(`軽減-${e.reduce}`); }
  if (e.halfPhys && types.every(ty => ty === 'phys')) { d = Math.floor(d / 2); notes.push('物理半減'); }
  if (e.threshold && d <= e.threshold) { d = 0; notes.push(`${e.threshold}以下無効`); }
  return { dmg: d, notes };
}

// 炸裂ダメージ：炸薬×2の物理。属性・軽減・物理半減・〇以下無効・怒りは受けるが、煙とうちわは乗らない
function calcBurst(e, n) {
  const notes = [];
  if (isProtected(e)) return { dmg: 0, notes: ['盾に防がれた'] };
  if (currentImmune(e).includes('phys')) return { dmg: 0, notes: ['物理無効'] };
  let d = n * 2;
  if (e.weak && e.weak.includes('phys')) { d *= 2; notes.push('弱点×2'); }
  if (e.rage && e.rageStacks) { d += e.rageStacks; notes.push(`怒り+${e.rageStacks}`); }
  if (e.reduce) { d = Math.max(0, d - e.reduce); notes.push(`軽減-${e.reduce}`); }
  if (e.halfPhys) { d = Math.floor(d / 2); notes.push('物理半減'); }
  if (e.threshold && d <= e.threshold) { d = 0; notes.push(`${e.threshold}以下無効`); }
  return { dmg: d, notes };
}

// 炸裂：炎の直撃（時刻 t0）のあと、炸裂の演出 → 炸薬ぶんのダメージ、の順に見せる
function burst(e, t0) {
  const b = S.battle, fx = b.fx;
  if (e.dead || !(e.charge > 0)) return;
  const n = e.charge;
  e.charge = 0;
  (fx.bursts[e.uid] = fx.bursts[e.uid] || []).push(t0 + BURST_FX);
  fx.now = t0 + BURST_DMG; fx.kind = 'burst';
  const r = calcBurst(e, n);
  const before = e.hp;
  const res = dealDamage(e, r.dmg, (d, capped) => {
    const notes = [`炸薬${n}`, ...r.notes, ...(capped ? ['上限'] : [])];
    return [`炸裂：${e.name}に${d}ダメージ（${notes.join('・')}）`, 'good'];
  });
  if (e.rage) e.rageStacks++;
  dexBurst(res.dealt);
  if (has('kusarigama') && res.killed && res.dealt > before) spillOver(res.dealt - before);
  fx.now = t0; fx.kind = 'hit';
}

// 忍具の属性。炉を持つ刀鍛冶の刀・突きは物理と炎の両方
function hitTypes(toolKey) {
  const t = TOOLS[toolKey];
  return t.katana && has('ro') ? ['phys', 'fire'] : [t.type];
}

// 刀の威力（鍛錬＋この戦闘の金槌）と、1回の使用で当たる回数（突きは威力の回数）
function katanaPower() {
  return S.kt ? S.kt.dmg + (S.battle ? S.battle.hammer : 0) : TOOLS.katana.dmg;
}
function hitsOf(key) {
  if (TOOLS[key].thrust) return katanaPower();
  return (TOOLS[key].hits || 1) + (key === 'nezumi' && has('hiuchi') ? 1 : 0); // 火打石：ねずみ花火+1回
}

// 煙の倍率。使った順に計算する：煙玉は×2、煙幕は+1（煙幕→煙玉で×4、煙玉→煙幕で×3）
// 不死者の復活・分裂で生まれた敵は、それまでの煙を受けない（smokeOffset 以降だけ数える）。鎌鼬は煙払い
// 剣豪は一度受けた煙玉・煙幕を学習し、2回目からのその煙は受けない（e.smokeSkip に飛ばす煙の番号）
function smokeFold(ops) {
  return ops.reduce((m, op) => (op === 'x2' ? m * 2 : m + 1), 1);
}
function smokeOpsOf(e, b = S.battle) {
  const skip = e.smokeSkip || [];
  return b.smokeOps.filter((_, i) => i >= (e.smokeOffset || 0) && !skip.includes(i));
}
function smokeMul(e) {
  if (e.smokeImmune || isProtected(e)) return 1;
  return smokeFold(smokeOpsOf(e));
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
  // 演出用に「いつ（秒）・いくら・残りHP・種類（hit/burst/poison）」を記録する
  const note = (x, d) => {
    if (!fx) return;
    const m = fx.kind === 'poison' ? fx.poison : fx.hits;
    m[x.uid] = (m[x.uid] || 0) + d;
    (fx.ev[x.uid] = fx.ev[x.uid] || []).push({ t: fx.now, d, hp: Math.max(0, x.hp), k: fx.kind });
  };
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
    if (b.fx && b.fx.revived) { b.fx.revived[e.uid] = true; b.fx.at[e.uid] = b.fx.now; (b.fx.ev[e.uid] = b.fx.ev[e.uid] || []).push({ t: b.fx.now, d: null, hp: e.hp, k: 'revive' }); }
    e.poison = 0; e.charge = 0; e.smokeOffset = b.smoke;
    log(`${e.name}がHP満タンで蘇った！（毒・炸薬・煙の効果が消えた）`, 'warn');
    return false;
  }
  e.dead = true;
  b.killsThisAction++;
  dexKill(e);
  if (b.fx && b.fx.killed) { b.fx.killed[e.uid] = true; b.fx.at[e.uid] = b.fx.now; }
  log(`${e.name}を倒した`, 'good');
  if (e.orochi && !e.sealed) {
    b.orochiKills++;
    if (b.orochiKills % CONFIG.orochiReviveEvery === 0) {
      const h = pick(b.enemies.filter(x => x.orochi && x.dead));
      h.dead = false; h.hp = h.maxHp; h.poison = 0; h.charge = 0;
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
      if (b.fx && b.fx.spawned) { b.fx.spawned[c.uid] = true; b.fx.at[c.uid] = b.fx.now; }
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
    SFX.play('steal', 380);
    log(`${e.name}に${TOOLS[k].name}を1つ奪われた！`, 'warn');
  }
}

// ---------- 行動 ----------
function useTool(key, targetUid) {
  const b = S.battle;
  const t = TOOLS[key];
  if (!stock(key)) return;
  // しびれ薬は強敵には使えない（忍具は減らさない）
  if (t.paralyze) {
    const e = b.enemies.find(x => x.uid === targetUid);
    if (!e || e.boss) { log('しびれ薬は強敵には効かない'); render(); return; }
  }
  b.fx = { hits: {}, poison: {}, ev: {}, at: {}, bursts: {}, now: 0, kind: 'hit', startHp: {}, lines: [], shown: false, killed: {}, spawned: {}, revived: {}, smoke: false };
  b.fx.startHp = Object.fromEntries(b.enemies.map(e => [e.uid, e.dead ? 0 : e.hp]));
  S.inv[t.shareWith || key]--;
  curRec().used++;
  b.actionDealt = new Map();
  b.killsThisAction = 0;
  log(`▶ ${t.name}を使った`, 'act');
  dexUse(key);
  SFX.play(key);

  if (t.smoke || t.smokeAdd) {
    b.smokeOps.push(t.smoke ? 'x2' : '+1');
    b.smoke = b.smokeOps.length;
    b.fx.smoke = true;
    log(`煙のなかで与ダメージ×${smokeFold(b.smokeOps)}`, 'good');
    for (const e of b.enemies) {
      if (e.dead || !e.learn) continue;
      if (e.learned.includes(key)) {
        (e.smokeSkip = e.smokeSkip || []).push(b.smokeOps.length - 1);
        log(`${e.name}は${t.name}を学習済み（この煙は効かない）`);
      } else if (!e.smokeImmune && !isProtected(e)) e.learned.push(key);
    }
  }
  if (t.hammer) { b.hammer += t.hammer; log(`刀の威力+${t.hammer}（この戦闘：威力${katanaPower()}）`, 'good'); }
  if (t.fuigo) { b.fuigo += 2; log(`次の刀${b.fuigo}本が全体攻撃になる`, 'good'); }
  if (t.fireMul) { b.fireMul *= t.fireMul; log(`うちわ：この戦闘の炎ダメージ×${b.fireMul}`, 'good'); }
  if (t.paralyze) {
    const e = b.enemies.find(x => x.uid === targetUid && !x.dead);
    if (e && isProtected(e)) log(`${e.name}へのしびれ薬は盾に防がれた`);
    else if (e && currentImmune(e).includes(t.type)) log(`${e.name}に雷は効かない（しびれ薬は効果なし）`);
    else if (e) { paralyze(e); log(`${e.name}は痺れて特性を失った！`, 'good'); }
  }

  const alive = b.enemies.filter(e => !e.dead);
  // ふいご：次の刀（突きも）は全体攻撃
  const wide = t.katana && b.fuigo;
  if (wide) { b.fuigo--; log('ふいごの風で、刀が敵全体を薙ぎ払う！', 'good'); }
  const targets = wide || t.target === 'all' ? alive
    : t.target === 'single' ? alive.filter(e => e.uid === targetUid) : [];

  // 学習：一度効いた忍具は、その忍具の毒も含めて以後効かない（すでに入っている毒は消えない）
  const learnNow = new Set();
  const knows = e => e.learn && e.learned.includes(key);

  // 毒針：含み針・千本針で当てた敵に毒1（何回当たっても使用1回につき1度）
  const pz = (t.poison || 0) + (t.hits && has('dokubari') ? 1 : 0);
  const applyPoison = () => {
    if (!pz) return;
    for (const e of targets) {
      if (e.dead) continue;
      if (isProtected(e)) { log(`${e.name}への毒は盾に防がれた`); continue; }
      if (e.poisonImmune) { log(`${e.name}に毒は効かない`); continue; }
      if (knows(e)) { log(`${e.name}は${t.name}を学習済み（毒0）`); continue; }
      e.poison += pz;
      if (e.learn) learnNow.add(e);
      log(`${e.name}に毒${pz}（計${e.poison}）`);
    }
  };

  // 炸薬を付ける（毒と同じく、盾に守られた敵・その忍具を学習した剣豪には付かない）
  const giveCharge = (e, n) => {
    if (e.dead) return;
    if (isProtected(e)) { log(`${e.name}への炸薬は盾に防がれた`); return; }
    if (knows(e)) { log(`${e.name}は${t.name}を学習済み（炸薬0）`); return; }
    e.charge = (e.charge || 0) + n;
    if (e.learn) learnNow.add(e);
    log(`${e.name}に炸薬${n}（計${e.charge}）`);
  };

  // 直撃：含み針・千本針などは1体に hits 回、ねずみ花火はランダムな敵に hits 回（1発ずつ時間をずらして見せる）
  // 炎の直撃が当たった敵に炸薬があれば、その直撃のあとに炸裂する（炎が効かない敵でも炸裂する）
  const fireHit = hitTypes(key).includes('fire');
  const gap = fireHit && b.enemies.some(e => !e.dead && e.charge > 0) ? BURST_STEP : HIT_STEP;
  const hitOnce = (e, h) => {
    b.fx.now = h * gap; b.fx.kind = 'hit';
    const r = calcHit(e, key);
    const before = e.hp;
    const res = dealDamage(e, r.dmg, (d, capped) => {
      const notes = [...r.notes, ...(capped ? ['上限'] : [])];
      return [`${e.name}に${d}ダメージ${notes.length ? `（${notes.join('・')}）` : ''}`];
    });
    if (e.rage) e.rageStacks++;
    if (e.learn && res.dealt > 0) learnNow.add(e);
    if (has('kusarigama') && res.killed && res.dealt > before) spillOver(res.dealt - before);
    if (fireHit && !r.blocked) burst(e, h * gap);
  };
  b.shieldSnap = b.enemies.filter(x => x.shield && !x.dead).map(x => x.uid);
  if (t.dmg && t.random) {
    for (let h = 0; h < hitsOf(key); h++) {
      const pool = b.enemies.filter(x => !x.dead);
      if (!pool.length) break;
      hitOnce(pick(pool), h);
    }
  } else if (t.dmg) {
    for (const e of targets) for (let h = 0; h < hitsOf(key); h++) { if (e.dead) break; hitOnce(e, h); }
  }
  b.shieldSnap = null;
  b.fx.now = 0; b.fx.kind = 'hit';
  if (key === 'makibishi') b.makibishiUsed = true;
  if (key === 'pachinko') b.pachinkoUsed = true;

  // 炸薬：仕込み玉（全体）・導火線（単体）、ドラゴンは直撃のあと全体に
  let newFuse = null;
  if (t.charge) {
    for (const e of targets) giveCharge(e, t.charge);
    if (key === 'shikomi' && has('kayakutsubo')) {
      const pool = b.enemies.filter(e => !e.dead && !isProtected(e) && !knows(e));
      if (pool.length) { const e = pick(pool); e.charge = (e.charge || 0) + 1; log(`火薬壺：${e.name}に炸薬1（計${e.charge}）`, 'good'); }
    }
  }
  if (t.chargeAll) for (const e of b.enemies) if (!e.dead) giveCharge(e, t.chargeAll);
  if (t.fuse && targets[0] && !targets[0].dead) newFuse = { uid: targets[0].uid, left: t.fuse };

  if (CONFIG.poisonTicksOnApply) applyPoison();
  // 毒：忍具を使うたびに毒の数だけ固定ダメージ（盾に守られている間は入らない）。直撃からワンテンポ遅れて見せる
  b.fx.now = fxMaxTime(b.fx) + POISON_GAP; b.fx.kind = 'poison';
  for (const e of b.enemies) {
    if (e.dead || e.poison <= 0) continue;
    dealDamage(e, e.poison, (d, capped) => [`毒：${e.name}に${d}ダメージ${capped ? '（上限）' : ''}`, 'poison']);
  }
  b.fx.kind = 'hit';
  if (!CONFIG.poisonTicksOnApply) applyPoison();
  for (const e of learnNow) if (!e.learned.includes(key)) e.learned.push(key);

  // 導火線：使ったあと忍具を2回使うと燃え尽き、その敵に炎1（炸薬があれば炸裂）。敵がもう倒れていれば不発
  for (const f of b.fuses) {
    if (--f.left > 0) continue;
    const e = b.enemies.find(x => x.uid === f.uid);
    if (!e || e.dead) { log('導火線は不発に終わった'); continue; }
    b.fx.now = fxMaxTime(b.fx) + FUSE_GAP; b.fx.kind = 'hit';
    log('導火線が燃え尽きた！', 'good');
    const r = calcHit(e, 'dokasenFire');
    const before = e.hp;
    const res = dealDamage(e, r.dmg, (d, capped) => [`導火線の火：${e.name}に${d}ダメージ${[...r.notes, ...(capped ? ['上限'] : [])].length ? `（${[...r.notes, ...(capped ? ['上限'] : [])].join('・')}）` : ''}`]);
    if (e.rage) e.rageStacks++;
    if (has('kusarigama') && res.killed && res.dealt > before) spillOver(res.dealt - before);
    if (!r.blocked) burst(e, b.fx.now);
  }
  b.fuses = b.fuses.filter(f => f.left > 0);
  if (newFuse) { b.fuses.push(newFuse); log('導火線に火がついた（忍具を2回使うと燃え尽きる）'); }

  for (const e of b.enemies) {
    if (e.kyubi && !e.dead) {
      e.phase ^= 1;
      log(`${e.name}の無効が「${KYUBI_PHASES[e.phase].map(x => DMG_TYPES[x]).join('・')}」に入れ替わった`, 'warn');
    }
  }
  // 土蜘蛛：忍具を every 回使うたびに子蜘蛛を1体呼ぶ（同時に max 体まで。倒れていれば呼ばない）
  b.uses++;
  for (const boss of b.enemies.filter(e => e.summon && !e.dead)) {
    const sm = boss.summon;
    if (b.uses % sm.every) continue;
    const kids = b.enemies.filter(e => e.summonedBy === boss.uid && !e.dead).length;
    if (kids >= sm.max) { log(`${boss.name}は子蜘蛛を呼ぼうとしたが、これ以上は増えない`); continue; }
    b.fx.now = fxMaxTime(b.fx) + SUMMON_GAP;
    const c = makeEnemy(sm.key, boss.summonHp);
    c.summonedBy = boss.uid; c.smokeOffset = b.smoke;
    b.enemies.push(c);
    b.fx.spawned[c.uid] = true; b.fx.at[c.uid] = b.fx.now;
    log(`${boss.name}が${c.name}を呼んだ！`, 'warn');
  }
  // クナイ：この行動中に敵を倒していれば（毒などによる撃破も含む）返ってくる
  if (t.returnOnKill && b.killsThisAction > 0) { addTool(key, 1); log(`${t.name}が手元に戻った`, 'good'); }

  dexAction(b);
  playResultSfx(b, t);
  if (!b.enemies.every(e => e.dead)) thiefSteal();

  if (S.selected && !stock(S.selected)) S.selected = null;
  // 多段の途中や毒で勝ったときは、HPが0になる演出まで見せてから報酬画面へ（その間は操作を受け付けない）
  const wait = b.enemies.every(e => e.dead) && !window.BOT_MODE ? fxEndTime(b.fx) : 0;
  if (wait > 0) {
    render();
    endWait = setTimeout(() => { endWait = null; checkEnd(); render(); }, Math.round(wait * 1000) + 700);
    return;
  }
  checkEnd();
  render();
}
let endWait = null; // 勝利の演出待ち

// この行動の演出が最後に起きる時刻（秒）
function fxEndTime(fx) {
  return fxMaxTime(fx);
}

// ---------- 演出のタイミング ----------
// 演出の時刻はすべて「行動してから何秒後か」で記録する（fx.now）。
// 多段の直撃は HIT_STEP 秒ずつ（炸裂が起きうる炎の攻撃は BURST_STEP 秒ずつ）ずらし、
// 炸裂は直撃の BURST_FX 秒後に演出・BURST_DMG 秒後にダメージ、毒は最後の演出から POISON_GAP 秒後
const HIT_STEP = 0.15, BURST_STEP = 0.5, BURST_FX = 0.15, BURST_DMG = 0.32, POISON_GAP = 0.45, FUSE_GAP = 0.45, SUMMON_GAP = 0.4;
function fxTime(fx, t) { return t; }
function fxMaxTime(fx) {
  let m = 0;
  for (const list of Object.values(fx.ev)) for (const v of list) m = Math.max(m, v.t);
  for (const t of Object.values(fx.at)) m = Math.max(m, t);
  for (const list of Object.values(fx.bursts)) for (const t of list) m = Math.max(m, t);
  return m;
}

// 行動の結果に合わせた効果音（多段攻撃は1発ごと、毒は遅れて）
function playResultSfx(b, t) {
  const fx = b.fx;
  if (!fx) return;
  const ms = x => Math.round(x * 1000);
  const killsAt = new Map(); // 時刻 → 強敵を含むか
  for (const e of b.enemies) if (fx.killed[e.uid]) { const x = fx.at[e.uid]; killsAt.set(x, killsAt.get(x) || !!e.boss); }
  const dmgAt = new Set(), poisonAt = new Set();
  let blockedOnly = false;
  for (const list of Object.values(fx.ev)) for (const v of list) {
    if (v.d === null) continue;
    if (v.k === 'poison') { if (v.d > 0) poisonAt.add(v.t); }
    else if (v.d > 0) dmgAt.add(v.t); else blockedOnly = true;
  }
  for (const [x, boss] of killsAt) SFX.play(boss ? 'bossKill' : 'kill', ms(x) + 110);
  for (const x of dmgAt) if (!killsAt.has(x)) SFX.play('hit', ms(x) + 90);
  if (!dmgAt.size && !killsAt.size && blockedOnly && t.dmg) SFX.play('block', 90);
  for (const x of poisonAt) if (!killsAt.has(x)) SFX.play('poisonTick', ms(x));
  const burstAt = new Set(Object.values(fx.bursts).flat());
  for (const x of burstAt) SFX.play('sakuretsu', ms(x));
  const once = (m, name) => { const at = new Set(Object.keys(m).map(uid => fx.at[uid])); for (const x of at) SFX.play(name, ms(x) + 300); };
  once(fx.spawned, 'spawn');
  once(fx.revived, 'revive');
}

// 使える忍具が残っているか（しびれ薬は強敵には使えないので、強敵しか残っていなければ数えない）
function canAct() {
  const onlyBoss = S.battle.enemies.filter(e => !e.dead).every(e => e.boss);
  return TOOL_ORDER.some(k => S.inv[k] > 0 && !(TOOLS[k].paralyze && onlyBoss));
}

function checkEnd() {
  const b = S.battle;
  if (b.enemies.every(e => e.dead)) return winBattle();
  if (totalInv() === 0) return gameOver('忍具が尽きた……');
  if (!canAct()) return gameOver('使える忍具が尽きた……');
}

function winBattle() {
  const b = S.battle;
  S.wins++;
  curRec().won = true;
  updateBest();
  dexWin(b);
  log(`勝利！（${S.wins}勝）`, 'good');
  // 泥棒に奪われた忍具を取り返す（上限を超えた分は捨てる）
  const stolen = Object.entries(b.stolen || {}).filter(([, n]) => n > 0);
  if (stolen.length) {
    log(`奪われた忍具を取り返した：${itemsLabel(Object.fromEntries(stolen))}`, 'good');
    for (const [k, n] of stolen) {
      const got = addTool(k, n);
      if (got < n) log(`${TOOLS[k].name}は上限${toolMax(k)}個のため${n - got}個あふれた`, 'warn');
    }
    b.stolen = {};
  }
  if (b.isBoss) {
    S.bossesFought++;
    S.nextBoss = rollBoss(b.bossKey);
  }
  S.selected = null;
  if (S.wins >= CONFIG.finalAt) {
    SFX.play('complete', 400);
    S.newRecord = true;
    S.screen = 'complete';
    saveRun('完全制覇');
    return;
  }
  S.rewardOptions = rollRewards(3 + (has('senrihin') ? 1 : 0));
  S.afterReward = b.isBoss ? 'treasure' : null;
  // クリア（10戦目）：先にクリア画面。完全制覇に挑むときだけ報酬・宝具へ進む
  if (S.wins === CONFIG.clearAt) {
    S.cleared = true;
    S.screen = 'clear';
    SFX.play('clear', 400);
    return;
  }
  SFX.play('win', 400);
  S.screen = 'reward';
}

// 報酬・宝具を選び終えたら次へ（クリア直後はクリア画面を挟む）
function proceed() {
  if (S.pendingClear) {
    S.pendingClear = false;
    S.cleared = true;
    S.screen = 'clear';
    SFX.play('clear');
    return render();
  }
  startBattle();
}

function gameOver(reason) {
  SFX.play('lose', reason === '降参した' ? 0 : 300);
  S.newRecord = S.wins > 0 && S.wins >= best();
  updateBest();
  S.reason = reason;
  S.screen = 'gameover';
  saveRun(reason === '降参した' ? '降参' : S.cleared ? 'クリア後に敗北' : '敗北');
}

// ---------- 報酬 ----------
function rollRewards(n) {
  const pool = CH().rewardPool;
  const rates = tierFor(CH().rewardRates, S.wins).rates;
  const used = new Set();
  const out = [];
  let guard = 0;
  while (out.length < n && guard++ < 500) {
    const g = weightedPick(rates);
    const avail = pool[g].map((_, i) => `${g}:${i}`).filter(id => !used.has(id));
    if (!avail.length) continue;
    const id = pick(avail);
    used.add(id);
    out.push({ group: g, items: pool[g][Number(id.split(':')[1])] });
  }
  return out;
}

// 所持上限を考慮して忍具を加える。実際に増えた数を返す
function addTool(k, n) {
  const before = S.inv[k];
  S.inv[k] = Math.min(toolMax(k), before + n);
  return S.inv[k] - before;
}

function gainItems(items) {
  log(`${itemsLabel(items)}を獲得`, 'good');
  for (const [k, n] of Object.entries(items)) {
    dexTool(k, n);
    // 鍛錬：刀が育つ（所持品にはならない）
    if (TOOLS[k].upgrade) {
      S.kt[TOOLS[k].upgrade] += n;
      log(`刀を鍛えた：威力${S.kt.dmg}・毎戦${S.kt.uses}本`, 'good');
      continue;
    }
    const got = addTool(k, n);
    if (got < n) log(`${TOOLS[k].name}は上限${toolMax(k)}個のため${n - got}個あふれた`, 'warn');
  }
}
const itemsLabel = items => Object.entries(items).map(([k, n]) => `${TOOLS[k].name}×${n}`).join('＋');

function chooseReward(i) {
  SFX.play('pick');
  S.record.rewards.push({ after: S.wins, pick: itemsLabel(S.rewardOptions[i].items), offered: S.rewardOptions.map(o => itemsLabel(o.items)) });
  gainItems(S.rewardOptions[i].items);
  S.rewardOptions = null;
  if (S.afterReward === 'treasure') {
    S.afterReward = null;
    const pool = CH().treasures.filter(k => !S.treasures.includes(k));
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
  SFX.play('treasure');
  S.treasures.push(key);
  dexTreasure(key);
  S.treasureOptions = null;
  log(`宝具「${TREASURES[key].name}」を獲得`, 'good');
  if (key === 'hiden') {
    S.rewardOptions = CH().rewardPool.R.map(items => ({ group: 'R', items }));
    S.screen = 'hiden';
    return render();
  }
  proceed();
}

function chooseHiden(i) {
  SFX.play('pick');
  S.record.rewards.push({ after: S.wins, pick: '秘伝：' + itemsLabel(S.rewardOptions[i].items), offered: [] });
  gainItems(S.rewardOptions[i].items);
  S.rewardOptions = null;
  proceed();
}

// ---------- ランの記録 ----------
const RUNS_KEY = 'shinobi-rensen-runs';
const RUNS_MAX = 300;
let openRun = null;
let histChar = 'ninja'; // 記録画面で見ているキャラ
// 記録画面に並べるキャラ（遊べるキャラと、記録があるキャラ）
const histChars = runs => CHAR_ORDER.filter(id => playable(id) || runs.some(r => r.char === id));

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
  // 保存データは書き換えられる可能性があるので、形を確かめてから使う（数値は数値に、壊れた記録は捨てる）
  let raw;
  try { raw = JSON.parse(localStorage.getItem(RUNS_KEY)); } catch { return []; }
  if (!Array.isArray(raw)) return [];
  const str = v => (typeof v === 'string' ? v : '');
  const num = v => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : 0);
  return raw.filter(r => r && typeof r === 'object').map(r => ({
    char: CHARS[r.char] ? r.char : 'ninja', // キャラ追加前の記録は忍者
    date: str(r.date), outcome: str(r.outcome), wins: num(r.wins), endAt: str(r.endAt),
    treasures: Array.isArray(r.treasures) ? r.treasures.map(str) : [], endInv: str(r.endInv),
    battles: Array.isArray(r.battles) ? r.battles.filter(b => b && typeof b === 'object')
      .map(b => ({ no: num(b.no), boss: !!b.boss, foes: str(b.foes), startInv: num(b.startInv), used: num(b.used), won: !!b.won })) : [],
    rewards: Array.isArray(r.rewards) ? r.rewards.filter(x => x && typeof x === 'object')
      .map(x => ({ after: num(x.after), pick: str(x.pick), offered: Array.isArray(x.offered) ? x.offered.map(str) : [] })) : []
  }));
}

function saveRun(outcome) {
  if (S.saved) return;
  S.saved = true;
  dexRunEnd();
  const last = curRec();
  const run = {
    char: S.char, date: new Date().toISOString(), outcome, wins: S.wins,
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
  const lines = [`■ ${fmtDate(r.date)}  ${CHARS[r.char].name}  ${r.outcome}  ${r.wins}勝${r.endAt ? '  終了：' + r.endAt : ''}`,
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
  const all = loadRuns();
  const tabs = histChars(all);
  if (!tabs.includes(histChar)) histChar = tabs[0] || 'ninja';
  const runs = all.filter(r => r.char === histChar);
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
    ${tabs.length > 1 ? `<div class="char-tabs">${tabs.map(id => `<button class="btn small ${id === histChar ? 'on' : ''}" data-act="histChar" data-id="${id}">${esc(CHARS[id].name)}</button>`).join('')}</div>` : ''}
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
      <button class="btn primary" data-act="closeHistory">戻る</button>
      ${all.length ? '<button class="btn" data-act="copyRuns">テキストでコピー</button><button class="btn danger" data-act="clearRuns">記録を消去</button>' : ''}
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
  if (e.paralyzed) tags.push(['weak', '痺れ：特性無効']);
  if (e.kyubi) tags.push(['mute', '忍具を使うたび無効が入れ替わる']);
  if (e.shield) tags.push(['bad', '盾：仲間を守る']);
  if (!e.dead && isProtected(e)) tags.push(['mute', '盾に守られている']);
  if (e.thief) tags.push(['bad', '泥棒：使うたび忍具を奪う']);
  if (e.harden) tags.push(e.cracked ? ['mute', '殻割れ'] : ['bad', '硬化：最初のダメージ無効']);
  if (e.split) tags.push(['bad', `分裂：倒すと${ENEMIES[e.split.key].name}×${e.split.count}`]);
  if (e.linkId) tags.push(['bad', '一心同体：HP共有']);
  if (e.smokeImmune) tags.push(['bad', '煙払い：煙の効果無効']);
  if (e.learn) {
    const names = e.learned.map(k => k === 'poison' ? '毒' : TOOLS[k].name);
    tags.push(['bad', names.length ? `学習済み：${names.join('・')}` : '学習：同じ忍具は1度しか効かない']);
  }
  return tags.map(([c, t]) => `<span class="tag ${c}">${esc(t)}</span>`).join('');
}

// 忍具 key をこの敵に使ったときの直撃ダメージ（毒は含まない）
function previewDmg(e, key) {
  const r = calcHit(e, key);
  const hits = hitsOf(key);
  let d = r.dmg * hits - (e.harden && !e.cracked ? r.dmg : 0); // 硬化は最初の1回だけ無効
  return Math.min(d, e.cap || Infinity);
}

function previewFor(e) {
  const key = S.selected;
  if (!key || e.dead) return '';
  const t = TOOLS[key];
  if (!t.dmg || t.target === 'none') return '';
  const d = previewDmg(e, key);
  return `<div class="preview ${d === 0 ? 'zero' : ''}">直撃 ${d}</div>`;
}

// 直前の行動で受けたダメージを敵カードの上に浮かべる（描画1回だけ）
function damagePop(e) {
  const fx = S.battle.fx;
  if (!fx || fx.shown) return '';
  let n = 0;
  const bursts = (fx.bursts[e.uid] || []).map(x => `<span class="fburst" style="animation-delay:${x}s"></span>`).join('');
  return bursts + (fx.ev[e.uid] || []).filter(v => v.d !== null).map(v => {
    const cls = v.k === 'poison' ? 'psn' : v.k === 'burst' ? 'brst' : '';
    const shift = v.k === 'poison' || n++ === 0 ? 0 : (n % 2 ? -1 : 1) * 12; // 多段の数字は左右に少しずらす
    return `<span class="dmgpop ${cls} ${v.d ? '' : 'zero'}" style="animation-delay:${v.t}s;margin-left:${shift}px">${v.d ? '-' + v.d : '0'}</span>`;
  }).join('');
}

// ---------- フィールド：敵の立ち絵 ----------
// 特性の短いチップ（詳しい説明は敵をタップ）
function foeChips(e) {
  const c = [];
  const imm = currentImmune(e);
  if (imm.length) c.push(['bad', ELEMENTS.every(x => imm.includes(x)) && imm.length === 3 ? '属性無効' : `${imm.map(x => DMG_TYPES[x]).join('・')}無効`]);
  if (e.weak) c.push(['weak', `${e.weak.map(x => DMG_TYPES[x]).join('・')}2倍`]);
  if (e.reduce) c.push(['bad', `被ダメ-${e.reduce}`]);
  if (e.rage) c.push(['weak', `怒り+${e.rageStacks}`]);
  if (e.revive) c.push(e.revived ? ['mute', '復活済'] : ['bad', '復活']);
  if (e.poisonImmune) c.push(['bad', '毒無効']);
  if (e.halfPhys) c.push(['bad', '物理半減']);
  if (e.cap) c.push(['bad', `上限${e.cap}`]);
  if (e.threshold) c.push(['bad', `${e.threshold}以下無効`]);
  if (e.orochi && !e.sealed) c.push(['bad', '再生']);
  if (e.sealed) c.push(['weak', '看破']);
  if (e.paralyzed) c.push(['weak', '痺れ']);
  if (e.shield) c.push(['bad', '盾']);
  if (e.thief) c.push(['bad', '泥棒']);
  if (e.harden) c.push(e.cracked ? ['mute', '殻割れ'] : ['bad', '硬化']);
  if (e.split) c.push(['bad', '分裂']);
  if (e.linkId) c.push(['bad', 'HP共有']);
  if (e.smokeImmune) c.push(['bad', '煙無効']);
  if (e.summon) c.push(['bad', '子蜘蛛召喚']);
  let html = c.map(([k, t]) => `<span class="fchip ${k}">${esc(t)}</span>`).join('');
  if (e.learn) html += `<span class="fchip bad">学習${e.learned.map(k => TOOLS[k] ? iconImg(k, 'fchip-icon') : '').join('')}</span>`;
  if (e.poison && !e.dead) html += `<span class="fchip poison">毒${e.poison}</span>`;
  if (e.charge && !e.dead) html += `<span class="fchip charge">炸${e.charge}</span>`;
  const sm = e.dead ? 1 : smokeMul(e);
  if (sm > 1) html += `<span class="fchip smoke">煙×${sm}</span>`;
  return html;
}

// 敵をタップしたときの説明
function foeInfo(uid) {
  const e = S.battle.enemies.find(x => x.uid === uid);
  if (!e) return null;
  const L = [];
  if (e.boss) L.push(BOSSES[e.key].desc);
  const imm = currentImmune(e);
  if (imm.length) L.push(`${imm.map(x => DMG_TYPES[x]).join('・')}のダメージが効かない。`);
  if (e.weak) L.push(`${e.weak.map(x => DMG_TYPES[x]).join('・')}のダメージが2倍。`);
  if (e.reduce) L.push(`受けるダメージを${e.reduce}減らす（毒は除く）。`);
  if (e.rage) L.push(`攻撃を受けるたびに怒り、受けるダメージが1ずつ増える（今は+${e.rageStacks}）。`);
  if (e.revive) L.push(e.revived ? '一度復活済み。次に倒せばそのまま倒れる。' : '倒すと一度だけHP満タンで復活する（毒・炸薬・煙玉の効果は消える）。');
  if (e.summonedBy) L.push('土蜘蛛に呼ばれた子蜘蛛。');
  if (e.shield) L.push('盾：生きている間、ほかの敵への攻撃・毒・煙玉・宝具の効果をすべて防ぐ。');
  if (!e.dead && isProtected(e)) L.push('今は盾鬼に守られている。');
  if (e.thief) L.push('泥棒：忍具を使うたび、ランダムな忍具を1つ奪う（勝てば取り返せる）。');
  if (e.harden) L.push(e.cracked ? '殻はもう割れている。' : '硬化：最初に受けるダメージを無効にする。');
  if (e.split) L.push(`分裂：倒すと${ENEMIES[e.split.key].name}が${e.split.count}体生まれる。`);
  if (e.linkId) L.push('一心同体：2体でHPを共有する。全体攻撃と毒は1体ずつ入る。');
  if (e.smokeImmune) L.push('煙払い：煙玉・煙幕の効果を受けない。');
  if (e.learn) L.push(`学習：一度ダメージを受けた忍具（その忍具の毒も）と、一度受けた煙玉・煙幕は以後効かない。${e.learned.length ? `学習済み：${e.learned.map(k => TOOLS[k] ? TOOLS[k].name : k).join('・')}` : ''}`);
  if (e.poison && !e.dead) L.push(`毒${e.poison}：忍具を使うたびに${e.poison}ダメージ。`);
  if (e.charge && !e.dead) L.push(`炸薬${e.charge}：炎が当たると炸裂し、${e.charge * 2}の物理ダメージ。`);
  if (!e.dead && smokeMul(e) > 1) L.push(`煙：この敵への与ダメージ×${smokeMul(e)}。`);
  if (e.sealed) L.push('看破の術により、特性は無効になっている。');
  if (e.paralyzed) L.push('しびれ薬で痺れ、この戦闘中は特性が無効になっている。');
  L.push(e.dead ? '撃破済み。' : `HP ${e.hp} / ${e.maxHp}`);
  if (L.length === 1) L.unshift('特性なし。');
  return { kind: 'info', title: e.name, lines: L };
}

// HPバー：行動の直後は行動前のHPで描き、animateHp() が1発ごと・毒の順に減らしていく
function hpHtml(e, fresh) {
  const fx = S.battle.fx;
  const anim = fresh && fx.ev[e.uid];
  const hp = anim ? (e.uid in fx.startHp ? fx.startHp[e.uid] : e.maxHp) : (e.dead ? 0 : e.hp);
  const pct = Math.max(0, hp / e.maxHp * 100);
  const text = anim ? (hp > 0 ? `${hp}/${e.maxHp}` : '撃破') : (e.dead ? '撃破' : `${e.hp}/${e.maxHp}`);
  return `<div class="fhp"><div class="hpbar"><div class="hpfill" style="width:${pct}%"></div></div><span class="fhpt">${text}</span></div>`;
}
function animateHp() {
  const fx = S && S.battle && S.battle.fx;
  if (!fx || fx.shown) return;
  for (const e of S.battle.enemies) {
    const list = fx.ev[e.uid];
    const el = list && $app.querySelector(`.foe[data-uid="${e.uid}"]`);
    if (!el) continue;
    for (const v of list) {
      setTimeout(() => {
        if (!el.isConnected) return;
        el.querySelector('.hpfill').style.width = `${Math.max(0, v.hp / e.maxHp * 100)}%`;
        el.querySelector('.fhpt').textContent = v.hp > 0 ? `${v.hp}/${e.maxHp}` : '撃破';
      }, v.t * 1000);
    }
  }
}

// 立ち絵の演出（被弾・毒・撃破・出現・復活）を、起きた順の時刻で並べる
function spriteAnim(e, fx) {
  const list = fx.ev[e.uid] || [];
  const anims = [];
  const killT = fx.killed[e.uid] ? fx.at[e.uid] : null;
  const shakes = [...new Set(list.filter(v => v.k !== 'poison' && v.k !== 'revive' && v.d > 0).map(v => v.t))].sort((a, b) => a - b);
  const close = shakes.some((x, i) => i && x - shakes[i - 1] < 0.4);
  const dur = close ? 0.14 : 0.4;
  for (const x of shakes) if (killT === null || x < killT) anims.push(`foe-hit ${dur}s linear ${x}s`);
  const pz = list.find(v => v.k === 'poison' && v.d > 0);
  if (pz && (killT === null || killT > pz.t)) anims.push(`foe-phit .45s linear ${pz.t}s`);
  if (fx.revived[e.uid]) anims.push(`foe-revive .8s ease-out ${fx.at[e.uid]}s both`);
  if (killT !== null) anims.push(`foe-die .7s steps(1, end) ${killT}s forwards`);
  if (fx.spawned[e.uid]) anims.push(`foe-spawn .35s ease-out ${fx.at[e.uid]}s both`);
  return { anims, killT };
}

function foeHtml(e) {
  const fx = S.battle.fx;
  const fresh = fx && !fx.shown;
  const variant = e.key === 'komainu' ? (e.name.includes('吽') ? 'un' : 'a') : e.key === 'kyubi' ? e.phase : undefined;
  const a = enemyArtUrl(e.key, variant);
  const cls = ['foe'];
  if (e.dead) cls.push('dead');
  if (e.boss) cls.push('boss');
  if (!e.dead && isProtected(e)) cls.push('protected');
  if (!e.dead && e.poison > 0) cls.push('poisoned');
  // 煙：その敵にかかっている倍率ぶんだけ、敵ごとに網掛け（重ねるほど濃く）
  const smokeOn = e.dead ? 0 : smokeOpsOf(e).length && smokeMul(e) > 1 ? smokeOpsOf(e).length : 0;
  if (smokeOn) cls.push('smoky');
  if (smokeOn && fresh && fx.smoke) cls.push('smoke-new');
  if (S.inspect === e.uid) cls.push('inspected');
  let anim = '', style = smokeOn ? `--smoke:${Math.min(1, 0.35 + smokeOn * 0.2)};` : '';
  if (fresh) {
    const { anims, killT } = spriteAnim(e, fx);
    if (anims.length) anim = `animation:${anims.join(', ')};`;
    if (killT !== null) cls.push('dying');
    if (killT > 0) { cls.push('die-later'); style += `--dd:${killT}s;`; } // 倒れるまでは生きている見た目のまま
  }
  const img = a ? `<img class="fsprite" src="${a.url}" style="width:calc(${a.w}px * var(--px));height:calc(${a.h}px * var(--px));${anim}" alt="" draggable="false">` : '';
  const bubbles = !e.dead && e.poison > 0 ? '<span class="bub b1"></span><span class="bub b2"></span><span class="bub b3"></span>' : '';
  return `
  <div class="${cls.join(' ')}" data-uid="${e.uid}" data-act="foe"${style ? ` style="${style}"` : ''}>
    <div class="fname">${esc(e.name)}</div>
    <div class="fbody">${previewFor(e)}${damagePop(e)}${img}${bubbles}${smokeOn ? '<span class="fsmoke"></span>' : ''}</div>
    ${hpHtml(e, fresh)}
    <div class="fchips">${foeChips(e)}</div>
  </div>`;
}

// ---------- ログ欄：直近のログ、または敵の特性説明 ----------
let hoverUid = null; // PC：マウスを乗せている敵
let dragUid = null;  // ドラッグ中に狙っている敵
function inspectedFoe() {
  if (!S || !S.battle) return null;
  for (const uid of [dragUid, hoverUid, S.inspect]) {
    if (uid == null) continue;
    const e = S.battle.enemies.find(x => x.uid === uid);
    if (e) return e;
  }
  return null;
}

function logBoxHtml() {
  const e = inspectedFoe();
  if (e) {
    const info = foeInfo(e.uid);
    const key = drag && drag.active ? drag.key : null;
    const hit = key && !e.dead && TOOLS[key].dmg
      ? `<div class="insp-hit">${iconImg(key, 'chip-icon')}${esc(TOOLS[key].name)} → 直撃 ${previewDmg(e, key)}${TOOLS[key].poison ? `＋毒${TOOLS[key].poison}` : ''}</div>` : '';
    return `<div class="insp-title">${esc(info.title)}</div>${hit}${info.lines.map(l => `<div>${esc(l)}</div>`).join('')}`;
  }
  const b = S.battle;
  const lines = b.fx ? b.fx.lines.filter(l => l.cls !== 'sep') : [];
  return lines.length ? lines.map(l => `<div class="${l.cls}">${esc(l.text)}</div>`).join('')
    : '<span class="mute">忍具・敵をタップで説明、忍具を敵へドラッグして使う</span>';
}

// 描き直さずにログ欄だけ更新する（マウスを乗せたとき・ドラッグ中）
function refreshLogBox() {
  const box = document.querySelector('.recent-log');
  if (!box || !S || S.screen !== 'battle') return;
  box.innerHTML = logBoxHtml();
  box.classList.toggle('inspect', !!inspectedFoe());
  box.scrollTop = 0;
}

function fieldHtml() {
  const b = S.battle;
  const n = b.enemies.length;
  const cls = ['field'];
  if (n >= 3) cls.push('many'); // スマホでは3体以上で2倍に縮める
  if (n >= 5) cls.push('crowd');
  return `<div class="${cls.join(' ')}">${b.enemies.map(foeHtml).join('')}</div>`;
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
      <button class="btn small" data-act="sound">SE ${SFX.isOn() ? 'ON' : 'OFF'}</button>
      <button class="btn small" data-act="bgm">BGM ${BGM.isOn() ? 'ON' : 'OFF'}</button>
      <button class="btn small" data-act="rules">遊び方</button>
    </div>
    <div class="stat grow"><span class="label">宝具</span><span class="val small">${
      S.treasures.length ? S.treasures.map(k => `<button class="chip ${k === 'kanpa' && S.kanpaUsed ? 'used' : ''}" data-act="info" data-kind="treasure" data-key="${k}">${iconImg(k, 'chip-icon')}${esc(TREASURES[k].name)}</button>`).join('') : '<span class="mute">なし</span>'
    }</span></div>
  </header>`;
}

// 宝具の説明（拾い物など、キャラによって中身が変わるものはキャラ側の説明を使う）
const treasureDesc = k => (S && CH().treasureDesc && CH().treasureDesc[k]) || TREASURES[k].desc;

// ---------- 忍具の説明（宝具で変わった数値を反映する） ----------
// 研ぎ石などで基本ダメージが上がった忍具は、説明の数値も上げて表示する
function toolDmg(k) {
  const t = TOOLS[k];
  return (t.dmg || 0) + (k === 'shuriken' && has('toishi') ? 1 : 0);
}
function toolShort(k) {
  const t = TOOLS[k];
  const el = t.katana && has('ro') ? '物理・炎' : '物理';
  if (k === 'katana') return `${S.battle && S.battle.fuigo ? '全体' : '単体'}${katanaPower()}（${el}）`;
  if (k === 'tsuki') return `${S.battle && S.battle.fuigo ? '全体' : '単体'}1×${katanaPower()}（${el}）`;
  let s = t.short;
  if (t.dmg && toolDmg(k) !== t.dmg) s = s.replace(String(t.dmg), String(toolDmg(k)));
  if (k === 'makibishi' && has('tetsuMakibishi')) s += ' 貫通';
  if (k === 'pachinko' && has('gomu')) s += ' 初回3';
  if (k === 'nezumi') s = s.replace(/×\d+/, `×${hitsOf(k)}`);
  if (t.fireMul && S.battle && S.battle.fireMul > 1) s += `（今×${S.battle.fireMul}）`;
  return s;
}
function toolDesc(k) {
  const t = TOOLS[k];
  if (k === 'uchinaoshi' && S.kt) return `${t.desc}。今の威力 ${S.kt.dmg}→${S.kt.dmg + 1}`;
  if (k === 'togi' && S.kt) return `${t.desc}。今の本数 ${S.kt.uses}→${S.kt.uses + 1}`;
  let s = t.desc;
  if (t.dmg && toolDmg(k) !== t.dmg) s = s.replace(`${t.dmg}ダメージ`, `${toolDmg(k)}ダメージ`);
  return s;
}

// 忍具スロット：キャラの toolRows の並び（1行目 専用＋コモン2種、2行目 アンコモン3種、3行目 レア3種）。0個は空スロット
function inventoryHtml(active) {
  return `<div class="inventory">${CH().toolRows.flat().map(k => {
    // 刀鍛冶：刀の今の強さの表示と、炉の印
    if (k === 'katanaStat') return `<div class="tool kt-stat"><span class="kt-l">刀</span><span>威力<b>${katanaPower()}</b>${S.screen === 'battle' && S.battle.hammer ? `<small>（金槌+${S.battle.hammer}）</small>` : ''}</span><span>毎戦<b>${S.kt.uses}</b>本</span></div>`;
    if (k === 'roMark') return has('ro') ? `<div class="tool kt-ro">${iconImg('ro', 'ticon')}<span class="tname">炉</span><small>物理・炎</small></div>` : '<div class="tool empty"></div>';
    if (k === 'tsuki' && !has('tsukiKata')) return '<div class="tool empty"></div>';
    const n = stock(k);
    if (!n) return '<div class="tool empty"></div>';
    const t = TOOLS[k];
    const cls = k === CH().special || t.shareWith === CH().special ? 'r-SP' : `r-${t.rarity}`;
    const sel = active && S.selected === k;
    return `<div class="tool ${cls} ${active ? 'drag' : ''} ${sel ? 'selected' : ''}" ${active ? `data-tool="${k}"` : ''}>
      ${sel ? `<span class="tshort">${esc(toolShort(k))}</span>` : `${iconImg(k, 'ticon')}<span class="tname">${esc(t.name)}</span>`}<span class="tcount ${n >= toolMax(k) ? 'max' : ''}">×${n}<small class="tmax">/${toolMax(k)}</small></span>
    </div>`;
  }).join('')}</div>`;
}

function renderBattle() {
  const b = S.battle;
  const stolen = Object.entries(b.stolen || {}).filter(([, n]) => n > 0);
  return `${headerHtml()}
  <main class="battle ${b.no > CONFIG.clearAt ? 'extra' : ''}">
    <div class="battle-info">
      <span class="char-label">${esc(CH().name)}</span>
      <span>${b.no > CONFIG.clearAt ? `<b class="extra-label">EXTRA</b> 第${b.no}戦` : `第${b.no}戦`}${b.isBoss ? ' <b class="bosslabel">強敵戦</b>' : ''}</span>
      <span class="mute">残り忍具 ${totalInv()}</span>
      ${b.fireMul > 1 ? `<span class="firemul">炎×${b.fireMul}</span>` : ''}${b.fuses && b.fuses.length ? `<span class="fuse">導火線 あと${Math.min(...b.fuses.map(f => f.left))}回</span>` : ''}
      ${stolen.length ? `<span class="stolen">奪われた忍具：${esc(itemsLabel(Object.fromEntries(stolen)))}（勝てば戻る）</span>` : ''}
    </div>
    ${fieldHtml()}
    <div class="recent-log ${inspectedFoe() ? 'inspect' : ''}">${logBoxHtml()}</div>
    ${inventoryHtml(true)}
    <div class="inv-foot"><button class="tool surrender" data-act="surrender">降参</button></div>
  </main>`;
}

function rewardCards(act) {
  return `<div class="choices">${S.rewardOptions.map((o, i) => `
    <button class="choice g-${o.group}" data-act="${act}" data-i="${i}">
      <span class="grp">${{ C: 'コモン', UC: 'アンコモン', R: 'レア' }[o.group]}</span>
      ${Object.entries(o.items).map(([k, n]) => {
        const over = TOOLS[k].upgrade ? 0 : S.inv[k] + n - toolMax(k);
        return `<span class="item">${iconImg(k, 'item-icon')}<span class="itxt"><b>${esc(TOOLS[k].name)}</b> ×${n}${over > 0 ? `<em class="over">上限で${Math.min(over, n)}個あふれる</em>` : ''}<small>${esc(toolDesc(k))}</small></span></span>`;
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
        <span class="item">${iconImg(k, 'item-icon')}<span class="itxt"><b>${esc(TREASURES[k].name)}</b><small>${esc(treasureDesc(k))}</small></span></span>
      </button>`).join('')}</div>
    <h3>現在の所持忍具</h3>${inventoryHtml(false)}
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
    <div class="row"><button class="btn primary" data-act="again">もう一度</button><button class="btn" data-act="title">タイトルへ</button></div>
  </main>`;
}

function renderComplete() {
  return `
  <main class="center">
    <h1>完全制覇！</h1>
    <p class="big">${S.wins} 勝</p>
    <p class="record">全${CONFIG.finalAt}戦を勝ち抜いた！</p>
    <div class="row"><button class="btn primary" data-act="again">もう一度</button><button class="btn" data-act="title">タイトルへ</button></div>
  </main>`;
}

function renderTitle() {
  const b = bestAll();
  const badge = b >= CONFIG.finalAt ? '（完全制覇）' : b >= CONFIG.clearAt ? '（クリア）' : '';
  return `
  <main class="center title">
    <h1>忍び連戦</h1>
    <p>忍具はすべて使い切り。切らさずに${CONFIG.clearAt}戦を勝ち抜け。</p>
    <p>あなたの最高記録：${b} 勝${badge}</p>
    <div class="row"><button class="btn primary" data-act="start">出陣</button><button class="btn" data-act="rules">遊び方</button><button class="btn" data-act="collection">コレクション</button><button class="btn" data-act="sound">SE ${SFX.isOn() ? 'ON' : 'OFF'}</button><button class="btn" data-act="bgm">BGM ${BGM.isOn() ? 'ON' : 'OFF'}</button></div>
    <p class="credit">音楽：<a href="https://maou.audio/" target="_blank" rel="noopener">魔王魂</a></p>
  </main>`;
}

// キャラ選択
function renderSelect() {
  const cards = CHAR_ORDER.map(id => {
    const c = CHARS[id];
    const b = bestOf(id);
    const badge = b >= CONFIG.finalAt ? '完全制覇' : b >= CONFIG.clearAt ? 'クリア' : '';
    if (!c.ready) return `
      <div class="choice char-card locked">
        <span class="grp">準備中</span>
        <span class="char-name">${esc(c.name)}</span>
        <small class="mute">${esc(c.desc)}</small>
      </div>`;
    if (!Owned.has(id)) return `
      <div class="choice char-card locked">
        <span class="grp">購入が必要</span>
        <span class="char-name">${esc(c.name)}</span>
        <small class="mute">${esc(c.desc)}</small>
      </div>`;
    return `
      <button class="choice char-card" data-act="pickChar" data-id="${id}">
        <span class="grp">${badge ? `<b class="record">${badge}</b>` : '&nbsp;'}</span>
        <span class="char-name">${c.icon ? iconImg(c.icon, 'item-icon') : ''}${esc(c.name)}</span>
        <small class="mute">${esc(c.desc)}</small>
        <span class="char-best">最高記録 ${b} 勝</span>
      </button>`;
  }).join('');
  return `
  <main class="panel select">
    <h2>キャラを選んでください</h2>
    <div class="choices">${cards}</div>
    <div class="row"><button class="btn" data-act="closeSelect">タイトルへ</button></div>
  </main>`;
}

// ---------- 遊び方（2ページ） ----------
const RULES_SEEN_KEY = 'shinobi-rensen-rules-seen';
function rulesHtml(page) {
  localStorage.setItem(RULES_SEEN_KEY, '1');
  const body = page === 1 ? `
    <h2>遊び方 <small class="mute">1 / 2</small></h2>
    <h3>操作</h3>
    <ul>
      <li>忍具をタップで説明、敵へドラッグで使う（全体向けは敵のいる場所へ）。</li>
      <li>敵をタップ（PCはマウスを乗せる）で特性を表示。</li>
    </ul>
    <h3>基本ルール</h3>
    <ul>
      <li>忍具で敵を全滅させれば勝ち。敵は攻撃してこないが、<b>忍具が尽きたら負け</b>。</li>
      <li>${CONFIG.clearAt}戦でクリア、${CONFIG.finalAt}戦で完全制覇。${CONFIG.bossEvery}戦ごとに強敵戦（勝つと宝具）。</li>
      <li>勝つたびに報酬を1つ選んで忍具を補充。持てる数の上限は各スロットに表示。</li>
      <li>クナイ（忍者）は、その行動で敵を倒すと手元に戻る。</li>
    </ul>
    <h3>毒と煙</h3>
    <ul>
      <li>毒：忍具を使うたびに、毒の数だけダメージ。重ねるほど増える。</li>
      <li>煙玉：この戦闘の直撃ダメージ×2（重ねるごとに倍）。毒には乗らない。</li>
      <li>煙幕（くノ一）：倍率+1。煙玉と使う順で倍率が変わる（煙幕→煙玉で×4、煙玉→煙幕で×3）。</li>
    </ul>` : `
    <h2>遊び方 <small class="mute">2 / 2</small></h2>
    <h3>ダメージ計算の順番</h3>
    <ol>
      <li>基本ダメージ＋宝具ボーナス</li>
      <li>無効なら0（鉄まきびしは物理無効を貫通）</li>
      <li>弱点×2 → 怒り+n → 煙の倍率</li>
      <li>軽減・半減・しきい値など、敵の特性</li>
    </ol>`;
  return `
  <div class="modal" data-act="closeRules"><div class="modal-body">
    ${body}
    <div class="modal-nav">
      ${page === 2 ? '<button class="btn" data-act="rulesPage" data-page="1">← 前へ</button>' : '<span></span>'}
      <button class="btn" data-act="closeRules">閉じる</button>
      ${page === 1 ? '<button class="btn next" data-act="rulesPage" data-page="2">次へ →</button>' : '<span></span>'}
    </div>
  </div></div>`;
}

// ---------- 説明・確認のポップアップ ----------
let modal = null; // { kind: 'info', title, lines } | { kind: 'confirm', text, yes }

function bossInfo(key) {
  const d = BOSSES[key];
  const lines = [d.desc];
  if (key === S.nextBoss && has('kanpa') && !S.kanpaUsed) lines.push('看破の術により、この強敵の特性は無効になる。');
  return { kind: 'info', title: d.label || d.name, lines };
}

function treasureInfo(key) {
  const lines = [treasureDesc(key)];
  if (key === 'kanpa' && S.kanpaUsed) lines.push('（使用済み）');
  return { kind: 'info', title: TREASURES[key].name, icon: key, lines };
}

function modalHtml() {
  if (!modal) return '';
  if (modal.kind === 'info') return `
  <div class="modal" data-act="closeModal"><div class="modal-body small" data-act="closeModal">
    <h2 class="info-title">${modal.icon ? iconImg(modal.icon, 'info-icon') : ''}${esc(modal.title)}</h2>
    ${modal.lines.map(l => `<p>${esc(l)}</p>`).join('')}
    <p class="tap-close">（タップで閉じる）</p>
  </div></div>`;
  return `
  <div class="modal" data-act="closeModal"><div class="modal-body small">
    <p>${esc(modal.text)}</p>
    <div class="modal-nav"><button class="btn" data-act="closeModal">いいえ</button><span></span><button class="btn danger" data-act="confirmYes">はい</button></div>
  </div></div>`;
}

function render() {
  let html;
  if (coll) html = renderCollection();
  else if (!S) html = showSelect ? renderSelect() : renderTitle();
  else html = ({ battle: renderBattle, reward: renderReward, treasure: renderTreasure, hiden: renderHiden,
    clear: renderClear, complete: renderComplete, gameover: renderGameOver })[S.screen]();
  $app.innerHTML = html + (showRules ? rulesHtml(showRules) : '') + modalHtml();
  if (S && S.screen === 'battle') animateHp();
  if (S && S.battle && S.battle.fx) S.battle.fx.shown = true;
  BGM.scene(bgmScene());
}

// 今の画面に合うBGMの場面名（bgm.js の説明を参照）
function bgmScene() {
  if (!S || coll) return 'title';
  // 報酬・宝具・秘伝を選ぶ間は、戦闘の曲を流し続ける（強敵戦のあとは通常戦の曲）
  if (['reward', 'treasure', 'hiden'].includes(S.screen)) return S.wins >= CONFIG.clearAt ? 'extra' : 'battle';
  if (S.screen !== 'battle' || !S.battle) return 'title';
  if (S.battle.isBoss) return 'boss';
  return S.battle.no > CONFIG.clearAt ? 'extra' : 'battle';
}

// ---------- 入力：クリック ----------
$app.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]');
  if (!el || endWait) return;
  if (el.classList.contains('modal') && ev.target.closest('.modal-body')) return;
  const act = el.dataset.act;
  switch (act) {
    case 'start': SFX.play('select'); showSelect = true; render(); break;
    case 'closeSelect': showSelect = false; render(); break;
    case 'pickChar':
    case 'again': {
      const id = act === 'again' ? S.char : el.dataset.id;
      if (!playable(id)) break;
      SFX.play('win');
      // 初めての出陣（遊び方を一度も見ていない・記録もない）なら、戦闘の上に遊び方を出す
      if (!localStorage.getItem(RULES_SEEN_KEY) && !loadRuns().length && !bestAll()) showRules = 1;
      showSelect = false;
      newRun(id);
      break;
    }
    case 'title': S = null; coll = null; showSelect = false; render(); break;
    case 'collection': SFX.play('select'); coll = 'menu'; render(); break;
    case 'coll': SFX.play('select'); coll = el.dataset.to; openRun = null; window.scrollTo(0, 0); render(); break;
    case 'dexInfo': SFX.play('select'); modal = dexInfo(el.dataset.kind, el.dataset.key); render(); break;
    case 'closeHistory': coll = 'menu'; render(); break;
    case 'histChar': histChar = el.dataset.id; openRun = null; render(); break;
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
    case 'foe': { const uid = Number(el.dataset.uid); S.inspect = S.inspect === uid ? null : uid; SFX.play('select'); render(); break; }
    case 'sound': SFX.toggle(); render(); break;
    case 'bgm': BGM.toggle(); render(); break;
    case 'closeModal': modal = null; render(); break;
    case 'confirmYes': { const f = modal && modal.yes; modal = null; if (f) f(); render(); break; }
    case 'reward': chooseReward(Number(el.dataset.i)); break;
    case 'hiden': chooseHiden(Number(el.dataset.i)); break;
    case 'treasure': chooseTreasure(el.dataset.key); break;
    case 'continue': if (S.rewardOptions) { S.screen = 'reward'; render(); } else startBattle(); break;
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
  if (!S || S.screen !== 'battle' || modal || showRules || endWait) return;
  const tool = ev.target.closest('[data-tool]');
  const onFoe = ev.target.closest('.foe');
  if (!onFoe && S.inspect != null) { S.inspect = null; if (!tool && !ev.target.closest('[data-act]')) render(); }
  if (tool) { S.selected = S.selected === tool.dataset.tool ? null : tool.dataset.tool; SFX.play('select'); render(); return; }
  if (S.selected) { S.selected = null; if (!ev.target.closest('[data-act]')) render(); }
}, true);

function dropTarget(key, x, y) {
  const el = document.elementFromPoint(x, y);
  if (!el) return null;
  if (TOOLS[key].target === 'single') {
    const foe = el.closest('.foe:not(.dead)');
    return foe ? { el: foe, uid: Number(foe.dataset.uid) } : null;
  }
  const zone = el.closest('.field');
  return zone ? { el: zone, uid: null } : null;
}

function setDropHl(t) {
  if (dropHl) dropHl.classList.remove('drop-hover');
  dropHl = t ? t.el : null;
  if (dropHl) dropHl.classList.add('drop-hover');
  const uid = t && t.uid != null ? t.uid : null;
  if (uid !== dragUid) { dragUid = uid; refreshLogBox(); }
}

// PC：敵にマウスを乗せている間、ログ欄にその敵の説明を出す
document.addEventListener('pointerover', ev => {
  if (ev.pointerType !== 'mouse' || drag || !S || S.screen !== 'battle') return;
  const f = ev.target.closest('.foe');
  const uid = f ? Number(f.dataset.uid) : null;
  if (uid !== hoverUid) { hoverUid = uid; refreshLogBox(); }
});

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
  if (!el || !S || S.screen !== 'battle' || modal || showRules || endWait) return;
  drag = { key: el.dataset.tool, x: ev.clientX, y: ev.clientY, active: false, ghost: null };
});

document.addEventListener('pointermove', ev => {
  if (!drag) return;
  // 左ボタンが離れているのに pointerup が来なかった場合（右クリックのメニューなど）は取り消す
  if (ev.pointerType === 'mouse' && !(ev.buttons & 1)) { cancelDrag(); return; }
  if (!drag.active) {
    if (Math.hypot(ev.clientX - drag.x, ev.clientY - drag.y) < 8) return;
    drag.active = true;
    SFX.play('grab');
    S.selected = drag.key;
    render();
    const g = document.createElement('div');
    g.className = 'drag-ghost';
    g.innerHTML = iconImg(drag.key, 'ghost-icon');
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
  if (target && S.screen === 'battle' && stock(key) > 0) useTool(key, target.uid);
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
