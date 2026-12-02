import './style.css'
import { muteAudio, play, playWin, stopAudio, unlockAudio } from './audio'
import { chunRank, completedGroups, defaultDrawLimit, discard, drawLimits, findWaits, held, makeWall, menzenTsumo, startRound } from './game'
import type { DrawLimit, Group, Round } from './game'
import { prepareOffline } from './offline'

const hand = document.querySelector<HTMLDivElement>('#hand')!
const discards = document.querySelector<HTMLDivElement>('#discards')!
const remaining = document.querySelector('#remaining')!
const wins = document.querySelector('#wins')!
const homeWins = document.querySelector('#home-wins')!
const homeTiles = document.querySelector('#home-tiles')!
const home = document.querySelector<HTMLElement>('#home')!
const game = document.querySelector<HTMLElement>('#game')!
const playButton = document.querySelector<HTMLButtonElement>('#play')!
const returnHome = document.querySelector<HTMLButtonElement>('#return-home')!
const status = document.querySelector('#status')!
const result = document.querySelector<HTMLElement>('#result')!
const waits = document.querySelector<HTMLElement>('#waits')!
const waitTiles = document.querySelector<HTMLElement>('#wait-tiles')!
const player = document.querySelector('#player')!
const legend = document.querySelector<HTMLDivElement>('#legend')!
const again = document.querySelector<HTMLButtonElement>('#again')!
const openSettings = document.querySelector<HTMLButtonElement>('#open-settings')!
const settings = document.querySelector<HTMLDialogElement>('#settings')!
const drawLimitField = document.querySelector<HTMLFieldSetElement>('#draw-limit-field')!
const honorTilesField = document.querySelector<HTMLFieldSetElement>('#honor-tiles-field')!
const numerals = '一二三四五六七八九'
const tileSuits = [
  { id: 'man', label: '萬子', suffix: '萬' },
  { id: 'pin', label: '筒子', suffix: '筒' },
  { id: 'sou', label: '索子', suffix: '索' },
] as const
const currentTileImages = import.meta.glob<string>('./tiles/*.svg', {
  eager: true, query: '?url', import: 'default',
})
let tileImages = currentTileImages
let tileImageDirectory = './tiles/'
const storagePrefix = import.meta.env.MODE === 'pages-test'
  ? `mahjong5.test.pr-${import.meta.env.VITE_TEST_PR || 'local'}.`
  : 'mahjong5.'

function read(key: string) {
  try { return localStorage.getItem(storagePrefix + key) } catch { return null }
}

function save(key: string, value: string) {
  try { localStorage.setItem(storagePrefix + key, value) } catch {}
}

let totalWins = Number(read('wins'))
if (!Number.isSafeInteger(totalWins) || totalWins < 0) totalWins = 0
let soundOn = read('sound') !== 'off'
const savedDrawLimit = read('drawLimit')
let drawLimit: DrawLimit = savedDrawLimit === '32' ? 'all'
  : drawLimits.find(limit => String(limit) === savedDrawLimit) ?? defaultDrawLimit
let tileSuit = tileSuits.find(suit => suit.id === read('tileSuit')) ?? tileSuits[0]
let honorTiles = read('honorTiles') === 'none' ? 'none' : 'chun'
let round: Round | undefined
let winBurstCleanup: number | undefined
const discardFlights = new Map<Animation, () => void>()

function renderSetting<T>(
  name: string,
  options: readonly T[],
  selected: T,
  label: (option: T) => string | Node,
  onChange: (option: T) => void,
) {
  const group = document.getElementById(name)!
  group.replaceChildren(...options.map(option => {
    const choice = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = name
    input.checked = option === selected
    input.addEventListener('change', () => {
      if (input.checked) onChange(option)
    })
    choice.append(input, label(option))
    return choice
  }))
}

function tileImage(name: string) {
  return tileImages[`${tileImageDirectory}${name}.svg`]
}

function updateTileFace(face: HTMLElement, image: HTMLImageElement, rank: number) {
  const name = rank === chunRank ? '中' : numerals[rank - 1] + tileSuit.suffix
  face.setAttribute('aria-label', face instanceof HTMLButtonElement ? name + 'を捨てる' : name)
  image.src = tileImage(rank === chunRank ? 'ji7' : `${tileSuit.id}${rank}`)
}

