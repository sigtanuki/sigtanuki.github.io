'use strict';
// =====================================================
// 忍び連戦 ゲームデータ（バランス調整はこのファイルで行う）
// =====================================================

const CONFIG = {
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
  raiton:    { name: '雷遁の札', rarity: 'R',  target: 'single', dmg: 10, type: 'thunder', short: '単体10（雷）', desc: '敵単体に10ダメージ(雷)' },
  // ---- くノ一 ----
  // max = 所持上限（省略時は CONFIG.maxPerTool）。hits = 1回の使用で当たる回数（毒は使用1回につき1度だけ）
  pachinko:   { name: 'パチンコ', rarity: 'C',  target: 'single', dmg: 1, type: 'phys', max: 20, short: '単体1（物理）', desc: '敵単体に1ダメージ(物理)' },
  enmaku:     { name: '煙幕',     rarity: 'C',  target: 'none',   dmg: 0, smokeAdd: 1, short: '与ダメ倍率+1', desc: 'この戦闘中、与えるダメージの倍率+1（重ねがけ可。煙玉と使う順で倍率が変わる）' },
  dokubin:    { name: '毒瓶',     rarity: 'C',  target: 'single', dmg: 0, poison: 1, short: '単体に毒1', desc: '敵単体に毒1' },
  fukumibari: { name: '含み針',   rarity: 'UC', target: 'single', dmg: 1, hits: 3, type: 'phys', short: '単体1×3（物理）', desc: '敵単体に1ダメージ(物理)を3回' },
  makidoku:   { name: '撒き毒',   rarity: 'UC', target: 'all',    dmg: 0, poison: 1, short: '全体に毒1', desc: '敵全体に毒1' },
  shibire:    { name: 'しびれ薬', rarity: 'UC', target: 'single', dmg: 0, type: 'thunder', paralyze: true, short: '単体の厄介な特性を止める（雷）', desc: '敵単体（強敵以外）を痺れさせ、この戦闘中その敵の厄介な特性を無効にする(雷)。弱点・怒りは残る。雷が効かない敵には効かない' },
  // ---- 刀鍛冶 ----
  // 刀：威力・回数は S.kt（鍛錬で育つ）。持ち越さず、毎戦の始めに回数分そろう。突きは刀と本数を分け合う（shareWith）
  katana:     { name: '刀',       rarity: 'C',  target: 'single', dmg: 2, type: 'phys', katana: true, short: '単体2（物理）', desc: '敵単体に刀の威力ぶんのダメージ(物理)。毎戦、使える回数ぶんそろう' },
  tsuki:      { name: '突き',     rarity: 'C',  target: 'single', dmg: 1, type: 'phys', katana: true, thrust: true, shareWith: 'katana', short: '単体1×威力（物理）', desc: '刀1本で、敵単体に1ダメージ(物理)を刀の威力の回数' },
  fuigo:      { name: 'ふいご',   rarity: 'R',  target: 'none',   dmg: 0, fuigo: true, short: '次の刀2本が全体攻撃', desc: '次に使う刀2本（突きも）が敵全体への攻撃になる' },
  kanazuchi:  { name: '金槌',     rarity: 'R',  target: 'none',   dmg: 0, hammer: 3, short: 'この戦闘 刀の威力+3', desc: 'この戦闘中、刀の威力+3（突きは回数+3。重ねがけ可）' },
  // 鍛錬（報酬で取ると刀が育つ。所持はしない）
  uchinaoshi: { name: '打ち直し', rarity: 'UC', upgrade: 'dmg',  short: '刀の威力+1', desc: '刀の威力+1（ずっと続く）' },
  togi:       { name: '研ぎ',     rarity: 'UC', upgrade: 'uses', short: '刀の回数+1', desc: '毎戦使える刀の本数+1（ずっと続く）' },
  senbonbari: { name: '千本針',   rarity: 'R',  target: 'all',    dmg: 1, hits: 4, type: 'phys', short: '全体1×4（物理）', desc: '敵全体に1ダメージ(物理)を4回' },
  // ---- 花火師 ----
  // charge = 付ける炸薬。炸薬は炎の直撃が当たると「炸薬×2」の物理ダメージで炸裂して0に戻る（炎が効かない敵でも炸裂する）
  // random = 当たる敵をランダムに選ぶ（hits 回）。fuse = 導火線（忍具を2回使った後に炎1）。fireMul = この戦闘の炎ダメージ倍率
  shikomi:    { name: '仕込み玉',   rarity: 'C',  target: 'all',    dmg: 0, charge: 1, max: 15, short: '全体に炸薬1', desc: '敵全体に炸薬1（炸薬は炎が当たると炸薬×2の物理ダメージで炸裂する）' },
  nezumi:     { name: 'ねずみ花火', rarity: 'C',  target: 'none',   dmg: 1, hits: 3, random: true, type: 'fire', short: 'ランダム炎1×3', desc: 'ランダムな敵に1ダメージ(炎)を3回' },
  kanshaku:   { name: 'かんしゃく玉', rarity: 'C', target: 'single', dmg: 2, type: 'phys', short: '単体2（物理）', desc: '敵単体に2ダメージ(物理)' },
  dokasen:    { name: '導火線',     rarity: 'UC', target: 'single', dmg: 0, charge: 2, fuse: 2, short: '炸薬2・2回後に炎1', desc: '敵単体に炸薬2。このあと忍具を2回使うと、その敵に1ダメージ(炎)' },
  yukihanabi: { name: '雪花火',     rarity: 'UC', target: 'single', dmg: 6, type: 'ice', short: '単体6（氷）', desc: '敵単体に6ダメージ(氷)' },
  odama:      { name: '大玉',       rarity: 'R',  target: 'all',    dmg: 6, type: 'fire', short: '全体6（炎）', desc: '敵全体に6ダメージ(炎)' },
  dragon:     { name: 'ドラゴン',   rarity: 'R',  target: 'single', dmg: 4, type: 'fire', chargeAll: 2, short: '単体4（炎）→全体に炸薬2', desc: '敵単体に4ダメージ(炎)。そのあと敵全体に炸薬2' },
  uchiwa:     { name: 'うちわ',     rarity: 'R',  target: 'none',   dmg: 0, fireMul: 2, short: 'この戦闘 炎ダメ×2', desc: 'この戦闘中、炎のダメージが2倍（重ねがけ可。炸裂には乗らない）' },
  // 導火線の火（忍具ではない。導火線が燃え尽きたときの炎1）
  dokasenFire: { name: '導火線の火', rarity: 'C', target: 'single', dmg: 1, type: 'fire', short: '', desc: '' }
};
const TOOL_ORDER = ['shuriken', 'makibishi', 'kunai', 'fukiya', 'bakuchiku', 'hyoya', 'kemuri', 'dokugiri', 'raiton',
  'pachinko', 'enmaku', 'dokubin', 'fukumibari', 'makidoku', 'shibire', 'senbonbari',
  'katana', 'fuigo', 'kanazuchi',
  'shikomi', 'nezumi', 'kanshaku', 'dokasen', 'yukihanabi', 'odama', 'dragon', 'uchiwa'];

