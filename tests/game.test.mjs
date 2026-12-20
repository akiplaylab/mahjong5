import test from 'node:test'
import { selectWinProfile } from '../src/celebration.ts'
import assert from 'node:assert/strict'
import { classifyCelebration, classifyWinningWaits, limitNames, chunRank, completedGroups, discard, drawLimits, findWaits, findWin, held, makeWall, scoreWin, startRound } from '../src/game.ts'
import { acceptWin, eightTileYakuGuide, elevenTileYakuGuide, meetsChallengeGoal, startChallenge, yakuGuide } from '../src/game.ts'

test('the yaku guide examples match every scored yaku and the total han', () => {
  const expected = [
    ['門前清自摸和', 1, 1], ['断么九', 1, 2], ['平和', 1, 2], ['中', 1, 7],
    ['対々和', 2, 3], ['混全帯么九', 2, 6], ['混老頭', 2, 8],
    ['純全帯么九', 3, 4], ['混一色', 3, 4], ['清老頭', null, null], ['天和', null, null],
  ]
  assert.deepEqual(yakuGuide.map(({ name, han }) => [name, han]), expected.map(([name, han]) => [name, han]))
  for (const [index, { name, han, hand, drawn, also, firstDraw }] of yakuGuide.entries()) {
    assert.equal(firstDraw, name === '天和')
    const tiles = hand.map((rank, id) => ({ rank, id }))
    const draw = { hand: tiles, drawn: { id: 4, rank: drawn } }
    const win = findWin([...tiles, draw.drawn])
    assert.ok(win, name)
    const score = scoreWin(win, firstDraw, draw)
    const names = new Set([name, ...also])
    if (han !== null) names.add('門前清自摸和')
    assert.deepEqual(new Set(score.yaku), names, name)
    assert.equal(score.han, expected[index][2], name)
  }
  const pinfu = yakuGuide.find(entry => entry.name === '平和')
  assert.deepEqual([...pinfu.hand, pinfu.drawn], [1, 1, 4, 5, 6])
  assert.deepEqual(findWaits(pinfu.hand.map((rank, id) => ({ rank, id })), true), [3, 6])
})

function challengeRandom(...deals) {
  const samples = deals.flatMap(deal => {
    const ids = [...deal, ...Array.from({ length: 40 }, (_, id) => id).filter(id => !deal.includes(id))]
    const swaps = []
    for (let index = ids.length - 1; index > 0; index--) {
      const id = ids[index]
      swaps.push((id + .5) / (index + 1))
      const moved = ids.indexOf(index)
      if (moved < index) ids[moved] = id
    }
    return swaps
  })
  return () => {
    assert.ok(samples.length, 'unexpected random draw')
    return samples.shift()
  }
}

test('checks each challenge threshold and yakuman', () => {
  for (const [goal, expected] of Object.entries({
    win: [1, 2, 3, 4, 5, 6, 7, 8, 9],
    twoHan: [2, 3, 4, 5, 6, 7, 8, 9],
    threeHan: [3, 4, 5, 6, 7, 8, 9],
    mangan: [4, 5, 6, 7, 8, 9],
    haneman: [6, 7, 8, 9],
    baiman: [8, 9],
    yakuman: [],
  })) {
    assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8, 9].filter(han => meetsChallengeGoal(goal, { han })), expected)
    assert.equal(meetsChallengeGoal(goal, { han: null }), true)
  }
})

test('accepts opening yakuman for every goal with the same single shuffle as normal play', () => {
  for (const [tiles, yaku] of [
    [[4, 8, 12, 16, 17], ['天和']],
    [[0, 1, 2, 32, 33], ['天和', '清老頭']],
  ]) {
    const normal = startRound(makeWall(challengeRandom(tiles)), 5)
    assert.equal(normal.phase, 'won')
    assert.deepEqual(normal.win.yaku, yaku)
    for (const goal of ['win', 'twoHan', 'threeHan', 'mangan', 'haneman', 'baiman', 'yakuman']) {
      const round = startChallenge(goal, 5, challengeRandom(tiles))
      assert.deepEqual(round, { ...normal, goal })
      assert.equal(round.win.han, null)
      assert.equal(round.winCandidate, undefined)
    }
  }
})

