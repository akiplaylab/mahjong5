export type Tile = { id: number; rank: number }
export type Group = { kind: 'pair' | 'meld'; tiles: Tile[] }
export type Win = { pair: Group; melds: Group[] }
export const handSizes = [5, 8, 11] as const
export type HandSize = typeof handSizes[number]
export type WaitShape = 'ryanmen' | 'kanchan' | 'penchan' | 'tanki' | 'shanpon'
export const limitNames = {
  mangan: '満貫',
  haneman: '跳満',
  baiman: '倍満',
  sanbaiman: '三倍満',
} as const

export type LimitCelebration = keyof typeof limitNames

export function classifyCelebration(han: number): 1 | 2 | 3 | 4 | LimitCelebration {
  if (!Number.isInteger(han) || han < 1 || han > 12) return 4
  if (han === 1 || han === 2 || han === 3) return han
  if (han <= 5) return 'mangan'
  if (han <= 7) return 'haneman'
  if (han <= 10) return 'baiman'
  return 'sanbaiman'
}
export const menzenTsumo = '門前清自摸和'
export type WinResult = Win & {
  yaku: string[]
  han: number | null
  celebration: ReturnType<typeof classifyCelebration> | 'chinroutou' | 'tenhou'
}
export function challengeScore(win: Pick<WinResult, 'han'>) {
  return win.han ?? 13
}

export function challengeRank(score: number) {
  if (score === 13) return 'yakuman'
  const rank = classifyCelebration(score)
  return rank === 1 ? 'win' : rank === 2 ? 'twoHan' : rank === 3 ? 'threeHan' : rank === 4 ? 'mangan' : rank
}

export function challengeRecordLabel(score: number) {
  if (!score) return '未記録'
  if (score === 13) return '役満'
  const rank = classifyCelebration(score)
  return typeof rank === 'string' ? limitNames[rank] : `${score} 翻`
}

export type Round = {
  wall: Tile[]
  includeChun: boolean
  remainingDraws: number
  hand: Tile[]
  drawn: Tile | undefined
  discards: Tile[]
  win: WinResult | undefined
  winCandidate?: WinResult
  challenge?: boolean
  phase: 'playing' | 'won' | 'draw'
}

export const defaultDrawLimit = 5
export const drawLimits = [5, 10, 15, 20, 'all'] as const
export type DrawLimit = typeof drawLimits[number]
export const chunRank = 37
const yakuValues = {
  tsumo: [menzenTsumo, 1],
  tanyao: ['断么九', 1],
  pinfu: ['平和', 1],
  iipeikou: ['一盃口', 1],
  chun: ['中', 1],
  toitoi: ['対々和', 2],
  ittsuu: ['一気通貫', 2],
  sanankou: ['三暗刻', 2],
  chanta: ['混全帯么九', 2],
  honroutou: ['混老頭', 2],
  junchan: ['純全帯么九', 3],
  honitsu: ['混一色', 3],
  chinroutou: ['清老頭', null],
  tenhou: ['天和', null],
} as const

function yakuExample(
  key: keyof typeof yakuValues,
  hand: number[],
  drawn: number,
  condition: string,
  also: (keyof typeof yakuValues)[] = [],
) {
  const [name, han] = yakuValues[key]
  return { name, han, hand, drawn, condition, also: also.map(key => yakuValues[key][0]), firstDraw: key === 'tenhou' }
}

