import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createAudio } from '../src/audio.ts'

function setup(t) {
  const contexts = []
  const scheduled = []
  const view = new EventTarget()
  const page = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const flush = () => new Promise(resolve => setImmediate(resolve))
  let now = 0
  let enabled = true

  t.mock.timers.enable({ apis: ['setTimeout'] })
  t.mock.method(performance, 'now', () => now)

  class AudioContext {
    state = 'running'
    stalled = false
    destination = { context: this }
    nodes = []

    constructor() { contexts.push(this) }
    get currentTime() { return this.stalled ? 0 : now / 1000 }

    async resume() { this.state = 'running' }
    async close() { this.state = 'closed' }

    node() {
      const node = {
        context: this,
        connect(destination) {
          assert.equal(destination.context, this.context)
          this.destination = destination
          return destination
        },
        disconnect() { this.destination = undefined },
      }
      this.nodes.push(node)
      return node
    }

    createGain() {
      return Object.assign(this.node(), {
        gain: {
          setValueAtTime() {},
          exponentialRampToValueAtTime() {},
          linearRampToValueAtTime() {},
        },
      })
    }

    createOscillator() {
      return Object.assign(this.node(), {
        frequency: {},
        start(time) {
          scheduled.push({ pitch: this.frequency.value, time, context: this.context })
        },
        stop(time) { if (time === undefined) this.stopped = true },
      })
    }
  }

  const previousContext = Object.getOwnPropertyDescriptor(globalThis, 'AudioContext')
  Object.defineProperty(globalThis, 'AudioContext', { configurable: true, value: AudioContext })
  t.after(() => {
    if (previousContext) Object.defineProperty(globalThis, 'AudioContext', previousContext)
    else delete globalThis.AudioContext
  })

  const audio = createAudio(() => enabled)
  t.after(audio.lifecycle.bindPageEvents(page, view))
  return {
    ...audio,
    contexts,
    scheduled,
    hide() {
      page.visibilityState = 'hidden'
      page.dispatchEvent(new Event('visibilitychange'))
    },
    show() {
      page.visibilityState = 'visible'
      view.dispatchEvent(new Event('pageshow'))
    },
    mute() {
      enabled = false
      audio.lifecycle.mute()
    },
    async advance(ms) {
      await flush()
      now += ms
      t.mock.timers.tick(ms)
      await flush()
    },
  }
}

test('復帰中の連続打牌では最新世代の複数の音を元の予定時刻に再生する', async t => {
  const { lifecycle, play, contexts, scheduled, advance } = setup(t)
  play(lifecycle.begin('stop'), 'draw')
  const initialTone = contexts[0].nodes.find(node => node.frequency)
  play(lifecycle.begin('pending'), 'discard', .15)
  assert.equal(initialTone.stopped, undefined)

  contexts[0].state = 'interrupted'
  play(lifecycle.begin('pending'), 'pair', .29)
  const generation = lifecycle.begin('pending')
  play(generation, 'discard', .15)
  play(generation, 'draw', .16)
  play(generation, 'meld', .32)
  assert.equal(scheduled.length, 3)
  assert.equal(initialTone.stopped, true)
  await advance(60)

  assert.deepEqual(scheduled.slice(3).map(({ pitch }) => pitch), [155, 390, 620, 146, 293.66, 587.33, 880])
  assert.deepEqual(scheduled.slice(3).map(({ time }) => Math.round(time * 1000)), [150, 162, 160, 320, 344, 362, 385])
})

test('ページ復帰で停止したクロックを検知し、旧ノードを解放して新しい出力で再生する', async t => {
  const { lifecycle, play, contexts, scheduled, hide, show, advance } = setup(t)
  play(lifecycle.begin('stop'), 'draw')
  const old = contexts[0]
  const oldOutput = old.nodes[0]
  hide()
  assert.equal(old.nodes.find(node => node.frequency).stopped, true)
  old.stalled = true
  show()
  const generation = lifecycle.begin('pending')
  play(generation, 'draw')
  play(generation, 'meld', .32)

  await advance(60)
  await advance(60)
  await advance(60)
  assert.equal(contexts.length, 2)
  assert.equal(old.state, 'closed')
  assert.equal(oldOutput.destination, undefined)
  assert.deepEqual(scheduled.slice(1).map(({ pitch }) => pitch), [146, 293.66, 587.33, 880])
  assert.ok(scheduled.slice(1).every(tone => tone.context === contexts[1]))
  assert.equal(contexts[1].nodes[0].destination, contexts[1].destination)
})

for (const cancel of ['hide', 'mute']) {
  test(`復帰中の保留音を ${cancel} で破棄する`, async t => {
    const audio = setup(t)
    audio.lifecycle.begin('stop')
    audio.contexts[0].state = 'suspended'
    audio.play(audio.lifecycle.begin('pending'), 'roundEnd', .24)
    audio[cancel]()
    if (cancel === 'hide') audio.show()
    await audio.advance(60)
    assert.deepEqual(audio.scheduled, [])
  })
}

test('再プレイとホームへの移動では再生中の音を停止し、API エラー後も次の音を再生できる', t => {
  const { lifecycle, play, contexts, scheduled } = setup(t)
  play(lifecycle.begin('stop'), 'draw')
  const [output, tone, gain] = contexts[0].nodes
  tone.stop = () => { throw new Error('already stopped') }
  const replay = lifecycle.begin('stop')
  assert.equal(tone.destination, undefined)
  assert.equal(gain.destination, undefined)
  play(replay, 'draw')
  assert.deepEqual(scheduled.map(({ pitch }) => pitch), [620, 620])
  const replayTone = contexts[0].nodes.at(-2)
  lifecycle.cancel('stop')
  assert.equal(replayTone.stopped, true)
  play(replay, 'draw')
  assert.equal(scheduled.length, 2)
  assert.equal(output.destination, contexts[0].destination)
})