test('can accept a low-scoring win once, or discard and clear the candidate on the next draw', () => {
  const round = startChallenge('mangan', 5,
    challengeRandom([4, 8, 12, 16, 20, 17, 24]))
  const candidate = discard(round, 20)
  assert.equal(candidate.phase, 'playing')
  assert.equal(candidate.win, undefined)
  assert.equal(candidate.winCandidate.han, 2)
  const won = acceptWin(candidate)
  assert.equal(won.phase, 'won')
  assert.equal(won.win, candidate.winCandidate)
  assert.equal(won.winCandidate, undefined)
  assert.equal(acceptWin(won), won)
  const continued = discard(candidate, 17)
  assert.equal(continued.drawn.id, 24)
  assert.equal(continued.winCandidate, undefined)
  assert.equal(acceptWin(continued), continued)
})

test('allows either choice on the final draw and automatically confirms a qualifying win', () => {
  let round = startChallenge('yakuman', 5,
    challengeRandom([4, 8, 12, 16, 20, 24, 28, 32, 17]))
  for (const id of [20, 24, 28, 32]) round = discard(round, id)
  assert.equal(round.remainingDraws, 0)
  assert.equal(acceptWin(round).phase, 'won')
  const drawn = discard(round, 17)
  assert.equal(drawn.phase, 'draw')
  assert.equal(drawn.wall, round.wall)
  assert.deepEqual(findWaits(drawn.hand, drawn.includeChun), [2, 5])

  for (const [goal, deal, han] of [
    ['win', [0, 4, 8, 16, 20, 17], 1],
    ['twoHan', [4, 8, 12, 16, 20, 17], 2],
    ['mangan', [0, 1, 4, 8, 20, 2], 5],
    ['yakuman', [0, 1, 2, 32, 20, 33], null],
  ]) {
    const opening = startChallenge(goal, 5, challengeRandom(deal))
    const won = discard(opening, 20)
    assert.equal(won.phase, 'won')
    assert.equal(won.win.han, han)
    assert.equal(won.winCandidate, undefined)
  }
})

test('classifies every supported han total and handles unsupported totals', () => {
  const expected = [1, 2, 3, 'mangan', 'mangan', 'haneman', 'haneman', 'baiman',
    'baiman', 'baiman', 'sanbaiman', 'sanbaiman']
  assert.deepEqual(expected.map((_, index) => classifyCelebration(index + 1)), expected)
  assert.deepEqual(Object.values(limitNames), ['満貫', '跳満', '倍満', '三倍満'])
  for (const han of [0, -1, 1.5, 13, Infinity, NaN]) assert.equal(classifyCelebration(han), 4)
})

test('selects distinct shared celebration profiles and combines both yakuman effects', () => {
  const get = (celebration, ...yaku) => selectWinProfile({ celebration, yaku })
  const stages = [1, 2, 3, 4, 'mangan', 'haneman', 'baiman', 'sanbaiman']
  const profiles = stages.map(stage => get(stage))
  assert.deepEqual(profiles.map(profile => profile.stage), stages)
  assert.deepEqual(profiles.map(profile => profile.cue),
    ['win', 'win1', 'win2', 'win3', 'mangan', 'haneman', 'baiman', 'sanbaiman'])
  assert.deepEqual(profiles.map(profile => profile.count), [12, 12, 12, 12, 16, 20, 26, 32])
  assert.deepEqual(get(13), get(4))
  for (const stage of [...stages, 'tenhou', 'chinroutou']) {
    const profile = get(stage)
    assert.ok(profile.visualDelay < profile.soundDelay)
    assert.ok(profile.soundDelay < profile.visualDelay + profile.particleDelay / 1000)
    assert.ok(profile.soundAttack >= .08 && profile.soundAttack <= .15)
    assert.ok(profile.soundPeak > 0 && profile.soundPeak <= .25)
  }

  const tenhou = get('tenhou', '天和')
  const chinroutou = get('chinroutou', '清老頭')
  const double = get('tenhou', '天和', '清老頭')
  assert.notEqual(tenhou.symbols[0], chinroutou.symbols[0])
  assert.ok(tenhou.rise < 0 && chinroutou.rise > 0)
  assert.equal(double.stage, 'double-yakuman')
  assert.equal(double.cue, tenhou.cue)
  assert.equal(double.accentCue, 'yakumanGold')
  assert.equal(double.rise, tenhou.rise)
  assert.equal(double.rays, chinroutou.rays)
  assert.deepEqual(double.palette.slice(2), tenhou.palette)
  assert.equal(double.count, 44)
  assert.deepEqual(get('tenhou', '天和'), tenhou)
})