export const yakuGuide = [
  yakuExample('tsumo', [1, 3, 5, 5], 2, 'ツモで和了する。通常の和了で必ず成立する。'),
  yakuExample('tanyao', [3, 5, 7, 7], 4, '2〜8 の数牌だけで構成する。'),
  yakuExample('pinfu', [1, 1, 4, 5], 6, '数牌の雀頭と順子を作り、両面待ちで和了する。この例は 3・6 待ち。'),
  yakuExample('chun', [5, 5, chunRank, chunRank], chunRank, '中の刻子を作る。', ['toitoi', 'honitsu']),
  yakuExample('toitoi', [2, 2, 9, 9], 2, '刻子と雀頭で構成する。'),
  yakuExample('chanta', [1, 3, chunRank, chunRank], 2, '1 または 9 を含む順子と中の雀頭を作る。', ['honitsu']),
  yakuExample('honroutou', [1, 1, chunRank, chunRank], 1, '1・9・中だけで構成し、中を含む。', ['toitoi', 'honitsu']),
  yakuExample('junchan', [1, 3, 9, 9], 2, '1 または 9 を含む順子と、1 または 9 の雀頭を作る。'),
  yakuExample('honitsu', [4, 6, chunRank, chunRank], 5, '数牌と中の両方を使う。'),
  yakuExample('chinroutou', [1, 1, 9, 9], 1, '1・9 の数牌だけで構成する。'),
  yakuExample('tenhou', [1, 3, 5, 5], 2, '最初のツモで和了する。'),
]
export const eightTileYakuGuide = [
  yakuExample('tsumo', [1, 3, 5, 5, 6, 7, 8], 2, 'ツモで和了する。通常の和了で必ず成立する。'),
  yakuExample('tanyao', [2, 3, 4, 5, 7, 8, 8], 6, '2〜8 の数牌だけで構成する。'),
  yakuExample('pinfu', [1, 1, 2, 3, 4, 5, 6], 7, '両面子が順子で、雀頭は数牌。この例では 5・6 に 7 をツモり、両面待ちを完成させる。'),
  yakuExample('iipeikou', [2, 2, 3, 3, 4, 6, 6], 4, '同じ順子を 2 組作る。', ['tanyao', 'pinfu']),
  yakuExample('chun', [2, 3, 4, 5, 5, chunRank, chunRank], chunRank, '中の刻子を作る。', ['honitsu']),
  yakuExample('toitoi', [2, 2, 2, 5, 5, 9, 9], 9, '両面子を刻子にする。'),
  yakuExample('chanta', [1, 3, 9, 9, 9, chunRank, chunRank], 2, '各面子と雀頭に 1・9・中のいずれかがあり、順子と中を含む。', ['honitsu']),
  yakuExample('honroutou', [1, 1, 1, 9, 9, chunRank, chunRank], chunRank, '1・9・中だけで構成し、中を含む。', ['chun', 'toitoi', 'honitsu']),
  yakuExample('junchan', [1, 3, 9, 9, 9, 1, 1], 2, '各面子と雀頭に 1 または 9 があり、順子を含む。'),
  yakuExample('honitsu', [2, 3, 4, 5, 7, chunRank, chunRank], 6, '数牌と中の両方を使う。'),
  yakuExample('tenhou', [1, 3, 5, 5, 6, 7, 8], 2, '最初のツモで和了する。'),
]
export const elevenTileYakuGuide = [
  yakuExample('tsumo', [1, 3, 4, 5, 6, 6, 7, 8, 9, 9], 2, 'ツモで和了する。通常の和了で必ず成立する。'),
  yakuExample('tanyao', [2, 3, 4, 4, 6, 6, 7, 8, 8, 8], 5, '2〜8 の数牌だけで構成する。'),
  yakuExample('pinfu', [1, 1, 2, 3, 4, 4, 5, 6, 7, 8], 9, 'すべての面子が順子で、雀頭は数牌。両面待ちで和了する。この例は 7・8 に 9 をツモる。'),
  yakuExample('iipeikou', [1, 2, 2, 3, 3, 7, 7, 7, 9, 9], 1, '同じ順子を 2 組作る。'),
  yakuExample('chun', [2, 3, 4, 5, 6, 7, 8, 8, chunRank, chunRank], chunRank, '中の刻子を作る。', ['honitsu']),
  yakuExample('toitoi', [1, 1, 1, 4, 4, 4, 6, 6, 8, 8], 6, 'すべての面子を刻子にする。', ['sanankou']),
  yakuExample('ittsuu', [1, 3, 4, 5, 5, 5, 6, 7, 8, 9], 2, '123・456・789 の 3 つの順子を作る。'),
  yakuExample('sanankou', [2, 2, 2, 5, 5, 5, 7, 7, 9, 9], 7, '暗刻を 3 組作る。11 枚では対々和も成立する。', ['toitoi']),
  yakuExample('chanta', [1, 3, 7, 8, 9, 9, 9, 9, chunRank, chunRank], 2, '各面子と雀頭に 1・9・中のいずれかがあり、順子と中を含む。', ['honitsu']),
  yakuExample('junchan', [1, 1, 1, 3, 7, 8, 9, 9, 9, 9], 2, '各面子と雀頭に 1 または 9 があり、順子を含む。'),
  yakuExample('honitsu', [1, 3, 4, 5, 6, 6, 7, 8, chunRank, chunRank], 2, '数牌と中の両方を使う。'),
  yakuExample('tenhou', [1, 3, 4, 5, 6, 6, 7, 8, 9, 9], 2, '最初のツモで和了する。'),
]
export const yakuGuides = { 5: yakuGuide, 8: eightTileYakuGuide, 11: elevenTileYakuGuide } as const
const numberRanks = [1, 2, 3, 4, 5, 6, 7, 8, 9]
const ranksWithChun = [...numberRanks, chunRank]

export function makeWall(random = Math.random, includeChun = true): Tile[] {
  const ranks = includeChun ? ranksWithChun : numberRanks
  const wall = Array.from({ length: ranks.length * 4 }, (_, id) => ({ id, rank: ranks[Math.floor(id / 4)] }))
  for (let i = wall.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    const tile = wall[i]
    wall[i] = wall[j]
    wall[j] = tile
  }
  return wall
}

