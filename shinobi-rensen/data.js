'use strict';
// =====================================================
// 忍び連戦 ゲームデータ（バランス調整はこのファイルで行う）
// =====================================================

const CONFIG = {
  // 開始時の所持忍具（初期デッキ）
  startInventory: { shuriken: 4, fukiya: 2, makibishi: 2, kunai: 1, kemuri: 1 },
  maxPerTool: 10,          // 各忍具の所持上限
  bossEvery: 5,            // 何戦に1度強敵が出るか
  clearAt: 10,             // この勝利数でクリア
  finalAt: 15,             // この勝利数で完全制覇
  orochiReviveEvery: 3,    // オロチ：何体倒すごとに1体復活するか
  poisonTicksOnApply: true // true: 毒を付与したその行動から毒ダメージが入る
};

const DMG_TYPES = { phys: '物理', fire: '炎', ice: '氷', thunder: '雷' };
const ELEMENTS = ['fire', 'ice', 'thunder'];

// target: single=敵単体 / all=敵全体 / none=対象なし
const TOOLS = {
  shuriken:  { name: '手裏剣',   rarity: 'C',  target: 'single', dmg: 3,  type: 'phys',    short: '単体3（物理）', desc: '敵単体に3ダメージ(物理)' },
  makibishi: { name: 'まきびし', rarity: 'C',  target: 'all',    dmg: 2,  type: 'phys',    short: '全体2（物理）', desc: '敵全体に2ダメージ(物理)' },
  kunai:     { name: 'クナイ',   rarity: 'UC', target: 'single', dmg: 2,  type: 'phys',    short: '単体2（物理）倒すと戻る', desc: '敵単体に2ダメージ(物理)。使った行動中に敵を倒すと(毒含む)返ってくる', returnOnKill: true },
  fukiya:    { name: '吹き矢',   rarity: 'UC', target: 'single', dmg: 1,  type: 'phys',    short: '単体1（物理）＋毒1', desc: '敵単体に1ダメージ(物理)+毒1', poison: 1 },
  bakuchiku: { name: '爆竹',     rarity: 'UC', target: 'all',    dmg: 3,  type: 'fire',    short: '全体3（炎）', desc: '敵全体に3ダメージ(炎)' },
  hyoya:     { name: '氷矢',     rarity: 'UC', target: 'single', dmg: 5,  type: 'ice',     short: '単体5（氷）', desc: '敵単体に5ダメージ(氷)' },
  kemuri:    { name: '煙玉',     rarity: 'R',  target: 'none',   dmg: 0,                   short: 'この戦闘の与ダメ×2', desc: 'この戦闘中、与えるダメージが2倍（重ねがけ可）', smoke: true },
  dokugiri:  { name: '毒霧',     rarity: 'R',  target: 'all',    dmg: 0,                   short: '全体に毒2', desc: '敵全体に毒2', poison: 2 },
  raiton:    { name: '雷遁の札', rarity: 'R',  target: 'single', dmg: 10, type: 'thunder', short: '単体10（雷）', desc: '敵単体に10ダメージ(雷)' }
};
const TOOL_ORDER = ['shuriken', 'makibishi', 'kunai', 'fukiya', 'bakuchiku', 'hyoya', 'kemuri', 'dokugiri', 'raiton'];

// 通常報酬プール（各グループ内の提示率は等しい）
const REWARD_POOL = {
  C: [
    { shuriken: 4 },
    { makibishi: 4 },
    { shuriken: 2, fukiya: 1 },
    { shuriken: 2, bakuchiku: 1 },
    { shuriken: 2, hyoya: 1 },
    { shuriken: 2, makibishi: 2 }
  ],
  UC: [
    { bakuchiku: 3 },
    { hyoya: 3 },
    { fukiya: 3 },
    { makibishi: 2, fukiya: 2 }
  ],
  R: [
    { kemuri: 1, shuriken: 2 },
    { raiton: 1, makibishi: 3 },
    { dokugiri: 1, fukiya: 3 }
  ]
};
// minWins = 勝利後の勝利数がこの値以上なら適用（最後に該当したものを採用）
const REWARD_RATES = [
  { minWins: 0,  rates: { C: 70, UC: 25, R: 5 } },
  { minWins: 5,  rates: { C: 55, UC: 35, R: 10 } },
  { minWins: 10, rates: { C: 47, UC: 41, R: 12 } }
];

// ---------- 通常敵 ----------
// HPは敵ごとではなく、下の ENEMY_GROUPS のパーティ側で決める
// 特性: immune=無効 / weak=2倍 / reduce=被ダメ軽減 / rage=怒り / revive=復活
//       shield=盾 / thief=泥棒 / harden=硬化 / split=分裂 / linked=一心同体 / smokeImmune=煙払い / learn=学習
const ENEMIES = {
  nobushi:    { name: '野武士' },
  kooni:      { name: '小鬼' },
  yoroi:      { name: '鎧武者', immune: ['phys'] },
  rei:        { name: '霊',     immune: ['fire', 'ice', 'thunder'] },
  yukionna:   { name: '雪女',   weak: ['fire'], immune: ['ice'] },
  kasha:      { name: '火車',   weak: ['ice'], immune: ['fire'] },
  iwaoni:     { name: '岩鬼',   reduce: 1 },
  tanuki:     { name: '怒り狸', rage: true },
  fushi:      { name: '不死者', revive: true },
  kanibozu:   { name: '蟹坊主', harden: true },
  jorougumo:  { name: '女郎蜘蛛', split: { key: 'kogumo', count: 3, hp: 2 } },
  kogumo:     { name: '子蜘蛛' },
  nezumi:     { name: '鼠小僧', thief: true },
  kamaitachi: { name: '鎌鼬',   smokeImmune: true },
  komainu:    { name: '狛犬',   linked: ['阿形', '吽形'] },
  kengo:      { name: '剣豪',   learn: true },
  tateoni:    { name: '盾鬼',   shield: true }
};

