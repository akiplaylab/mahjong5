import './style.css'
import { createShare } from './share'
import { analyticsSettingKey, readAnalyticsEnabled, setAnalyticsEnabled, trackRound } from './analytics'
import { selectWinProfile, winCutInDuration } from './celebration'
import { createAudio } from './audio'
import { acceptWin, chunRank, completedGroups, defaultDrawLimit, discard, drawLimits, findWaits, handSizes, held, limitNames, menzenTsumo, startRound, yakuGuides } from './game'
import type { DrawLimit, Group, HandSize, LimitCelebration, Round } from './game'
import { prepareOffline } from './offline'
import { read, save, storageKey } from './storage'

const table = document.querySelector<HTMLElement>('.table')!
const hand = document.querySelector<HTMLDivElement>('#hand')!
const share = createShare(hand)
const discards = document.querySelector<HTMLDivElement>('#discards')!
const remaining = document.querySelector('#remaining')!
const wins = document.querySelector('#wins')!
const homeTiles = document.querySelector('#home-tiles')!
const home = document.querySelector<HTMLElement>('#home')!
const game = document.querySelector<HTMLElement>('#game')!
const cutIn = document.querySelector<HTMLElement>('#win-cut-in')!
const cutInTitle = document.querySelector('#win-cut-in-title')!
const cutInDetail = document.querySelector('#win-cut-in-detail')!
const particles = document.querySelector('#win-particles')!
const playButton = document.querySelector<HTMLButtonElement>('#play')!
const acceptButton = document.querySelector<HTMLButtonElement>('#accept-win')!
const backButton = document.querySelector<HTMLButtonElement>('#back')!
const status = document.querySelector('#status')!
const result = document.querySelector<HTMLElement>('#result')!
const resultTitle = document.querySelector<HTMLElement>('#result-title')!
const resultDetail = document.querySelector('#result-detail')!
const waits = document.querySelector<HTMLElement>('#waits')!
const waitTiles = document.querySelector<HTMLElement>('#wait-tiles')!
const player = document.querySelector('#player')!
const again = document.querySelector<HTMLButtonElement>('#again')!
const openSettings = document.querySelector<HTMLButtonElement>('#open-settings')!
const settings = document.querySelector<HTMLDialogElement>('#settings')!
const openYaku = document.querySelector<HTMLButtonElement>('#open-yaku')!
const yakuDialog = document.querySelector<HTMLDialogElement>('#yaku-guide')!
const handSizeField = document.querySelector<HTMLFieldSetElement>('#hand-size-field')!
const experimentalFeaturesField = document.querySelector<HTMLFieldSetElement>('#experimental-features-field')!
const drawLimitField = document.querySelector<HTMLFieldSetElement>('#draw-limit-field')!
const numerals = '一二三四五六七八九'
const tileSuits = [
  { id: 'man', label: '萬子', suffix: '萬' },
  { id: 'pin', label: '筒子', suffix: '筒' },
  { id: 'sou', label: '索子', suffix: '索' },
] as const
const tileImages = import.meta.glob<string>('./tiles/*.svg', {
  eager: true, query: '?url', import: 'default',
})
const chunImage = tileImages['./tiles/ji7.svg']
function readCount(key: string) {
  const value = Number(read(key))
  return Number.isSafeInteger(value) && value >= 0 ? value : 0
}

function byHandSize<T>(create: (size: HandSize) => T) {
  return Object.fromEntries(handSizes.map(size => [size, create(size)])) as Record<HandSize, T>
}

function modeKey(key: string, size: HandSize) {
  return size === 5 ? key : key + size
}
const records = byHandSize(size => ({
  wins: readCount(modeKey('wins', size)),
}))
let autoWin = read('autoWin') !== 'off'
let soundOn = read('sound') !== 'off'
const { lifecycle: audio, play, playWin } = createAudio(() => soundOn)
function readDrawLimit(size: HandSize): DrawLimit {
  const saved = read(modeKey('drawLimit', size))
  return size === 5 && saved === '32' ? 'all'
    : drawLimits.find(limit => String(limit) === saved) ?? defaultDrawLimit
}
const modeDrawLimits = byHandSize(readDrawLimit)
let experimentalFeatures = read('experimentalFeatures') === 'on'
function resetNormalRules() {
  autoWin = true
  save('autoWin', 'on')
  for (const size of handSizes) {
    if (size === 11) continue
    modeDrawLimits[size] = defaultDrawLimit
    save(modeKey('drawLimit', size), String(defaultDrawLimit))
  }
}