function sorted(tiles: Tile[]) {
  return [...tiles].sort((a, b) => a.rank - b.rank || a.id - b.id)
}

export function held(round: Round) {
  return round.drawn ? [...round.hand, round.drawn] : round.hand
}

function isMeld([a, b, c]: Tile[]) {
  return a.rank === c.rank || (c.rank <= 9 && a.rank + 1 === b.rank && b.rank + 1 === c.rank)
}

function* meldPartitions(tiles: Tile[]): Generator<Group[]> {
  if (tiles.length === 0) {
    yield []
    return
  }
  for (let j = 1; j < tiles.length - 1; j++) {
    for (let k = j + 1; k < tiles.length; k++) {
      const members = [tiles[0], tiles[j], tiles[k]]
      if (!isMeld(members)) continue
      const rest = tiles.filter((_, index) => index !== 0 && index !== j && index !== k)
      for (const melds of meldPartitions(rest)) {
        yield [{ kind: 'meld', tiles: members }, ...melds]
      }
    }
  }
}

function* winningGroups(tiles: Tile[], size: number): Generator<Win> {
  if (tiles.length !== size) return
  const ordered = sorted(tiles)
  for (let i = 0; i < ordered.length - 1; i++) {
    for (let j = i + 1; j < ordered.length && ordered[i].rank === ordered[j].rank; j++) {
      const rest = ordered.filter((_, index) => index !== i && index !== j)
      for (const melds of meldPartitions(rest)) {
        yield {
          pair: { kind: 'pair', tiles: [ordered[i], ordered[j]] },
          melds,
        }
      }
    }
  }
}

export function findWin(tiles: Tile[], size: HandSize = 5): Win | undefined {
  return winningGroups(tiles, size).next().value
}

function waitShape(win: Win, drawn: Tile): WaitShape | undefined {
  if (win.pair.tiles.includes(drawn)) return 'tanki'
  const meld = win.melds.find(group => group.tiles.includes(drawn))
  if (!meld) return
  const [low, high] = meld.tiles.filter(tile => tile !== drawn).map(tile => tile.rank)
  if (low === high) return 'shanpon'
  if (high - low === 2) return 'kanchan'
  if (low === 1 || high === 9) return 'penchan'
  return 'ryanmen'
}

export function classifyWinningWaits(hand: readonly Tile[], drawn: Tile, size: HandSize = 5): Map<WaitShape, Win> {
  const waits = new Map<WaitShape, Win>()
  for (const win of winningGroups([...hand, drawn], size)) {
    const shape = waitShape(win, drawn)
    if (shape && !waits.has(shape)) waits.set(shape, win)
  }
  return waits
}

export function findWaits(hand: readonly Tile[], includeChun: boolean, size: HandSize = 5): number[] {
  if (hand.length !== size - 1) return []
  const waits: number[] = []
  for (const rank of includeChun ? ranksWithChun : numberRanks) {
    if (hand.filter(tile => tile.rank === rank).length === 4) continue
    if (findWin([...hand, { id: -1, rank }], size)) waits.push(rank)
  }
  return waits
}

export function completedGroups(tiles: Tile[]): Map<string, Group> {
  const groups = new Map<string, Group>()
  const ordered = sorted(tiles)
  function add(kind: Group['kind'], members: Tile[]) {
    const key = kind + ':' + members.map(tile => tile.rank).join(',')
    groups.set(key, { kind, tiles: members })
  }
  for (let i = 0; i < ordered.length; i++) {
    const a = ordered[i]
    for (let j = i + 1; j < ordered.length; j++) {
      const b = ordered[j]
      if (a.rank === b.rank) add('pair', [a, b])
      for (let k = j + 1; k < ordered.length; k++) {
        const c = ordered[k]
        if (isMeld([a, b, c])) add('meld', [a, b, c])
      }
    }
  }
  return groups
}

export function scoreWin(win: Win, firstDraw: boolean, draw?: { hand: readonly Tile[]; drawn: Tile }): WinResult {
  const size = win.melds.length * 3 + 2
  const tiles = draw ? [...draw.hand, draw.drawn] : [...win.pair.tiles, ...win.melds.flatMap(meld => meld.tiles)]
  return bestScore(tiles, firstDraw, size, draw?.drawn) ?? scorePartition(win, firstDraw)
}

function bestScore(tiles: Tile[], firstDraw: boolean, size: number, drawn?: Tile) {
  let best: WinResult | undefined
  for (const win of winningGroups(tiles, size)) {
    const score = scorePartition(win, firstDraw, drawn)
    if (score.han === null) return score
    if (!best || score.han > (best.han ?? 0)) best = score
  }
  return best
}