function tileFace(rank: number, id?: number, interactive = false) {
  const face = document.createElement(interactive ? 'button' : 'span')
  face.className = 'tile'
  if (id !== undefined) face.dataset.id = String(id)
  face.dataset.rank = String(rank)
  if (face instanceof HTMLButtonElement) {
    face.type = 'button'
  } else {
    face.setAttribute('role', 'img')
  }
  const image = document.createElement('img')
  image.alt = ''
  image.draggable = false
  updateTileFace(face, image, rank)
  face.append(image)
  return face
}

function renderHomeTiles() {
  const pairRank = honorTiles === 'chun' ? chunRank : 5
  homeTiles.replaceChildren(...[2, 3, 4, pairRank, pairRank].map(rank => tileFace(rank)))
}

function renderHand(round: Round, newGroups: Group[]) {
  const newPairs = new Set<number>()
  const newMelds = new Set<number>()
  for (const group of newGroups) {
    const members = group.kind === 'pair' ? newPairs : newMelds
    for (const tile of group.tiles) members.add(tile.id)
  }
  hand.classList.toggle('flash-both', newPairs.size > 0 && newMelds.size > 0)
  const meldIds = new Set(round.win?.meld.tiles.map(tile => tile.id))
  const pairIds = new Set(round.win?.pair.tiles.map(tile => tile.id))
  hand.replaceChildren(...held(round).map(tile => {
    const face = tileFace(tile.rank, tile.id, round.phase === 'playing')
    if (tile.id === round.drawn?.id) face.classList.add('drawn')
    if (newPairs.has(tile.id)) face.classList.add('flash-pair')
    if (newMelds.has(tile.id)) face.classList.add('flash-meld')
    if (meldIds.has(tile.id)) face.classList.add('win-meld')
    if (pairIds.has(tile.id)) face.classList.add('win-pair')
    return face
  }))
}

function showWinBurst() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return

  const firstTile = hand.firstElementChild as HTMLElement
  const lastTile = hand.lastElementChild as HTMLElement
  const left = firstTile.offsetLeft
  const right = lastTile.offsetLeft + lastTile.offsetWidth
  const center = (left + right) / 2
  const burst = document.createElement('div')
  burst.className = 'win-burst'
  burst.setAttribute('aria-hidden', 'true')

  const hues = [44, 52, 326, 190, 268]
  const count = 12
  for (let index = 0; index < count; index++) {
    const star = document.createElement('span')
    const angle = (index + .5) * Math.PI * 2 / count
    const variation = index % 3
    const x = Math.cos(angle) * ((right - left) / 2 + 10 + variation * 4)
    const y = Math.sin(angle) * (hand.clientHeight / 2 + 4 + variation * 2)
    const endX = Math.max(8, Math.min(hand.clientWidth - 8, center + x)) - center
    star.textContent = index % 2 ? '✦' : '★'
    star.style.left = `${center}px`
    star.style.setProperty('--from-x', `${endX * .68}px`)
    star.style.setProperty('--from-y', `${y * .68}px`)
    star.style.setProperty('--to-x', `${endX}px`)
    star.style.setProperty('--to-y', `${y}px`)
    star.style.setProperty('--hue', String(hues[index % hues.length]))
    burst.append(star)
  }

  hand.append(burst)
  winBurstCleanup = window.setTimeout(() => {
    burst.remove()
    winBurstCleanup = undefined
  }, 900)
}

function renderWins() {
  wins.textContent = homeWins.textContent = String(totalWins)
}