if (!experimentalFeatures) resetNormalRules()
const savedHandSize = read('handSize')
let handSize: HandSize = handSizes.find(size => String(size) === savedHandSize) ?? 5
if (!experimentalFeatures && handSize === 11) {
  handSize = 8
  save('handSize', String(handSize))
}
let tileSuit = tileSuits.find(suit => suit.id === read('tileSuit')) ?? tileSuits[0]
let round: Round | undefined
let cutInCleanup: number | undefined
const discardFlights = new Map<Animation, () => void>()

function renderSetting<T>(
  name: string,
  options: readonly T[],
  selected: T,
  label: (option: T) => string | Node,
  onChange: (option: T) => void,
) {
  const group = document.getElementById(name)!
  const choices = options.map(option => {
    const choice = document.createElement('label')
    const input = document.createElement('input')
    input.type = 'radio'
    input.name = name
    input.value = String(option)
    input.addEventListener('change', () => {
      if (input.checked) onChange(option)
    })
    choice.append(input, label(option))
    return { choice, input, option }
  })
  const select = (value: T) => {
    for (const { input, option } of choices) input.checked = option === value
  }
  group.replaceChildren(...choices.map(({ choice }) => choice))
  select(selected)
  return select
}

function updateTileFace(face: HTMLElement, image: HTMLImageElement, rank: number) {
  const name = rank === chunRank ? '中' : numerals[rank - 1] + tileSuit.suffix
  face.setAttribute('aria-label', face instanceof HTMLButtonElement ? name + 'を捨てる' : name)
  image.src = rank === chunRank ? chunImage : tileImages[`./tiles/${tileSuit.id}${rank}.svg`]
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
  const ranks = [
    ...Array.from({ length: handSize - 2 }, (_, index) => (handSize === 11 ? 1 : 3) + index),
    chunRank, chunRank,
  ]
  homeTiles.replaceChildren(...ranks.map(rank => tileFace(rank)))
}

function renderYakuGuide() {
  const groups = document.querySelector<HTMLElement>('#yaku-groups')!
  const guide = yakuGuides[handSize]
  groups.classList.toggle('wide-hand', handSize > 5)
  groups.style.setProperty('--hand-size', String(handSize))
  groups.replaceChildren()
  for (const han of [1, 2, 3, null]) {
    const group = document.createElement('section')
    const heading = document.createElement('h3')
    heading.textContent = han === null ? '役満' : `${han} 翻`
    group.append(heading)
    for (const entry of guide.filter(entry => entry.han === han)) {
      const item = document.createElement('article')
      const name = document.createElement('h4')
      name.textContent = entry.name
      const tiles = document.createElement('div')
      tiles.className = 'yaku-tiles'
      tiles.setAttribute('role', 'group')
      tiles.setAttribute('aria-label', '和了例')
      const drawn = document.createElement('span')
      drawn.className = 'yaku-drawn'
      drawn.setAttribute('role', 'group')
      drawn.setAttribute('aria-label', 'ツモ牌')
      drawn.append(tileFace(entry.drawn))
      tiles.append(...entry.hand.map(rank => tileFace(rank)), drawn)
      const condition = document.createElement('p')
      condition.textContent = entry.condition
      item.append(name, tiles, condition)
      if (entry.also.length) {
        const also = document.createElement('p')
        also.className = 'yaku-also'
        also.textContent = entry.also.join('・') + 'も成立'
        item.append(also)
      }
      group.append(item)
    }
    groups.append(group)
  }
}