const tiles = ranks => ranks.map((rank, id) => ({ id, rank }))

test('scores pinfu from the actual winning tile and all legal wait interpretations', () => {
  const chun = chunRank
  const cases = [
    [[5, 5, 6, 7], 8, ['ryanmen'], ['断么九', '平和'], 3],
    [[5, 5, 6, 8], 7, ['kanchan'], ['断么九'], 2],
    [[1, 2, 5, 5], 3, ['penchan'], [], 1],
    [[5, 5, 8, 9], 7, ['penchan'], [], 1],
    [[5, 6, 7, 8], 8, ['tanki'], ['断么九'], 2],
    [[5, 6, 7, 8], 5, ['tanki'], ['断么九'], 2],
    [[3, 3, 5, 5], 3, ['shanpon'], ['断么九', '対々和'], 4],
    [[6, 7, chun, chun], 8, ['ryanmen'], ['混一色'], 4],
    [[2, 3, 9, 9], 1, ['ryanmen'], ['純全帯么九', '平和'], 5],
    [[1, 1, 7, 8], 9, ['ryanmen'], ['純全帯么九', '平和'], 5],
    [[1, 2, 9, 9], 3, ['penchan'], ['純全帯么九'], 4],
    [[2, 3, 4, 4], 4, ['ryanmen', 'tanki'], ['断么九', '平和'], 3],
    [[1, 1, 1, 2], 3, ['penchan'], ['純全帯么九'], 4],
    [[2, 3, 4, 4], 3, [], [], null],
  ]
  for (const [ranks, rank, shapes, yaku, han] of cases) {
    const [drawn, ...hand] = tiles([rank, ...ranks])
    for (const winningId of [-1, 10]) {
      drawn.id = winningId
      const draw = { hand: [...hand].reverse(), drawn }
      const groups = findWin([...draw.hand, drawn])
      assert.deepEqual([...classifyWinningWaits(draw.hand, drawn).keys()].sort(), shapes)
      if (han === null) {
        assert.equal(groups, undefined)
        continue
      }
      const result = scoreWin(groups, false, draw)
      assert.deepEqual(result.yaku, ['門前清自摸和', ...yaku])
      assert.equal(result.han, han)
      assert.equal(result.celebration, han >= 4 ? 'mangan' : han)
      if (yaku.includes('平和')) assert.ok(result.melds[0].tiles.includes(drawn))
    }
  }
})

test('a pinfu-shaped first draw still scores only tenhou', () => {
  const { win } = startRound(tiles([2, 3, 9, 9, 1]))
  assert.deepEqual(win.yaku, ['天和'])
  assert.equal(win.han, null)
})

test('deals, discards and draws into a mangan pinfu win in both wall configurations', () => {
  for (const includeChun of [false, true]) {
    const wall = makeWall(() => .999, includeChun)
    const openingIds = [4, 8, 32, 33, 16, 0]
    const initial = startRound([...openingIds.map(id => wall[id]), ...wall.filter(tile => !openingIds.includes(tile.id))])
    assert.equal(initial.phase, 'playing')
    const won = discard(initial, initial.drawn.id)
    assert.equal(won.includeChun, includeChun)
    assert.equal(won.phase, 'won')
    assert.deepEqual(won.win.yaku, ['門前清自摸和', '純全帯么九', '平和'])
    assert.equal(won.win.han, 5)
    assert.equal(won.win.celebration, 'mangan')
  }
})

