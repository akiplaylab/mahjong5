export type Tile = { id: number; rank: number }
export type Group = { kind: 'pair' | 'meld'; tiles: Tile[] }
export type Win = { pair: Group; meld: Group }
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
export const challengeGoals = {
  mangan: '満貫以上', haneman: '跳満以上', baiman: '倍満以上', yakuman: '役満',
} as const
export type ChallengeGoal = keyof typeof challengeGoals
export type ChallengeSelection = {
  wallMode: 'random'
  goal: ChallengeGoal | 'random'
}

const challengeThresholds = { mangan: 4, haneman: 6, baiman: 8 }

export function meetsChallengeGoal(goal: ChallengeGoal, win: Pick<WinResult, 'han'>) {
  return win.han === null || (goal !== 'yakuman' && win.han >= challengeThresholds[goal])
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
  goal?: ChallengeGoal
  phase: 'playing' | 'won' | 'draw'
}

export const defaultDrawLimit = 5
export const drawLimits = [5, 10, 15, 20, 'all'] as const
export type DrawLimit = typeof drawLimits[number]
export const chunRank = 37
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

function* winningGroups(tiles: Tile[]): Generator<Win> {
  if (tiles.length !== 5) return
  const ordered = sorted(tiles)
  for (let i = 0; i < ordered.length - 1; i++) {
    for (let j = i + 1; j < ordered.length && ordered[i].rank === ordered[j].rank; j++) {
      const rest = ordered.filter((_, index) => index !== i && index !== j)
      if (isMeld(rest)) {
        yield {
          pair: { kind: 'pair', tiles: [ordered[i], ordered[j]] },
          meld: { kind: 'meld', tiles: rest },
        }
      }
    }
  }
}

export function findWin(tiles: Tile[]): Win | undefined {
  return winningGroups(tiles).next().value
}

export function classifyWinningWaits(hand: readonly Tile[], drawn: Tile): Map<WaitShape, Win> {
  const waits = new Map<WaitShape, Win>()
  for (const win of winningGroups([...hand, drawn])) {
    let shape: WaitShape
    if (win.pair.tiles.includes(drawn)) {
      shape = 'tanki'
    } else {
      const [low, high] = win.meld.tiles.filter(tile => tile !== drawn).map(tile => tile.rank)
      if (low === high) shape = 'shanpon'
      else if (high - low === 2) shape = 'kanchan'
      else if (low === 1 || high === 9) shape = 'penchan'
      else shape = 'ryanmen'
    }
    if (!waits.has(shape)) waits.set(shape, win)
  }
  return waits
}

export function findWaits(hand: readonly Tile[], includeChun: boolean): number[] {
  if (hand.length !== 4) return []
  const waits: number[] = []
  for (const rank of includeChun ? ranksWithChun : numberRanks) {
    if (hand.filter(tile => tile.rank === rank).length === 4) continue
    if (findWin([...hand, { id: -1, rank }])) waits.push(rank)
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
  const tiles = [...win.meld.tiles, ...win.pair.tiles]
  const terminal = (tile: Tile) => tile.rank === 1 || tile.rank === 9
  const chinroutou = tiles.every(terminal)
  if (firstDraw || chinroutou) {
    const yaku = []
    if (firstDraw) yaku.push('天和')
    if (chinroutou) yaku.push('清老頭')
    return { ...win, yaku, han: null, celebration: firstDraw ? 'tenhou' : 'chinroutou' }
  }

  const ryanmen = draw && classifyWinningWaits(draw.hand, draw.drawn).get('ryanmen')
  const pinfu = ryanmen && ryanmen.pair.tiles.every(tile => tile.rank >= 1 && tile.rank <= 9)
  if (pinfu) win = ryanmen

  const triplet = win.meld.tiles.every(tile => tile.rank === win.meld.tiles[0].rank)
  const chun = (tile: Tile) => tile.rank === chunRank
  const hasChun = tiles.some(chun)
  const terminalSequence = !triplet && win.meld.tiles.some(terminal)
  const tanyao = tiles.every(tile => tile.rank >= 2 && tile.rank <= 8)
  const normalYaku = [
    [menzenTsumo, 1, true],
    ['純全帯么九', 3, terminalSequence && win.pair.tiles.every(terminal)],
    ['断么九', 1, tanyao],
    ['平和', 1, pinfu],
    ['中', 1, win.meld.tiles.every(chun)],
    ['対々和', 2, triplet],
    ['混全帯么九', 2, terminalSequence && win.pair.tiles.every(chun)],
    ['混老頭', 2, hasChun && tiles.every(tile => terminal(tile) || chun(tile))],
    ['混一色', 3, hasChun && tiles.some(tile => tile.rank >= 1 && tile.rank <= 9)],
  ] as const
  const matched = normalYaku.filter(([, , applies]) => applies)
  const yaku = matched.map(([name]) => name)
  const han = matched.reduce<number>((total, [, value]) => total + value, 0)
  const celebration = classifyCelebration(han)
  return { ...win, yaku, han, celebration }
}

function draw(hand: Tile[], wall: Tile[], discards: Tile[], remainingDraws: number, includeChun: boolean, goal?: ChallengeGoal): Round {
  if (remainingDraws === 0) {
    return { hand, wall, discards, remainingDraws, includeChun, goal, drawn: undefined, win: undefined, phase: 'draw' }
  }
  const [drawn, ...remaining] = wall
  const groups = findWin([...hand, drawn])
  const score = groups && scoreWin(groups, discards.length === 0, { hand, drawn })
  const winCandidate = score && goal && !meetsChallengeGoal(goal, score) ? score : undefined
  const win = winCandidate ? undefined : score
  return { hand, drawn, wall: remaining, discards, win, winCandidate, goal, includeChun, remainingDraws: remainingDraws - 1,
    phase: win ? 'won' : 'playing' }
}

function deal(wall: Tile[], drawLimit: DrawLimit, goal?: ChallengeGoal) {
  const remaining = wall.slice(4)
  const remainingDraws = drawLimit === 'all' ? remaining.length : Math.min(drawLimit, remaining.length)
  return draw(sorted(wall.slice(0, 4)), remaining, [], remainingDraws, wall.some(tile => tile.rank === chunRank), goal)
}

export function startRound(wall = makeWall(), drawLimit: DrawLimit = defaultDrawLimit) {
  return deal(wall, drawLimit)
}

function makeChallengeWall(random: () => number) {
  let wall: Tile[]
  do { wall = makeWall(random) } while (findWin(wall.slice(0, 5)))
  return wall
}

const challengeWallGenerators = { random: makeChallengeWall }
const goals = Object.keys(challengeGoals) as ChallengeGoal[]

export function startChallenge(selection: ChallengeSelection, drawLimit: DrawLimit = defaultDrawLimit, random = Math.random) {
  const goal = selection.goal === 'random' ? goals[Math.floor(random() * goals.length)] : selection.goal
  return deal(challengeWallGenerators[selection.wallMode](random), drawLimit, goal)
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
    round.goal,
  )
}