// 戦闘番号ごとのパーティ。各グループから重み w（省略時1）で抽選。同じパーティは連続しない
// members: [敵キー, HP, オプション]。女郎蜘蛛は { spawnHp } で子蜘蛛のHPを変えられる
const ENEMY_GROUPS = [
  { battles: [1], parties: [
    { members: [['nobushi', 7]] },
    { members: [['kooni', 3], ['kooni', 4], ['kooni', 5]] }
  ] },
  { battles: [2], parties: [
    { members: [['jorougumo', 6, { spawnHp: 2 }]] },
    { members: [['komainu', 10]] },
    { members: [['nezumi', 8]] }
  ] },
  { battles: [3, 4], parties: [
    { w: 34, members: [['nobushi', 9], ['kooni', 4], ['kooni', 4]] },
    { w: 22, members: [['yukionna', 9]] },
    { w: 22, members: [['kasha', 11]] },
    { w: 22, members: [['kanibozu', 7]] }
  ] },
  { battles: [6, 7], parties: [
    { members: [['tanuki', 25]] },
    { members: [['iwaoni', 11]] },
    { members: [['nezumi', 5], ['yoroi', 9]] },
    { members: [['rei', 9], ['kooni', 5], ['kooni', 5]] },
    { members: [['tateoni', 5], ['nobushi', 7], ['nobushi', 7]] }
  ] },
  { battles: [8, 9], parties: [
    { members: [['kamaitachi', 21]] },
    { members: [['kengo', 12]] },
    { members: [['yukionna', 10], ['kasha', 12]] },
    { members: [['kanibozu', 20]] },
    { members: [['fushi', 7], ['jorougumo', 7, { spawnHp: 3 }]] }
  ] },
  { battles: [11, 12], parties: [
    { members: [['tanuki', 25]] },
    { members: [['rei', 8], ['yoroi', 8]] },
    { members: [['nobushi', 7], ['nobushi', 8], ['nobushi', 8], ['nobushi', 9]] },
    { members: [['iwaoni', 15]] },
    { members: [['tateoni', 5], ['nezumi', 7]] }
  ] },
  { battles: [13, 14], parties: [
    { members: [['kamaitachi', 11], ['kengo', 12]] },
    { members: [['yukionna', 8], ['kasha', 9], ['rei', 6]] },
    { members: [['tateoni', 7], ['nobushi', 9], ['yoroi', 10]] },
    { members: [['komainu', 34]] }
  ] }
];

// ---------- 強敵 ----------
// hp は [5戦目, 10戦目, 15戦目] の順。オロチは首1体あたり、鬼武者の小鬼は minionHp
const BOSSES = {
  gama:     { name: '大蝦蟇',         hp: [27, 35, 43], poisonImmune: true, desc: '毒が効かない。' },
  onimusha: { name: '鬼武者',         hp: [18, 26, 34], halfPhys: true, minions: ['kooni', 'kooni'], minionHp: [4, 5, 6], label: '鬼武者+小鬼×2', desc: '物理ダメージを半分にする（切り捨て）。小鬼2体を連れている。' },
  kyubi:    { name: '九尾',           hp: [24, 34, 44], kyubi: true, desc: '忍具を使うたびに「炎・氷無効」と「雷・物理無効」が入れ替わる（最初は炎・氷無効）。' },
  gasha:    { name: 'がしゃどくろ',   hp: [26, 36, 46], cap: 5, desc: '1回の行動で受けるダメージは合計5まで（毒も含む）。' },
  tengu:    { name: '大天狗',         hp: [20, 28, 36], threshold: 3, desc: '3以下のダメージを無効にする（毒は対象外）。' },
  orochi:   { name: 'ヤマタノオロチ', hp: [4, 5, 6],    heads: 8, orochi: true, desc: '首が8体。首を3体倒すごとに、倒した首が1体再生する。' }
};
// 九尾の無効属性（忍具を使うたびに切り替わる）
const KYUBI_PHASES = [['fire', 'ice'], ['thunder', 'phys']];

// ---------- 宝具 ----------
const TREASURES = {
  toishi:         { name: '研ぎ石',     desc: '手裏剣の与ダメ+1' },
  tetsuMakibishi: { name: '鉄まきびし', desc: 'まきびしが物理無効を貫通する。各戦闘で最初に使うまきびしは基本ダメージ2倍' },
  senrihin:       { name: '戦利品袋',   desc: '各報酬の選択肢が1つ増える' },
  hiroimono:      { name: '拾い物',     desc: '戦闘開始時に手裏剣かまきびしをランダムに1つ得る' },
  hiden:          { name: '秘伝の包み', desc: '獲得時、レア報酬から1つ選んで獲得する' },
  kanpa:          { name: '看破の術',   desc: '次の強敵戦で、強敵の特性を無効にする（1回）' },
  kusarigama:     { name: '鎖鎌',       desc: '忍具で敵を倒したときの余剰ダメージが、他のランダムな敵に入る' },
  doton:          { name: '土遁の術',   desc: '戦闘開始時、ランダムな敵1体に4ダメージ、他の敵（最大3体）に1ダメージ' }
};
