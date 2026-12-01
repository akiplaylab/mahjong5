import test from 'node:test'
import assert from 'node:assert/strict'
import { completedGroups, discard, drawLimits, findWaits, findWin, held, makeWall, scoreWin, startRound } from '../src/game.ts'

const tiles = ranks => ranks.map((rank, id) => ({ id, rank }))

test('wall contains four copies of each rank with distinct identities and is shuffled', () => {
  const wall = makeWall(() => 0)
  assert.equal(wall.length, 36)
  assert.equal(new Set(wall.map(tile => tile.id)).size, 36)
  for (let rank = 1; rank <= 9; rank++) {
    assert.equal(wall.filter(tile => tile.rank === rank).length, 4)
  }
  assert.deepEqual(wall.map(tile => tile.id), [...Array.from({ length: 35 }, (_, i) => i + 1), 0])
  assert.equal(startRound(wall).wall.length, 31)
})

test('deals four sorted tiles and draws the next tile, then moves only the selected copy', () => {
  const wall = tiles([9, 4, 2, 4, 1, 8])
  const initial = startRound(wall)
  assert.deepEqual(initial.hand.map(tile => tile.id), [2, 1, 3, 0])
  assert.equal(initial.drawn, wall[4])
  assert.equal(discard(initial, 40), initial)
  const next = discard(initial, wall[3].id)
  assert.deepEqual(next.discards, [wall[3]])
  assert.deepEqual(next.hand.map(tile => tile.id), [4, 2, 1, 0])
  assert.equal(next.drawn, wall[5])
  assert.equal(wall.length, 6)
})

test('detects sequences and triplets, trying other pairs when the first candidate fails', () => {
  const sequence = findWin(tiles([4, 2, 4, 2, 2]))
  assert.deepEqual(sequence.pair.tiles.map(tile => tile.rank), [4, 4])
  assert.deepEqual(sequence.meld.tiles.map(tile => tile.rank), [2, 2, 2])
  assert.ok(findWin(tiles([9, 1, 9, 1, 9])))
  assert.ok(findWin(tiles([4, 2, 4, 1, 3])))
  assert.equal(findWin(tiles([1, 1, 2, 4, 5])), undefined)
  assert.equal(findWin(tiles([1, 1, 2, 3])), undefined)
  assert.equal(startRound(tiles([3, 2, 9, 9, 1])).phase, 'won')
})

test('a win on the last draw takes priority and ends the round', () => {
  const round = startRound(tiles([1, 2, 9, 9, 5, 3]))
  const won = discard(round, round.drawn.id)
  assert.equal(won.phase, 'won')
  assert.equal(won.wall.length, 0)
  assert.equal(discard(won, won.drawn.id), won)
})

test('the last nonwinning draw stays actionable and the next discard ends the round', () => {
  const round = startRound(tiles([1, 2, 5, 7, 9]))
  assert.equal(round.phase, 'playing')
  assert.equal(round.wall.length, 0)
  const ended = discard(round, round.drawn.id)
  assert.equal(ended.phase, 'draw')
  assert.equal(held(ended).length, 4)
  assert.deepEqual(ended.discards, [round.drawn])
  assert.equal(discard(ended, ended.hand[0].id), ended)
})

test('finds each wait shape in rank order with no duplicate ranks', () => {
  const cases = [
    [[6, 3, 2, 6], [1, 4]],
    [[2, 4, 6, 6], [3]],
    [[1, 2, 6, 6], [3]],
    [[1, 2, 3, 7], [7]],
    [[1, 1, 2, 2], [1, 2]],
    [[1, 2, 3, 4], [1, 4]],
    [[1, 1, 1, 2], [2, 3]],
    [[1, 1, 1, 1], []],
    [[1, 2, 5, 7], []],
  ]
  for (const [ranks, expected] of cases) {
    const hand = Object.freeze(tiles(ranks).map(Object.freeze))
    assert.deepEqual(findWaits(hand), expected, ranks.join(''))
  }
})

test('final discard can exhaust every wait without removing shape tenpai', () => {
  const wall = tiles([2, 3, 6, 9, 1, 1, 1, 1, 4, 4, 4, 4, 6])
  let round = startRound(wall, 10)
  while (round.remainingDraws > 0) round = discard(round, round.drawn.id)
  assert.equal(round.phase, 'playing')
  assert.deepEqual(findWaits(round.hand), [])
  round = discard(round, round.hand.find(tile => tile.rank === 9).id)
  assert.equal(round.phase, 'draw')
  assert.deepEqual(round.discards.map(tile => tile.rank), [1, 1, 1, 1, 4, 4, 4, 4, 9])
  assert.deepEqual(findWaits(round.hand), [1, 4])
})