function renderHand(round: Round, newGroups: Group[]) {
  const newPairs = new Set<number>()
  const newMelds = new Set<number>()
  for (const group of newGroups) {
    const members = group.kind === 'pair' ? newPairs : newMelds
    for (const tile of group.tiles) members.add(tile.id)
  }
  hand.classList.toggle('flash-both', newPairs.size > 0 && newMelds.size > 0)
  const meldIds = new Set(round.win?.melds.flatMap(meld => meld.tiles.map(tile => tile.id)))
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

function clearWinCutIn() {
  window.clearTimeout(cutInCleanup)
  cutInCleanup = undefined
  cutIn.hidden = true
  cutIn.removeAttribute('data-stage')
  particles.replaceChildren()
}

function showWinCutIn(profile: ReturnType<typeof selectWinProfile>, title: string, detail: string, drawDelay: number) {
  clearWinCutIn()
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches
  const delay = reducedMotion ? 0 : (drawDelay + profile.visualDelay) * 1000
  cutIn.dataset.stage = String(profile.stage)
  cutInTitle.textContent = title || 'ツモ！'
  cutInDetail.textContent = detail
  cutIn.style.setProperty('--cut-delay', `${delay}ms`)
  cutIn.style.setProperty('--cut-duration', `${winCutInDuration}ms`)
  cutIn.style.setProperty('--effects-duration', `${profile.duration}ms`)
  cutIn.style.setProperty('--cut-size', `${profile.size}rem`)
  cutIn.style.setProperty('--cut-highlight', profile.palette[0])
  cutIn.style.setProperty('--cut-accent', profile.palette[1])
  cutIn.style.setProperty('--cut-light-left', profile.palette[2] ?? profile.palette[1])
  cutIn.style.setProperty('--cut-light-right', profile.palette.at(-1) ?? profile.palette[1])
  cutIn.style.setProperty('--cut-glow', String(profile.glow))
  cutIn.style.setProperty('--cut-rays', String(profile.rays))
  if (!reducedMotion) {
    const count = profile.count
    for (let index = 0; index < count; index++) {
      const star = document.createElement('span')
      const angle = (index + .5) * 2 * Math.PI / count
      const distance = profile.spread * (.51 + (index % 5) * .105)
      star.textContent = profile.symbols[index % profile.symbols.length]
      star.style.color = profile.palette[index % profile.palette.length]
      star.style.fontSize = `${.64 + (index % 4) * .18 + profile.glow * .5}rem`
      star.style.setProperty('--star-x', `${Math.cos(angle) * distance * 44}cqw`)
      star.style.setProperty('--star-y', `${(Math.sin(angle) * distance + profile.rise) * 38}cqh`)
      star.style.setProperty('--star-delay', `${profile.particleDelay + (index % 5) * 42}ms`)
      particles.append(star)
    }
  }

  cutIn.hidden = false
  if (!reducedMotion) {
    cutInCleanup = window.setTimeout(() => particles.replaceChildren(), delay + profile.duration)
  }
}

function renderStats() {
  const current = records[handSize]
  wins.textContent = String(current.wins)
}

let roundEnded = true

function showRound(round: Round, previousGroups: Map<string, Group>, delay: number, generation: number, drew = true) {
  const win = round.win
  if (!roundEnded && round.phase !== 'playing') {
    roundEnded = true
    trackRound('round_end')
    if (win) {
      const current = records[handSize]
      save(modeKey('wins', handSize), String(++current.wins))
    }
  }
  const isDraw = round.phase === 'draw'
  const waitRanks = isDraw ? findWaits(round.hand, round.includeChun, handSize) : []
  const tenpai = waitRanks.length > 0
  const newGroups = isDraw || !drew ? [] : [...completedGroups(held(round))]
    .filter(([key]) => !previousGroups.has(key)).map(([, group]) => group)

  remaining.textContent = String(round.phase === 'playing' ? round.remainingDraws : 0)
  renderStats()
  status.textContent = win ? 'ツモ！' : isDraw ? `流局 ・ ${tenpai ? '聴牌' : '不聴'}`
    : round.winCandidate ? `和了可能 ・ ${round.winCandidate.han === null ? '役満' : `${round.winCandidate.han} 翻`}` : ''
  const title = win?.han === null ? '役満'
    : win && Object.hasOwn(limitNames, win.celebration)
      ? limitNames[win.celebration as LimitCelebration] : ''
  const yaku = win?.yaku.filter(name => name !== menzenTsumo) ?? []
  const han = win?.han == null ? [] : [`${win.han} 翻`]
  resultTitle.textContent = title
  resultTitle.hidden = !title
  const details = title ? [...han, ...yaku] : [...yaku, ...han]
  resultDetail.textContent = details.join(' ・ ')
  result.hidden = !round.win
  waitTiles.replaceChildren(...waitRanks.map(rank => tileFace(rank)))
  waits.hidden = !tenpai
  if (round.win) player.setAttribute('data-celebration', String(round.win.celebration))
  else player.removeAttribute('data-celebration')
  player.classList.toggle('won', round.phase === 'won')
  player.classList.toggle('tenpai', tenpai)
  again.hidden = round.phase === 'playing'
  acceptButton.hidden = !round.winCandidate
  renderHand(round, newGroups)
  const profile = win ? selectWinProfile(win) : undefined
  if (win && profile) {
    showWinCutIn(profile, title, (title === '役満' ? yaku : han).join(' ・ '), delay)
    void share.prepare(win, profile, title, details.join(' ・ '))
  }

  if (!soundOn) return
  if (drew && round.drawn) play(generation, 'draw', delay)
  if (profile) {
    playWin(generation, profile, delay)
    return
  }
  const newPair = newGroups.some(group => group.kind === 'pair')
  if (newPair) play(generation, 'pair', delay + .13)
  if (newGroups.some(group => group.kind === 'meld')) play(generation, 'meld', delay + (newPair ? .24 : .16))
  if (isDraw) play(generation, 'roundEnd', delay + .08)
}

function clearRound() {
  share.clear()
  round = undefined
  updateRoundSettings()
  for (const [flight, cleanup] of discardFlights) {
    flight.cancel()
    cleanup()
  }
  clearWinCutIn()
  hand.replaceChildren()
  hand.classList.remove('flash-both')
  discards.replaceChildren()
  waitTiles.replaceChildren()
  remaining.textContent = status.textContent = resultTitle.textContent = resultDetail.textContent = ''
  result.hidden = resultTitle.hidden = waits.hidden = again.hidden = acceptButton.hidden = true
  player.classList.remove('won', 'tenpai')
  player.removeAttribute('data-celebration')
}

function newRound() {
  clearRound()
  const generation = audio.begin('stop')
  const drawLimit = modeDrawLimits[handSize]
  round = startRound(undefined, drawLimit, handSize, autoWin)
  roundEnded = false
  trackRound('round_start')
  updateRoundSettings()
  showRound(round, new Map(), 0, generation)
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

  const generation = audio.begin('pending')
  play(generation, 'discard', .15)
  const discarded = round.discards[round.discards.length - 1]
  const face = tileFace(discarded.rank, discarded.id)
  discards.append(face)
  showRound(round, before, .16, generation)
  animateDiscard(face, from)
  if (event.detail === 0) {
    const target = again.hidden ? hand.querySelectorAll('button')[index] : again
    target?.focus()
  }
})