test('wall contains four copies of each rank with distinct identities and is shuffled', () => {
  for (const includeChun of [false, true]) {
    const wall = makeWall(() => 0, includeChun)
    const size = includeChun ? 40 : 36
    assert.equal(wall.length, size)
    for (let rank = 1; rank <= 9; rank++) {
      assert.equal(wall.filter(tile => tile.rank === rank).length, 4)
    }
    assert.equal(wall.filter(tile => tile.rank === chunRank).length, includeChun ? 4 : 0)
    assert.deepEqual(wall.map(tile => tile.id), [...Array.from({ length: size - 1 }, (_, i) => i + 1), 0])
    assert.equal(startRound(wall).wall.length, size - 5)
  }
  assert.equal(makeWall().length, 40)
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
  assert.deepEqual(sequence.melds[0].tiles.map(tile => tile.rank), [2, 2, 2])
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
    assert.deepEqual(findWaits(hand, false), expected, ranks.join(''))
  }
})

test('final discard can exhaust every wait without removing shape tenpai', () => {
  const wall = tiles([2, 3, 6, 9, 1, 1, 1, 1, 4, 4, 4, 4, 6])
  let round = startRound(wall, 10)
  while (round.remainingDraws > 0) round = discard(round, round.drawn.id)
  assert.equal(round.phase, 'playing')
  assert.deepEqual(findWaits(round.hand, round.includeChun), [])
  round = discard(round, round.hand.find(tile => tile.rank === 9).id)
  assert.equal(round.phase, 'draw')
  assert.deepEqual(round.discards.map(tile => tile.rank), [1, 1, 1, 1, 4, 4, 4, 4, 9])
  assert.deepEqual(findWaits(round.hand, round.includeChun), [1, 4])
})

test('the default is five draws and each selectable limit counts the automatic first draw', () => {
  assert.deepEqual(drawLimits, [5, 10, 15, 20, 'all'])
  for (const includeChun of [false, true]) {
    const wall = makeWall(() => .999, includeChun)
    const dealtIds = [0, 4, 16, 24]
    const nonwinningWall = [...dealtIds.map(id => wall[id]), ...wall.filter(tile => !dealtIds.includes(tile.id))]
    assert.equal(startRound(nonwinningWall).remainingDraws, 4)
    for (const limit of drawLimits) {
      const draws = limit === 'all' ? (includeChun ? 36 : 32) : limit
      let round = startRound(nonwinningWall, limit)
      for (let drawn = 1; drawn <= draws; drawn++) {
        assert.equal(round.phase, 'playing')
        assert.equal(round.remainingDraws, draws - drawn)
        assert.equal(round.drawn, nonwinningWall[3 + drawn])
        round = discard(round, round.drawn.id)
      }
      assert.equal(round.phase, 'draw')
      assert.equal(round.includeChun, includeChun)
      assert.deepEqual(round.wall, nonwinningWall.slice(4 + draws))
      assert.deepEqual(round.discards, nonwinningWall.slice(4, 4 + draws))
      assert.equal(held(round).length, 4)
    }
  }
})