function showRound(round: Round, previousGroups: Map<string, Group>, delay: number) {
  const isDraw = round.phase === 'draw'
  const waitRanks = isDraw ? findWaits(round.hand, round.includeChun) : []
  const tenpai = waitRanks.length > 0
  const newGroups = isDraw ? [] : [...completedGroups(held(round))]
    .filter(([key]) => !previousGroups.has(key)).map(([, group]) => group)

  if (round.phase === 'won') {
    totalWins++
    save('wins', String(totalWins))
  }
  remaining.textContent = String(round.phase === 'playing' ? round.remainingDraws : 0)
  renderWins()
  status.textContent = round.phase === 'won' ? 'ツモ！' : isDraw ? `流局 ・ ${tenpai ? '聴牌' : '不聴'}` : ''
  result.textContent = round.win
    ? [
        ...round.win.yaku.filter(yaku => yaku !== menzenTsumo),
        round.win.han === null ? '役満' : `${round.win.han} 翻`,
      ].join(' ・ ')
    : ''
  result.hidden = !round.win
  waitTiles.replaceChildren(...waitRanks.map(rank => tileFace(rank)))
  waits.hidden = !tenpai
  if (round.win) player.setAttribute('data-celebration', String(round.win.celebration))
  else player.removeAttribute('data-celebration')
  player.classList.toggle('won', round.phase === 'won')
  player.classList.toggle('tenpai', tenpai)
  legend.hidden = round.phase !== 'won'
  again.hidden = round.phase === 'playing'
  renderHand(round, newGroups)
  if (round.phase === 'won') showWinBurst()

  if (!soundOn) return
  if (round.drawn) play('draw', delay)
  const newPair = newGroups.some(group => group.kind === 'pair')
  if (newPair) play('pair', delay + .13)
  if (newGroups.some(group => group.kind === 'meld')) play('meld', delay + (newPair ? .24 : .16))
  if (round.win) playWin(round.win.celebration, delay + .36)
  if (isDraw) play('roundEnd', delay + .08)
}

function clearRound() {
  round = undefined
  updateRoundSettings()
  stopAudio()
  for (const [flight, cleanup] of discardFlights) {
    flight.cancel()
    cleanup()
  }
  window.clearTimeout(winBurstCleanup)
  winBurstCleanup = undefined
  hand.replaceChildren()
  hand.classList.remove('flash-both')
  discards.replaceChildren()
  waitTiles.replaceChildren()
  remaining.textContent = status.textContent = result.textContent = ''
  result.hidden = waits.hidden = legend.hidden = again.hidden = true
  player.classList.remove('won', 'tenpai')
  player.removeAttribute('data-celebration')
}

function newRound() {
  clearRound()
  if (soundOn) unlockAudio()
  round = startRound(makeWall(Math.random, honorTiles === 'chun'), drawLimit)
  updateRoundSettings()
  showRound(round, new Map(), 0)
}