function focusRound() {
  (hand.querySelector('button') ?? again).focus({ preventScroll: true })
}

function enterGame() {
  home.hidden = true
  game.hidden = backButton.hidden = false
  newRound()
  focusRound()
}

playButton.addEventListener('click', enterGame)

backButton.addEventListener('click', () => {
  audio.cancel('stop')
  clearRound()
  game.hidden = backButton.hidden = true
  home.hidden = false
  updateRoundSettings()
  playButton.focus({ preventScroll: true })
  offline?.enterHome()
})

acceptButton.addEventListener('click', () => {
  if (!round) return
  const next = acceptWin(round)
  if (next === round) return
  round = next
  showRound(round, new Map(), 0, audio.begin('pending'), false)
  focusRound()
})

again.addEventListener('click', () => {
  if (!round || round.phase === 'playing') return
  newRound()
  focusRound()
})

function renderDrawLimit() {
  const limit = modeDrawLimits[handSize]
  selectDrawLimit(limit)
}

function renderHandSize() {
  table.dataset.handSize = String(handSize)
  table.style.setProperty('--hand-size', String(handSize))
  table.classList.toggle('wide-hand', handSize > 5)
  playButton.textContent = `${handSize} 枚で遊ぶ`
  renderHomeTiles()
  renderDrawLimit()
  renderStats()
  renderYakuGuide()
}

function renderHandSizeSetting() {
  const availableSizes = experimentalFeatures ? handSizes : handSizes.filter(size => size !== 11)
  renderSetting<HandSize>('hand-size', availableSizes, handSize, size => `${size} 枚`, size => {
    if (home.hidden) return
    handSize = size
    save('handSize', String(size))
    renderHandSize()
  })
}

renderSetting('experimental-features', [true, false], experimentalFeatures,
  enabled => enabled ? 'ON' : 'OFF', enabled => {
    if (home.hidden) return
    experimentalFeatures = enabled
    save('experimentalFeatures', enabled ? 'on' : 'off')
    if (!enabled) {
      resetNormalRules()
      selectAutoWin(autoWin)
      renderDrawLimit()
    }
    updateRoundSettings()
    if (!enabled && handSize === 11) {
      handSize = 8
      save('handSize', String(handSize))
      renderHandSize()
    }
    renderHandSizeSetting()
  })