// 通常報酬プール（各グループ内の提示率は等しい）。忍者用。キャラごとの割り当ては下の CHARS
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
// くノ一の通常報酬プール
const KUNOICHI_REWARD_POOL = {
  C: [
    { dokubin: 4 },
    { enmaku: 2, pachinko: 5 },
    { dokubin: 2, pachinko: 5 },
    { dokubin: 2, makidoku: 1 },
    { enmaku: 1, fukumibari: 2 },
    { pachinko: 7 }
  ],
  UC: [
    { fukumibari: 3 },
    { makidoku: 3 },
    { dokubin: 2, makidoku: 2 },
    { shibire: 1, pachinko: 5 }
  ],
  R: [
    { kemuri: 1, pachinko: 6 },
    { dokugiri: 1, dokubin: 3 },
    { senbonbari: 2, pachinko: 4 }
  ]
};
// 刀鍛冶の通常報酬プール（鍛錬も忍具と同じように混ざる）
const KATANA_REWARD_POOL = {
  C: [
    { dokubin: 3 },
    { dokubin: 1, bakuchiku: 1 },
    { dokubin: 1, hyoya: 1 }
  ],
  UC: [
    { bakuchiku: 2 },
    { hyoya: 2 },
    { bakuchiku: 1, hyoya: 1 },
    { uchinaoshi: 1 }
  ],
  R: [
    { fuigo: 1, dokubin: 1 },
    { kanazuchi: 1, dokubin: 1 },
    { bakuchiku: 2, hyoya: 2 }
  ]
};
// 花火師の通常報酬プール
const HANABI_REWARD_POOL = { // 2026-12-06 案2：仕込み玉以外を+1〜2（炎の忍具が足りず詰んでいたため）
  C: [
    { shikomi: 4 },
    { nezumi: 6 },
    { kanshaku: 6 },
    { shikomi: 2, nezumi: 3 },
    { nezumi: 3, kanshaku: 3 }
  ],
  UC: [
    { bakuchiku: 3 },
    { dokasen: 3 },
    { yukihanabi: 3 },
    { bakuchiku: 2, shikomi: 3 },
    { dokasen: 2, yukihanabi: 2 }
  ],
  R: [
    { odama: 2, shikomi: 3 },
    { dragon: 2, nezumi: 3 },
    { uchiwa: 1, bakuchiku: 2 }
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
  tsuchigumo: { name: '土蜘蛛',       hp: [22, 30, 38], summon: { every: 3, key: 'kogumo', hp: [3, 3, 4], max: 3 }, desc: '忍具を3回使うたびに子蜘蛛を1体呼ぶ（同時に3体まで）。' },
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
  doton:          { name: '土遁の術',   desc: '戦闘開始時、ランダムな敵1体に4ダメージ、他の敵（最大3体）に1ダメージ' },
  // ---- くノ一 ----
  gomu:           { name: '強弓ゴム',   desc: '各戦闘で最初に使うパチンコの威力が3（+2）' },
  dokubari:       { name: '毒針',       desc: '含み針・千本針で当てた敵に毒1を付ける' },
  // ---- 刀鍛冶 ----
  ro:             { name: '炉',         desc: '刀（突きも）が物理と炎の両方を持つ。片方が効けば当たり、どちらかが弱点なら2倍' },
  tsukiKata:      { name: '突きの型',   desc: '刀で「突き」を使えるようになる（1ダメージ×刀の威力の回数）' },
  // ---- 花火師 ----
  hiuchi:         { name: '火打石',     desc: 'ねずみ花火の攻撃回数+1' },
  kayakutsubo:    { name: '火薬壺',     desc: '仕込み玉を使うと、ランダムな敵1体に炸薬1を追加で付ける' }
};

// ---------- キャラクター ----------
// 忍具・報酬・宝具の定義は上の表にまとめて書き、キャラはそこから使うものを選ぶ
//   free        : true なら誰でも遊べる。false は購入が必要（game.js の Owned で判定）
//   ready       : false の間は選択画面に「準備中」として並ぶだけ
//   special     : 紫の枠で示す専用忍具
//   toolRows    : 忍具スロットの並び（3×3。1行目 専用＋コモン、2行目 アンコモン、3行目 レア）
//   startInventory : 開始時の所持忍具
//   rewardPool / rewardRates : 通常報酬（秘伝の包みは rewardPool.R から選ぶ）
//   treasures   : 強敵撃破で提示される宝具
//   hiroimono   : 宝具「拾い物」で拾える忍具（候補から1つをランダムに）
//   treasureDesc: キャラによって中身が変わる宝具の説明
//   bossBan     : このキャラでは出てこない強敵
const CHARS = {
  ninja: {
    name: '忍者', free: true, ready: true, icon: 'kunai',
    desc: '手裏剣・まきびしを軸に、属性の忍具と煙玉で押し切る基本の忍び。',
    special: 'kunai',
    toolRows: [['kunai', 'shuriken', 'makibishi'], ['fukiya', 'bakuchiku', 'hyoya'], ['kemuri', 'dokugiri', 'raiton']],
    startInventory: { shuriken: 4, fukiya: 2, makibishi: 2, kunai: 1, kemuri: 1 },
    rewardPool: REWARD_POOL, rewardRates: REWARD_RATES,
    treasures: ['toishi', 'tetsuMakibishi', 'senrihin', 'hiroimono', 'hiden', 'kanpa', 'kusarigama', 'doton'],
    hiroimono: [{ shuriken: 1 }, { makibishi: 1 }],
    bossBan: []
  },
  kunoichi: {
    name: 'くノ一', free: true, ready: true, icon: 'pachinko',
    desc: 'パチンコの手数と毒を重ね、煙幕で倍率を積み上げて戦う。',
    special: 'pachinko',
    toolRows: [['pachinko', 'enmaku', 'dokubin'], ['fukumibari', 'makidoku', 'shibire'], ['kemuri', 'dokugiri', 'senbonbari']],
    startInventory: { pachinko: 10, enmaku: 5, dokubin: 3, makidoku: 1, senbonbari: 1 },
    rewardPool: KUNOICHI_REWARD_POOL, rewardRates: REWARD_RATES,
    treasures: ['gomu', 'dokubari', 'senrihin', 'hiroimono', 'hiden', 'kanpa', 'kusarigama', 'doton'],
    hiroimono: [{ pachinko: 2 }],
    treasureDesc: { hiroimono: '戦闘開始時にパチンコを2つ得る' },
    bossBan: []
  },
  // ここから下は準備中（無料・有料はまだ決めていないので、いったん全部 free: true）
  katanakaji: {
    name: '刀鍛冶', free: true, ready: true, icon: 'katana',
    desc: '毎戦そろう刀で戦い、報酬で刀を鍛えて育てていく。',
    special: 'katana',
    katana: { dmg: 2, uses: 4 }, // 刀の初期の威力と、1戦で使える本数
    // katanaStat = 刀の今の強さの表示、roMark = 炉を取ったら付く印（どちらも忍具ではない）
    toolRows: [['katana', 'tsuki', 'katanaStat'], ['dokubin', 'bakuchiku', 'hyoya'], ['fuigo', 'kanazuchi', 'roMark']],
    startInventory: { dokubin: 2, bakuchiku: 1, hyoya: 1 },
    rewardPool: KATANA_REWARD_POOL, rewardRates: REWARD_RATES,
    treasures: ['ro', 'tsukiKata', 'senrihin', 'hiroimono', 'hiden', 'kanpa', 'kusarigama', 'doton'],
    hiroimono: [{ dokubin: 1 }],
    treasureDesc: { hiroimono: '戦闘開始時に毒瓶を1つ得る' },
    bossBan: []
  },
  hanabishi: {
    name: '花火師', free: true, ready: true, icon: 'shikomi',
    desc: '炸薬を仕込み、炎で一気に炸裂させる。群れに強く、強敵1体は工夫が要る。',
    special: 'shikomi',
    toolRows: [['shikomi', 'nezumi', 'kanshaku'], ['bakuchiku', 'dokasen', 'yukihanabi'], ['odama', 'dragon', 'uchiwa']],
    startInventory: { shikomi: 8, nezumi: 3, kanshaku: 2, bakuchiku: 1 },
    rewardPool: HANABI_REWARD_POOL, rewardRates: REWARD_RATES,
    treasures: ['hiuchi', 'kayakutsubo', 'senrihin', 'hiroimono', 'hiden', 'kanpa', 'kusarigama', 'doton'],
    hiroimono: [{ shikomi: 1 }],
    treasureDesc: { hiroimono: '戦闘開始時に仕込み玉を1つ得る' },
    bossBan: ['gama']
  }
};
const CHAR_ORDER = ['ninja', 'kunoichi', 'katanakaji', 'hanabishi'];