function animateDiscard(face: HTMLElement, from: DOMRect) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const to = face.getBoundingClientRect()
  const flight = face.cloneNode(true) as HTMLElement
  flight.classList.add('flight')
  flight.setAttribute('aria-hidden', 'true')
  Object.assign(flight.style, {
    left: to.left + 'px', top: to.top + 'px', width: to.width + 'px', height: to.height + 'px',
    fontSize: getComputedStyle(face).fontSize,
  })
  document.body.append(flight)
  face.style.visibility = 'hidden'
  const animation = flight.animate([
    { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})` },
    { transform: 'translate(0, 0) scale(1)' },
  ], { duration: 210, easing: 'cubic-bezier(.2,.72,.3,1)' })
  const cleanup = () => {
    animation.onfinish = animation.oncancel = null
    discardFlights.delete(animation)
    face.style.visibility = ''
    flight.remove()
  }
  discardFlights.set(animation, cleanup)
  animation.onfinish = animation.oncancel = cleanup
}

hand.addEventListener('click', event => {
  const button = (event.target as HTMLElement).closest<HTMLButtonElement>('button.tile')
  if (!button || round?.phase !== 'playing') return
  const index = [...hand.children].indexOf(button)
  const before = completedGroups(held(round))
  const from = button.getBoundingClientRect()
  const next = discard(round, Number(button.dataset.id))
  if (next === round) return
  round = next

  if (soundOn) {
    unlockAudio()
    play('discard', .15)
  }
  const discarded = round.discards[round.discards.length - 1]
  const face = tileFace(discarded.rank, discarded.id)
  discards.append(face)
  showRound(round, before, .16)
  animateDiscard(face, from)
  if (event.detail === 0) {
    const target = again.hidden ? hand.querySelectorAll('button')[index] : again
    target?.focus()
  }
})

function focusRound() {
  (hand.querySelector('button') ?? again).focus({ preventScroll: true })
}

playButton.addEventListener('click', () => {
  if (round) return
  home.hidden = true
  game.hidden = returnHome.hidden = false
  newRound()
  focusRound()
})

returnHome.addEventListener('click', () => {
  clearRound()
  game.hidden = returnHome.hidden = true
  home.hidden = false
  playButton.focus({ preventScroll: true })
})

again.addEventListener('click', () => {
  if (!round || round.phase === 'playing') return
  newRound()
  focusRound()
})

renderSetting('draw-limit', drawLimits, drawLimit, limit => limit === 'all' ? '最後まで' : `${limit} 回`, selected => {
  if (round) return
  drawLimit = selected
  save('drawLimit', String(drawLimit))
})
function settingTile(name: string, text: string) {
  const label = document.createDocumentFragment()
  const image = document.createElement('img')
  if (import.meta.env.MODE === 'pages-test') image.dataset.tileName = name
  image.src = tileImage(name)
  image.alt = ''
  label.append(image, text)
  return label
}

function installTileComparison({
  comparisonImages, originalV2WithPinV3, originalV2WithPinV4,
}: typeof import('./comparison-tiles')) {
  const designs = [
    { id: 'A', label: 'A：現行', directory: './tiles/', images: currentTileImages },
    { id: 'B', label: 'B：オリジナル v1', directory: '../comparison/original-v1/', images: comparisonImages },
    { id: 'C', label: 'C：オリジナル v2', directory: '../comparison/original-v2/', images: comparisonImages },
    { id: 'D', label: 'D：オリジナル v2 + 筒子 v3', directory: '../comparison/original-v2/', images: originalV2WithPinV3 },
    { id: 'E', label: 'E：オリジナル v2 + 筒子 v4', directory: '../comparison/original-v2/', images: originalV2WithPinV4 },
  ]
  const design = designs.find(option => option.id === read('tileDesign')) ?? designs[0]
  tileImageDirectory = design.directory
  tileImages = design.images

  const field = document.createElement('fieldset')
  field.className = 'settings-field'
  const legend = document.createElement('legend')
  legend.textContent = '牌デザイン'
  const options = document.createElement('div')
  options.id = 'tile-design'
  options.className = 'settings-options'
  field.append(legend, options)
  settings.querySelector('#tile-suit')!.closest('fieldset')!.after(field)
  renderSetting('tile-design', designs, design, option => option.label, selected => {
    tileImageDirectory = selected.directory
    tileImages = selected.images
    save('tileDesign', selected.id)
    for (const face of document.querySelectorAll<HTMLElement>('.tile[data-rank]')) {
      updateTileFace(face, face.querySelector('img')!, Number(face.dataset.rank))
    }
    for (const image of settings.querySelectorAll<HTMLImageElement>('img[data-tile-name]')) {
      image.src = tileImage(image.dataset.tileName!)
    }
  })
}

function updateRoundSettings() {
  for (const field of [drawLimitField, honorTilesField]) {
    field.hidden = field.disabled = Boolean(round)
  }
}

function initialize() {
  renderSetting('tile-suit', tileSuits, tileSuit, suit => settingTile(`${suit.id}1`, suit.label), selected => {
    tileSuit = selected
    save('tileSuit', tileSuit.id)
    for (const face of document.querySelectorAll<HTMLElement>('.tile[data-rank]')) {
      if (homeTiles.contains(face)) continue
      updateTileFace(face, face.querySelector('img')!, Number(face.dataset.rank))
    }
    renderHomeTiles()
})

renderSetting('honor-tiles', ['none', 'chun'] as const, honorTiles, option => {
  if (option === 'none') return 'なし'
  return settingTile('ji7', '中あり')
}, selected => {
  if (round) return
  honorTiles = selected
  save('honorTiles', honorTiles)
  renderHomeTiles()
})

renderSetting('sound', [true, false], soundOn, enabled => enabled ? 'ON' : 'OFF', enabled => {
  soundOn = enabled
  save('sound', soundOn ? 'on' : 'off')
  if (soundOn) unlockAudio()
  else muteAudio()
})

openSettings.addEventListener('click', () => settings.showModal())
settings.addEventListener('close', () => openSettings.focus({ preventScroll: true }))
renderHomeTiles()
renderWins()
prepareOffline()
}

if (import.meta.env.MODE === 'pages-test') {
  void import('./comparison-tiles').then(tiles => {
    installTileComparison(tiles)
    initialize()
  })
} else {
  initialize()
}
