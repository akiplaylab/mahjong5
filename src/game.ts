export type Tile = { id: number; rank: number }
export type Group = { kind: 'pair' | 'meld'; tiles: Tile[] }
export type Win = { pair: Group; meld: Group }
type Han = 1 | 2 | 3 | 4
export const menzenTsumo = '門前清自摸和'
export type WinResult = Win & {
  yaku: string[]
  han: Han | null
  celebration: Han | 'chinroutou' | 'tenhou'
}
export type Round = {
  wall: Tile[]
  includeChun: boolean
  remainingDraws: number
  hand: Tile[]
  drawn: Tile | undefined
  discards: Tile[]
  win: WinResult | undefined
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

export function findWin(tiles: Tile[]): Win | undefined {
  if (tiles.length !== 5) return
  const ordered = sorted(tiles)
  for (let i = 0; i < ordered.length - 1; i++) {
    if (ordered[i].rank !== ordered[i + 1].rank) continue
    const rest = ordered.filter((_, index) => index !== i && index !== i + 1)
    if (isMeld(rest)) {
      return {
        pair: { kind: 'pair', tiles: ordered.slice(i, i + 2) },
        meld: { kind: 'meld', tiles: rest },
      }
    }
  }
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

export function scoreWin(win: Win, firstDraw: boolean): WinResult {
  const tiles = [...win.meld.tiles, ...win.pair.tiles]
  const terminal = (tile: Tile) => tile.rank === 1 || tile.rank === 9
  const chinroutou = tiles.every(terminal)
  if (firstDraw || chinroutou) {
    const yaku = []
    if (firstDraw) yaku.push('天和')
    if (chinroutou) yaku.push('清老頭')
    return { ...win, yaku, han: null, celebration: firstDraw ? 'tenhou' : 'chinroutou' }
  }

  const triplet = win.meld.tiles.every(tile => tile.rank === win.meld.tiles[0].rank)
  const tanyao = tiles.every(tile => tile.rank >= 2 && tile.rank <= 8)
  const junchan = !triplet && win.meld.tiles.some(terminal) && win.pair.tiles.every(terminal)
  const yaku = [menzenTsumo]
  if (junchan) yaku.push('純全帯么九')
  if (tanyao) yaku.push('断么九')
  if (triplet) yaku.push('対々和')
  const han = junchan || (triplet && tanyao) ? 4 : triplet ? 3 : tanyao ? 2 : 1
  return { ...win, yaku, han, celebration: han }
}

function draw(hand: Tile[], wall: Tile[], discards: Tile[], remainingDraws: number, includeChun: boolean): Round {
  if (remainingDraws === 0) {
    return { hand, wall, discards, remainingDraws, includeChun, drawn: undefined, win: undefined, phase: 'draw' }
  }
  const [drawn, ...remaining] = wall
  const groups = findWin([...hand, drawn])
  const win = groups && scoreWin(groups, discards.length === 0)
  return { hand, drawn, wall: remaining, discards, win, includeChun, remainingDraws: remainingDraws - 1,
    phase: win ? 'won' : 'playing' }
}

export function startRound(wall = makeWall(), drawLimit: DrawLimit = defaultDrawLimit) {
  const remaining = wall.slice(4)
  const remainingDraws = drawLimit === 'all' ? remaining.length : Math.min(drawLimit, remaining.length)
  return draw(sorted(wall.slice(0, 4)), remaining, [], remainingDraws, wall.some(tile => tile.rank === chunRank))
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
  )
}