test('chun completes pairs and triplets without extending a number sequence', () => {
  const chun = chunRank
  assert.equal(findWin(tiles([2, 2, 8, 9, chun])), undefined)
  assert.equal(completedGroups(tiles([8, 9, chun])).size, 0)
  assert.deepEqual([...completedGroups(tiles([chun, chun, chun])).values()].map(group => group.kind), ['pair', 'meld'])
  assert.deepEqual(findWaits(tiles([2, 3, 4, chun]), true), [chun])
  assert.deepEqual(findWaits(tiles([1, 1, chun, chun]), true), [1, chun])
  assert.deepEqual(findWaits(tiles([chun, chun, chun, chun]), true), [])
  assert.deepEqual(findWaits(tiles([2, 3, 4, chun]), false), [])
  const round = startRound(tiles([2, 3, 4, chun, 8, chun]), 'all')
  const won = discard(round, round.drawn.id)
  assert.equal(won.phase, 'won')
  assert.equal(won.wall.length, 0)
  assert.deepEqual(won.win.yaku, ['門前清自摸和', '混一色'])
  assert.equal(won.win.han, 4)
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
    [[2, 3, 4, 5, 5], ['断么九'], 2],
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
    assert.equal(result.celebration, han === null ? 'chinroutou' : han === 4 ? 'mangan' : han)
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

test('scores each red dragon yaku and selects its celebration', () => {
  const chun = chunRank
  const cases = [
    [[2, 3, 4, chun, chun], ['混一色'], 4],
    [[1, 2, 3, chun, chun], ['混全帯么九', '混一色'], 6],
    [[7, 8, 9, chun, chun], ['混全帯么九', '混一色'], 6],
    [[2, 2, 2, chun, chun], ['対々和', '混一色'], 6],
    [[5, 5, chun, chun, chun], ['中', '対々和', '混一色'], 7],
    [[1, 1, 1, chun, chun], ['対々和', '混老頭', '混一色'], 8],
    [[1, 1, chun, chun, chun], ['中', '対々和', '混老頭', '混一色'], 9],
  ]
  for (const [ranks, yaku, han] of cases) {
    const result = scoreWin(findWin(tiles(ranks)), false)
    assert.deepEqual(result.yaku, ['門前清自摸和', ...yaku], ranks.join(','))
    assert.equal(result.han, han, ranks.join(','))
    assert.equal(result.celebration, { 4: 'mangan', 6: 'haneman', 7: 'haneman', 8: 'baiman', 9: 'baiman' }[han], ranks.join(','))
  }

  const first = startRound(tiles([1, 1, chun, chun, chun]))
  assert.deepEqual(first.win.yaku, ['天和'])
  assert.equal(first.win.han, null)
  assert.equal(first.win.celebration, 'tenhou')
})

test('recognizes overlapping groups and keeps their keys stable across equivalent copies', () => {
  const first = completedGroups(tiles([1, 2, 3, 3, 4]))
  assert.deepEqual([...first.keys()].sort(), ['meld:1,2,3', 'meld:2,3,4', 'pair:3,3'])
  const replaced = tiles([1, 2, 3, 3, 4]).map(tile => ({ ...tile, id: tile.id + 10 }))
  assert.deepEqual([...completedGroups(replaced).keys()], [...first.keys()])
})
test('eight-tile rounds deal seven and exhaust the configured draws including the automatic draw', () => {
  const wall = makeWall(() => 0)
  const openingIds = [0, 1, 2, 3, 12, 13, 14]
  const ordered = [...openingIds, ...wall.map(tile => tile.id).filter(id => !openingIds.includes(id))]
    .map(id => wall.find(tile => tile.id === id))
  for (const [limit, draws] of [[undefined, 5], [5, 5], [10, 10], ['all', 33]]) {
    let round = startRound(ordered, limit, 8)
    assert.deepEqual(round.hand, ordered.slice(0, 7))
    for (let i = 0; i < draws; i++) {
      assert.equal(round.phase, 'playing')
      assert.equal(round.remainingDraws, draws - i - 1)
      assert.equal(round.drawn, ordered[7 + i])
      round = discard(round, round.drawn.id)
    }
    assert.equal(round.phase, 'draw')
    assert.equal(round.drawn, undefined)
    assert.equal(round.hand.length, 7)
    assert.deepEqual(round.discards, ordered.slice(7, 7 + draws))
    assert.equal(round.wall.length, 33 - draws)
  }
})

test('eight tiles win on the opening draw or automatically after discarding into a winning draw', () => {
  const opening = [1, 1, 2, 3, 4, 5, 6]
  const round = startRound(tiles([...opening, 7]), 5, 8)
  assert.deepEqual(round.win.yaku, ['天和'])
  assert.equal(round.win.melds.length, 2)
  const playing = startRound(tiles([...opening.slice(0, 6), 9, 6, 7]), 5, 8)
  const won = discard(playing, playing.hand.at(-1).id)
  assert.equal(won.phase, 'won')
  assert.deepEqual(won.win.yaku, ['門前清自摸和', '平和'])
  assert.deepEqual(won.discards.map(tile => tile.rank), [9])
  const draw = startRound(tiles([...opening, 9]), 'all', 8)
  const ended = discard(draw, draw.drawn.id)
  assert.equal(ended.phase, 'draw')
  assert.deepEqual(findWaits(ended.hand, true, 8), [1, 4, 7])
  assert.ok(findWin(tiles([1, 1, 1, 1, 1, 2, 3, 4]), 8))
  assert.ok(!findWaits(tiles([1, 1, 1, 1, 2, 3, 4]), true, 8).includes(1))
})

test('eight-tile examples match their yaku and show legal hands', () => {
  for (const { name, han, hand, drawn, also, firstDraw } of eightTileYakuGuide) {
    const all = tiles([...hand, drawn])
    for (const rank of new Set([...hand, drawn])) {
      assert.ok(all.filter(tile => tile.rank === rank).length <= 4, name)
    }
    const draw = { hand: all.slice(0, -1), drawn: all.at(-1) }
    const win = findWin(all, 8)
    assert.ok(win, name)
    const score = scoreWin(win, firstDraw, draw)
    assert.equal(score.han === null, han === null, name)
    assert.deepEqual(new Set(score.yaku), new Set(han === null ? [name] : ['門前清自摸和', name, ...also]), name)
  }
})

test('eight-tile scoring picks the best partition and only uses its actual winning wait', () => {
  const score = (ranks, drawn) => {
    const hand = tiles(ranks)
    const tile = { id: hand.length, rank: drawn }
    const win = findWin([...hand, tile], 8)
    assert.ok(win)
    return scoreWin(win, false, { hand, drawn: tile })
  }
  const ambiguous = score([1, 2, 2, 3, 3, 4, 4], 1)
  assert.equal(ambiguous.pair.tiles[0].rank, 4)
  assert.equal(ambiguous.han, 3)
  assert.deepEqual(ambiguous.yaku, ['門前清自摸和', '平和', '一盃口'])
  assert.deepEqual([...classifyWinningWaits(tiles([1, 2, 2, 3, 3, 4, 4]), { id: 7, rank: 1 }, 8).keys()].sort(),
    ['ryanmen', 'tanki'])
  assert.deepEqual(score([1, 1, 2, 2, 2, 4, 5], 6).yaku, ['門前清自摸和'])
  assert.deepEqual(score([1, 1, 2, 3, 4, 6, 7], 5).yaku, ['門前清自摸和', '平和'])
  assert.deepEqual(score([1, 2, 4, 5, 6, 9, 9], 3).yaku, ['門前清自摸和'])
  assert.deepEqual(score([1, 2, 4, 5, 6, chunRank, chunRank], 3).yaku, ['門前清自摸和', '混一色'])
  assert.deepEqual(score([2, 3, 4, 5, 7, 8, 8], 6).yaku, ['門前清自摸和', '断么九'])
})

test('eleven-tile rounds deal ten and exhaust every selectable draw limit', () => {
  const opening = [0, 1, 2, 3, 12, 13, 14, 15, 24, 25]
  const wall = makeWall(challengeRandom(opening))
  for (const [limit, draws] of [[undefined, 5], [5, 5], [10, 10], [15, 15], [20, 20], ['all', 30]]) {
    let round = startRound(wall, limit, 11)
    assert.deepEqual(round.hand, wall.slice(0, 10))
    for (let i = 0; i < draws; i++) {
      assert.equal(round.phase, 'playing')
      assert.equal(round.remainingDraws, draws - i - 1)
      assert.equal(round.drawn, wall[10 + i])
      round = discard(round, round.drawn.id)
    }
    assert.equal(round.phase, 'draw')
    assert.equal(round.hand.length, 10)
    assert.equal(round.drawn, undefined)
    assert.equal(round.wall.length, 30 - draws)
    assert.deepEqual(round.discards, wall.slice(10, 10 + draws))
    assert.deepEqual(findWaits(round.hand, true, 11), [])
  }
})

test('eleven-tile examples match the full scoring, valid wall and displayed han', () => {
  const expected = [1, 2, 2, 2, 5, 5, 3, 5, 6, 4, 4, null]
  assert.deepEqual(elevenTileYakuGuide.map(entry => entry.name),
    ['門前清自摸和', '断么九', '平和', '一盃口', '中', '対々和', '一気通貫', '三暗刻', '混全帯么九', '純全帯么九', '混一色', '天和'])
  for (const [index, { name, han, hand, drawn, also, firstDraw }] of elevenTileYakuGuide.entries()) {
    const all = tiles([...hand, drawn])
    assert.equal(all.length, 11)
    for (const rank of new Set([...hand, drawn])) {
      assert.ok(all.filter(tile => tile.rank === rank).length <= 4, name)
    }
    const draw = { hand: all.slice(0, -1), drawn: all.at(-1) }
    const win = findWin(all, 11)
    assert.ok(win, name)
    assert.equal(win.melds.length, 3)
    const score = scoreWin(win, firstDraw, draw)
    assert.equal(score.han, expected[index], name)
    assert.deepEqual(new Set(score.yaku), new Set(han === null ? [name] : ['門前清自摸和', name, ...also]), name)
  }
})

test('eleven-tile scoring selects the strongest partition, not merely the first one', () => {
  const all = tiles([2, 2, 2, 3, 3, 3, 4, 4, 9, 9, 4])
  const draw = { hand: all.slice(0, -1), drawn: all.at(-1) }
  const score = scoreWin(findWin(all, 11), false, draw)
  assert.deepEqual(score.yaku, ['門前清自摸和', '対々和', '三暗刻'])
  assert.equal(score.han, 5)
  assert.ok(score.melds.every(meld => meld.tiles.every(tile => tile.rank === meld.tiles[0].rank)))
  assert.deepEqual(findWaits(draw.hand, true, 11), [1, 4, 9])
  assert.ok(!findWaits(tiles([1, 1, 1, 1, 2, 3, 4, 5, 6, 7]), true, 11).includes(1))
})

test('eleven tiles win at the opening, on the final draw or allow a challenge candidate', () => {
  const opening = [4, 5, 6, 16, 17, 18, 36, 37, 32, 33]
  const winning = [...opening, 38]
  const tenhou = startRound(makeWall(challengeRandom(winning)), 5, 11)
  assert.deepEqual(tenhou.win.yaku, ['天和'])
  for (const goal of ['win', 'twoHan', 'threeHan', 'mangan', 'haneman', 'baiman', 'yakuman']) {
    let round = startChallenge(goal, 5, challengeRandom([...opening, 0, 8, 12, 20, 38]), 11)
    for (let i = 0; i < 4; i++) {
      assert.equal(round.phase, 'playing')
      round = discard(round, round.drawn.id)
    }
    assert.equal(round.remainingDraws, 0)
    if (goal === 'yakuman') {
      assert.equal(round.win, undefined)
      assert.equal(round.winCandidate.han, 9)
      assert.equal(acceptWin(round).win.han, 9)
      const ended = discard(round, round.drawn.id)
      assert.equal(ended.phase, 'draw')
      assert.deepEqual(findWaits(ended.hand, true, 11), [9, chunRank])
    } else {
      assert.equal(round.phase, 'won')
      assert.equal(round.win.han, 9)
    }
    assert.deepEqual(startChallenge(goal, 5, challengeRandom(winning), 11), { ...tenhou, goal })
  }
})