test('the default is five draws and each selectable limit counts the automatic first draw', () => {
  const wall = makeWall(() => 0.5)
  assert.deepEqual(drawLimits, [5, 10, 15, 20, 32])
  assert.equal(startRound(wall).remainingDraws, 4)
  const nonwinningWall = tiles([1, 2, 5, 7, ...wall.slice(4).map(tile => tile.rank)])
  for (const limit of drawLimits) {
    let round = startRound(nonwinningWall, limit)
    for (let drawn = 1; drawn <= limit; drawn++) {
      assert.equal(round.phase, 'playing')
      assert.equal(round.remainingDraws, limit - drawn)
      assert.equal(round.drawn, nonwinningWall[3 + drawn])
      round = discard(round, round.drawn.id)
    }
    assert.equal(round.phase, 'draw')
    assert.deepEqual(round.wall, nonwinningWall.slice(4 + limit))
    assert.deepEqual(round.discards, nonwinningWall.slice(4, 4 + limit))
    assert.equal(held(round).length, 4)
  }
})

test('a win on the configured final draw takes priority with tiles still in the wall', () => {
  const wall = tiles([1, 2, 9, 9, 5, 6, 7, 8, 3, 4])
  let round = startRound(wall, 5)
  for (let i = 0; i < 4; i++) round = discard(round, round.drawn.id)
  assert.equal(round.phase, 'won')
  assert.equal(round.remainingDraws, 0)
  assert.deepEqual(round.wall, [wall[9]])
  assert.deepEqual(round.win.yaku, ['門前清自摸和', '純全帯么九'])
  assert.equal(round.win.han, 4)
})

test('scores one to four han, including menzen tsumo and stacked normal yaku', () => {
  const cases = [
    [[1, 2, 3, 4, 4], [], 1],
    [[2, 3, 4, 9, 9], [], 1],
    [[2, 3, 4, 6, 6], ['断么九'], 2],
    [[3, 3, 3, 9, 9], ['対々和'], 3],
    [[3, 3, 3, 7, 7], ['断么九', '対々和'], 4],
    [[1, 2, 3, 9, 9], ['純全帯么九'], 4],
    [[7, 8, 9, 1, 1], ['純全帯么九'], 4],
    [[2, 3, 4, 4, 4], ['断么九'], 2],
    [[1, 1, 2, 2, 2], ['対々和'], 3],
    [[1, 1, 1, 9, 9], ['清老頭'], null],
  ]
  for (const [ranks, yaku, han] of cases) {
    const result = scoreWin(findWin(tiles(ranks)), false)
    assert.deepEqual(result.yaku, han === null ? yaku : ['門前清自摸和', ...yaku], ranks.join(''))
    assert.equal(result.han, han)
    assert.equal(result.celebration, han ?? 'chinroutou')
  }
})

test('the automatic first draw alone qualifies for tenhou at every draw limit', () => {
  for (const limit of drawLimits) {
    const first = startRound(tiles([3, 3, 3, 7, 7]), limit)
    assert.deepEqual(first.win.yaku, ['天和'])
    assert.equal(first.win.han, null)
    assert.equal(first.win.celebration, 'tenhou')

    const later = startRound(tiles([3, 3, 3, 7, 1, 7]), limit)
    assert.deepEqual(discard(later, later.drawn.id).win.yaku, ['門前清自摸和', '断么九', '対々和'])

    const double = startRound(tiles([9, 9, 9, 1, 1]), limit)
    assert.deepEqual(double.win.yaku, ['天和', '清老頭'])
    assert.equal(double.win.han, null)
    assert.equal(double.win.celebration, 'tenhou')
  }
})

test('recognizes overlapping groups and keeps their keys stable across equivalent copies', () => {
  const first = completedGroups(tiles([1, 2, 3, 3, 4]))
  assert.deepEqual([...first.keys()].sort(), ['meld:1,2,3', 'meld:2,3,4', 'pair:3,3'])
  const replaced = tiles([1, 2, 3, 3, 4]).map(tile => ({ ...tile, id: tile.id + 10 }))
  assert.deepEqual([...completedGroups(replaced).keys()], [...first.keys()])
})