function scorePartition(win: Win, firstDraw: boolean, drawn?: Tile): WinResult {
  const tiles = [...win.melds.flatMap(meld => meld.tiles), ...win.pair.tiles]
  const terminal = (tile: Tile) => tile.rank === 1 || tile.rank === 9
  const chinroutou = tiles.every(terminal)
  if (firstDraw || chinroutou) {
    const yaku = []
    if (firstDraw) yaku.push(yakuValues.tenhou[0])
    if (chinroutou) yaku.push(yakuValues.chinroutou[0])
    return { ...win, yaku, han: null, celebration: firstDraw ? 'tenhou' : 'chinroutou' }
  }

  const sequences = win.melds.filter(({ tiles: [a, , c] }) => a.rank !== c.rank)
  const chun = (tile: Tile) => tile.rank === chunRank
  const hasChun = tiles.some(chun)
  const outside = (includes: (tile: Tile) => boolean) => sequences.length > 0
    && [win.pair, ...win.melds].every(group => group.tiles.some(includes))
  const pinfu = drawn && sequences.length === win.melds.length
    && !win.pair.tiles.some(chun) && waitShape(win, drawn) === 'ryanmen'
  const sequenceStarts = sequences.map(sequence => sequence.tiles[0].rank)
  const iipeikou = new Set(sequenceStarts).size < sequenceStarts.length
  const ittsuu = [1, 4, 7].every(rank => sequenceStarts.includes(rank))
  const sanankou = win.melds.length - sequences.length >= 3
  const tanyao = tiles.every(tile => tile.rank >= 2 && tile.rank <= 8)
  const normalYaku = [
    [...yakuValues.tsumo, true],
    [...yakuValues.junchan, !hasChun && outside(terminal)],
    [...yakuValues.tanyao, tanyao],
    [...yakuValues.pinfu, pinfu],
    [...yakuValues.iipeikou, iipeikou],
    [...yakuValues.chun, win.melds.some(meld => meld.tiles.every(chun))],
    [...yakuValues.toitoi, sequences.length === 0],
    [...yakuValues.ittsuu, ittsuu],
    [...yakuValues.sanankou, sanankou],
    [...yakuValues.chanta, hasChun && outside(tile => terminal(tile) || chun(tile))],
    [...yakuValues.honroutou, hasChun && tiles.every(tile => terminal(tile) || chun(tile))],
    [...yakuValues.honitsu, hasChun && tiles.some(tile => tile.rank >= 1 && tile.rank <= 9)],
  ] as const
  const matched = normalYaku.filter(([, , applies]) => applies)
  const yaku = matched.map(([name]) => name)
  const han = matched.reduce<number>((total, [, value]) => total + value, 0)
  const celebration = classifyCelebration(han)
  return { ...win, yaku, han, celebration }
}

function draw(hand: Tile[], wall: Tile[], discards: Tile[], remainingDraws: number, includeChun: boolean, challenge?: boolean): Round {
  if (remainingDraws === 0) {
    return { hand, wall, discards, remainingDraws, includeChun, challenge, drawn: undefined, win: undefined, phase: 'draw' }
  }
  const [drawn, ...remaining] = wall
  const score = bestScore([...hand, drawn], discards.length === 0, hand.length + 1, drawn)
  const winCandidate = score && challenge && score.han !== null ? score : undefined
  const win = winCandidate ? undefined : score
  return { hand, drawn, wall: remaining, discards, win, winCandidate, challenge, includeChun, remainingDraws: remainingDraws - 1,
    phase: win ? 'won' : 'playing' }
}

function deal(wall: Tile[], size: HandSize, drawLimit: DrawLimit, challenge?: boolean) {
  const remaining = wall.slice(size - 1)
  const remainingDraws = drawLimit === 'all' ? remaining.length : Math.min(drawLimit, remaining.length)
  return draw(sorted(wall.slice(0, size - 1)), remaining, [], remainingDraws, wall.some(tile => tile.rank === chunRank), challenge)
}

export function startRound(wall = makeWall(), drawLimit?: DrawLimit, size: HandSize = 5) {
  return deal(wall, size, drawLimit ?? defaultDrawLimit)
}

export function startChallenge(drawLimit?: DrawLimit, random = Math.random, size: HandSize = 5) {
  return deal(makeWall(random), size, drawLimit ?? defaultDrawLimit, true)
}

export function acceptWin(round: Round): Round {
  if (round.phase !== 'playing' || !round.winCandidate) return round
  return { ...round, win: round.winCandidate, winCandidate: undefined, phase: 'won' }
}

export function discard(round: Round, id: number): Round {
  if (round.phase !== 'playing') return round
  const tiles = held(round)
  const tile = tiles.find(item => item.id === id)
  if (!tile) return round
  return draw(
    sorted(tiles.filter(item => item.id !== id)),
    round.wall,
    [...round.discards, tile],
    round.remainingDraws,
    round.includeChun,
    round.challenge,
  )
}
