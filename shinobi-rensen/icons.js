// 忍び連戦 — 忍具・宝具のドット絵アイコン（16×16）
// 1文字=1ドット。'.' は透明。縁取り（K）は塗ったドットの上下左右に自動で付く
const ICON_PAL = {
  L: '#e8eef5', S: '#aab6c8', s: '#6a778c', D: '#4a4d5c', P: '#a060e0',
  R: '#d84a3a', r: '#8e2a25', O: '#f5a033', Y: '#f8e060', M: '#d9a530', W: '#ffffff',
  B: '#8fdcf5', b: '#3a8ac8', G: '#9ce04c', g: '#3c8c3c', N: '#b07a42', n: '#6a4325',
  C: '#efe2c0', I: '#5560c8', i: '#2f3685', K: '#1a1c33'
};
const ICON_E = '................';
const ICON_SPR = {
  // ---- 忍具 ----
  kunai: [ICON_E, '.............LL.', '............LSS.', '...........LSs..', '..........LSs...', '.........LSs....', '........LSs.....', '.......LSs......', '......DSs.......', '.....DDD........', '....nN..........', '...nN...........', '.PPP............', '.P.P............', '.PPP............', ICON_E],
  shuriken: [ICON_E, ICON_E, '.......LL.......', '.......LL.......', '......LLSS......', '.....LLSSSS.....', '....LLSDDSss....', '..LLLSD..Dssss..', '..LLSSD..Dssss..', '....SSSDDsss....', '.....Ssssss.....', '......ssss......', '.......ss.......', '.......ss.......', ICON_E, ICON_E],
  makibishi: null, // 下で小さな三角を3つ散らして作る
  fukiya: [ICON_E, '............G...', '...........GGg..', '...........Ggg..', '............g...', '..........Nn....', '.........Nn.....', '........Cn......', '.......Nn.......', '......Nn........', '.....Nn.........', '....Cn..........', '...Nn...........', '..Nn............', ICON_E, ICON_E],
  bakuchiku: [ICON_E, '.........Y......', '........YOY.....', '.........Y......', '........N.......', '.......N........', '...CCCCCCCCC....', '...WRrWRrWRr....', '...WRrWRrWRr....', '...MMMMMMMMM....', '...WRrWRrWRr....', '...WRrWRrWRr....', '...WRrWRrWRr....', '...rrrrrrrrr....', ICON_E, ICON_E],
  hyoya: [ICON_E, '............W...', '...........BWB..', '..........BWBBb.', '...........Bbb..', '..........N.....', '.........N......', '........N.......', '.......N........', '......N.........', '.....N..........', '..W.N...........', '...WW...........', '..WWL...........', '.WL.............', ICON_E],
  kemuri: [ICON_E, '....LL...LL.....', '...LWWL.LWWL....', '..LWWWWLWWWWL...', '..LWWWWWWWWWL...', '...LLWWWWWLL....', '......LWL.......', '.......N........', '......DDDD......', '.....DLDDDDD....', '.....DLDDDDD....', '.....DDDDDDD....', '.....DDDDDDD....', '......DDDDD.....', ICON_E, ICON_E],
  dokugiri: [ICON_E, '..........GG....', '.........GGgGG..', '......GGgGGGGG..', '.....GGGGGGGG...', '......GGGgGG....', '....nn.GG.......', '....gg..........', '...gGGg.........', '..gGGggg........', '.gGCCCggg.......', '.gGCCCggg.......', '.gGGgggg........', '..gggggg........', ICON_E, ICON_E],
  raiton: [ICON_E, '....CCCCCCCC....', '....CRRRRRRC....', '....CCCCCCCC....', '....CCCCMYCC....', '....CCCMYCCC....', '....CCMYCCCC....', '....CMYYYYMC....', '....CCCCMYCC....', '....CCCMYCCC....', '....CCMYCCCC....', '....CMYCCCCC....', '....CCCCCCCC....', '....CRRRRRRC....', '....CCCCCCCC....', ICON_E],
  // ---- 宝具 ----
  toishi: [ICON_E, ICON_E, ICON_E, ICON_E, ICON_E, '..........LLS...', '..Y.....LLS.....', '.YWY..LLS.......', '..Y.LLS.........', '..CCCCCCCCCCCC..', '..NNNNNNNNNNNN..', '..NNNNNNNNNNNN..', '..NNNNNNNNNNNN..', '..nnnnnnnnnnnn..', ICON_E, ICON_E],
  tetsuMakibishi: [ICON_E, '........S.......', '........D.......', '.......DSD......', '.......DSD......', '......DDSDD.....', '......DDSDD.....', '.....DDDSDDD....', '....DDDDDDDDD...', '...DDDDDDDDDDD..', '..SDDDDDDDDDDS..', '.S..DDDDDDD..S..', '.......DD.......', '.......SS.......', ICON_E, ICON_E],
  senrihin: [ICON_E, '......nn.nn.....', '.......nnn......', '......RRRR......', '.....NNNNNN.....', '....NNNNNNNN....', '...NNCNNNNNNN...', '..NNCNNNNNNNNN..', '..NNNNNNNNNNNn..', '..NNNNNNNNNNnn..', '..nNNNNNNNNnnn..', '...nnnnnnnnnn...', '............MM..', '..........MM.MM.', '...........MM...', ICON_E],
  hiroimono: [ICON_E, ICON_E, ICON_E, '........L.......', '........L.......', '.......LSs......', '.....LLLDsss....', '.......Sss......', '........s.......', '..G.....s....G..', '..GG.G.....G.GG.', '.gGGgGG.G.GGgGg.', '.nnnnnnnnnnnnnn.', '.NNNNNNNNNNNNNN.', ICON_E, ICON_E],
  hiden: [ICON_E, '.....MM..MM.....', '......MMMM......', '.......MM.......', '......iIIi......', '....iiIIIIii....', '...iIIIIIIIIi...', '..iIICIIIIIIIi..', '..iIIIIIIICIIi..', '..iIIIIIIIIIIi..', '..iIICIIIIIIIi..', '..iiIIIIIIICii..', '...iiiiiiiiii...', ICON_E, ICON_E, ICON_E],
  kanpa: [ICON_E, '.......Y........', '...Y...Y...Y....', ICON_E, '......WWWW......', '....WWWWWWWW....', '...WWWbbbbWWW...', '..WWWbWDDbbWWW..', '..WWWbbDDbbWWW..', '...WWWbbbbWWW...', '....WWWWWWWW....', '......WWWW......', ICON_E, '...Y...Y...Y....', '.......Y........', ICON_E],
  kusarigama: [ICON_E, '....LLLL........', '...LSSSSS.......', '...NN...Ss......', '...NN....s......', '...NN...........', '...NN...........', '...nn...........', '....SD..........', '.....DS.........', '......SD........', '.......DS.......', '........SD......', '..........DDD...', '..........DDD...', ICON_E],
  doton: [ICON_E, ICON_E, ICON_E, '......NN........', '.....NCNN.......', '.....NCNN...N...', '....NCCNNn.NCN..', '....NCNNNn.NCNn.', '....NCNNNn.NNNn.', '..N.NCNNNn.NNNn.', '.NCNNCNNNnNNNNn.', '.NNNNNNNNnnNNNn.', '.nnnnnnnnnnnnnn.', '.L.LL....L.LL...', ICON_E, ICON_E]
};
{
  const g = Array.from({ length: 16 }, () => Array(16).fill('.'));
  const c = ['..L..', '.LS..', '.LSs.', 'LSSs.', 'SSsss'];
  for (const [x, y] of [[2, 2], [9, 4], [5, 10]]) {
    c.forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') g[y + j][x + i] = ch; }));
  }
  ICON_SPR.makibishi = g.map(r => r.join(''));
}

// 16×16のPNG（data URL）にして使い回す。表示側で整数倍に拡大する
const ICON_URL = {};
function iconUrl(key) {
  if (key in ICON_URL) return ICON_URL[key];
  const rows = ICON_SPR[key];
  if (!rows) return (ICON_URL[key] = null);
  const g = rows.map(r => [...r]);
  const o = g.map(r => r.slice());
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (g[y][x] !== '.') continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const c = g[y + dy] && g[y + dy][x + dx]; return c && c !== '.'; })) o[y][x] = 'K';
  }
  const cv = document.createElement('canvas');
  cv.width = cv.height = 16;
  const ctx = cv.getContext('2d');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    if (o[y][x] === '.') continue;
    ctx.fillStyle = ICON_PAL[o[y][x]];
    ctx.fillRect(x, y, 1, 1);
  }
  return (ICON_URL[key] = cv.toDataURL());
}
function iconImg(key, cls = '') {
  const u = iconUrl(key);
  return u ? `<img class="px-icon ${cls}" src="${u}" alt="" draggable="false">` : '';
}