const selectDrawLimit = renderSetting('draw-limit', drawLimits, modeDrawLimits[handSize],
  limit => limit === 'all' ? '最後まで' : `${limit} 回`, selected => {
    if (round) return
    modeDrawLimits[handSize] = selected
    renderDrawLimit()
    save(modeKey('drawLimit', handSize), String(selected))
  })
renderSetting('tile-suit', tileSuits, tileSuit, suit => {
  const label = document.createDocumentFragment()
  const image = document.createElement('img')
  image.src = tileImages[`./tiles/${suit.id}1.svg`]
  image.alt = ''
  label.append(image, suit.label)
  return label
}, selected => {
  tileSuit = selected
  save('tileSuit', tileSuit.id)
  for (const face of document.querySelectorAll<HTMLElement>('.tile[data-rank]')) {
    if (homeTiles.contains(face)) continue
    updateTileFace(face, face.querySelector('img')!, Number(face.dataset.rank))
  }
  renderHomeTiles()
  if (round?.win) {
    void share.prepare(round.win, selectWinProfile(round.win), resultTitle.textContent!, resultDetail.textContent!)
  }
})
const autoWinField = document.querySelector<HTMLFieldSetElement>('#auto-win-field')!
const selectAutoWin = renderSetting('auto-win', [true, false], autoWin, enabled => enabled ? 'ON' : 'OFF', enabled => {
  autoWin = enabled
  save('autoWin', enabled ? 'on' : 'off')
})

renderSetting('sound', [true, false], soundOn, enabled => enabled ? 'ON' : 'OFF', enabled => {
  soundOn = enabled
  save('sound', soundOn ? 'on' : 'off')
  if (soundOn) audio.prepare()
  else audio.mute()
})
const selectAnalytics = renderSetting(analyticsSettingKey, [true, false], readAnalyticsEnabled(),
  enabled => enabled ? 'ON' : 'OFF', enabled => {
    setAnalyticsEnabled(enabled)
    save(analyticsSettingKey, enabled ? 'on' : 'off')
  })
window.addEventListener('storage', event => {
  if (event.storageArea !== localStorage ||
      (event.key !== null && event.key !== storageKey(analyticsSettingKey))) return
  const enabled = readAnalyticsEnabled()
  setAnalyticsEnabled(enabled)
  selectAnalytics(enabled)
})

function updateRoundSettings() {
  handSizeField.hidden = handSizeField.disabled = home.hidden
  experimentalFeaturesField.hidden = experimentalFeaturesField.disabled = home.hidden
  autoWinField.hidden = autoWinField.disabled = !experimentalFeatures || Boolean(round)
  drawLimitField.hidden = drawLimitField.disabled = !experimentalFeatures || Boolean(round)
}

const settingsBack = settings.querySelector<HTMLButtonElement>('#settings-back')!
settingsBack.append(backButton.querySelector('svg')!.cloneNode(true))
const settingsTitle = settings.querySelector<HTMLElement>('#settings-title')!
const gameSettings = settings.querySelector<HTMLElement>('#game-settings')!
const openRecords = settings.querySelector<HTMLButtonElement>('#open-records')!
const recordsPanel = settings.querySelector<HTMLElement>('#records')!
openRecords.addEventListener('click', () => {
  gameSettings.hidden = true
  settingsBack.hidden = recordsPanel.hidden = false
  settingsTitle.textContent = openRecords.textContent
  settings.scrollTop = 0
  settingsBack.focus()
})
function resetSettings() {
  recordsPanel.hidden = settingsBack.hidden = true
  gameSettings.hidden = false
  settingsTitle.textContent = '設定'
}
settingsBack.addEventListener('click', () => {
  resetSettings()
  openRecords.focus()
})
settings.addEventListener('close', resetSettings)

for (const [button, dialog] of [[openSettings, settings], [openYaku, yakuDialog]] as const) {
  button.addEventListener('click', () => {
    if (!settings.open && !yakuDialog.open) {
      button.focus({ preventScroll: true })
      dialog.showModal()
    }
  })
  dialog.addEventListener('close', () => {
    if (document.activeElement === document.body || dialog.contains(document.activeElement)) {
      button.focus({ preventScroll: true })
    }
    offline?.resume()
  })
}
renderHandSizeSetting()
updateRoundSettings()
renderHandSize()
audio.bindPageEvents()
const offline = prepareOffline(() => !home.hidden && !settings.open && !yakuDialog.open)
