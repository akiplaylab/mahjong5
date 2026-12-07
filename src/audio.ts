import { AudioLifecycle } from '@akiplaylab/web-common/audio'
import type { selectWinProfile } from './celebration'

type Cue = 'draw' | 'discard' | 'pair' | 'meld' | 'roundEnd'
type WinProfile = ReturnType<typeof selectWinProfile>
type Note = [number, number, number, number, OscillatorType]

const notes: Record<Cue | WinProfile['cue'] | NonNullable<WinProfile['accentCue']>, Note[]> = {
  draw: [[620, 0, .075, .07, 'sine']],
  discard: [[155, 0, .075, .15, 'triangle'], [390, .012, .05, .055, 'sine']],
  roundEnd: [[440, 0, .18, .045, 'sine'], [329.63, .08, .24, .045, 'sine']],
  pair: [[523.25, 0, .13, .08, 'sine'], [783.99, .055, .145, .08, 'sine']],
  meld: [[146, 0, .083, .16, 'triangle'], [293.66, .024, .13, .08, 'triangle'],
    [587.33, .042, .18, .078, 'sine'], [880, .065, .16, .06, 'sine']],
  win: [[523.25, 0, .22, .10, 'sine'], [659.25, .075, .22, .09, 'sine'],
    [783.99, .15, .27, .09, 'sine'], [1046.5, .23, .36, .11, 'triangle']],
  win1: [[587.33, 0, .16, .09, 'sine'], [739.99, .055, .18, .09, 'sine'],
    [880, .11, .23, .10, 'triangle'], [1174.66, .18, .36, .08, 'sine']],
  win2: [[196, 0, .27, .11, 'triangle'], [392, 0, .23, .09, 'sine'],
    [493.88, .07, .23, .08, 'triangle'], [587.33, .13, .25, .08, 'sine'],
    [783.99, .22, .36, .10, 'triangle']],
  win3: [[261.63, 0, .28, .09, 'triangle'], [523.25, 0, .18, .09, 'sine'],
    [659.25, .055, .21, .08, 'sine'], [783.99, .11, .25, .09, 'triangle'],
    [1046.5, .17, .36, .10, 'triangle'], [1318.51, .23, .35, .06, 'sine']],
  mangan: [[196, 0, .34, .09, 'triangle'], [392, 0, .28, .08, 'sine'],
    [587.33, .07, .25, .07, 'sine'], [783.99, .14, .30, .08, 'triangle'],
    [1174.66, .20, .34, .07, 'sine'], [1567.98, .20, .28, .04, 'sine']],
  haneman: [[174.61, 0, .34, .10, 'triangle'], [349.23, 0, .25, .07, 'sine'],
    [523.25, .04, .22, .08, 'sine'], [698.46, .10, .25, .08, 'triangle'],
    [1046.5, .16, .29, .08, 'sine'], [1396.91, .21, .34, .08, 'triangle'],
    [1760, .21, .30, .04, 'sine']],
  baiman: [[130.81, 0, .40, .11, 'triangle'], [261.63, 0, .31, .07, 'sine'],
    [523.25, 0, .22, .08, 'triangle'], [659.25, .055, .24, .08, 'sine'],
    [783.99, .10, .27, .09, 'triangle'], [1046.5, .15, .33, .08, 'sine'],
    [1318.51, .20, .36, .08, 'triangle'], [2093, .20, .32, .04, 'sine']],
  sanbaiman: [[146.83, 0, .45, .12, 'triangle'], [220, 0, .39, .07, 'sine'],
    [293.66, 0, .32, .08, 'triangle'], [587.33, 0, .23, .08, 'sine'],
    [739.99, .05, .25, .08, 'triangle'], [880, .10, .28, .09, 'sine'],
    [1174.66, .15, .34, .08, 'triangle'], [1479.98, .20, .37, .08, 'triangle'],
    [1760, .20, .35, .05, 'sine'], [2349.32, .20, .32, .04, 'sine']],
  yakumanGold: [[130.81, .02, .54, .09, 'triangle'], [261.63, .10, .46, .07, 'triangle'],
    [523.25, .17, .42, .05, 'sine']],
  chinroutou: [[130.81, 0, .55, .16, 'triangle'], [196, .04, .48, .10, 'sine'],
    [261.63, .1, .44, .12, 'triangle'], [392, .18, .40, .09, 'sine'],
    [523.25, .18, .40, .08, 'triangle']],
  tenhou: [[783.99, 0, .21, .10, 'triangle'], [1174.66, .05, .20, .09, 'sine'],
    [987.77, .10, .24, .08, 'triangle'], [1567.98, .15, .30, .08, 'sine'],
    [1975.53, .21, .36, .07, 'sine'], [1046.5, .21, .37, .08, 'triangle']],
}

const lateToleranceMs = 60

export function createAudio(enabled: () => boolean) {
  let output: GainNode | undefined
  const activeTones = new Map<OscillatorNode, GainNode>()

  function releaseTone(tone: OscillatorNode, gain: GainNode, stop: boolean) {
    activeTones.delete(tone)
    tone.onended = null
    if (stop) {
      try { tone.stop() } catch {}
    }
    try { tone.disconnect() } catch {}
    try { gain.disconnect() } catch {}
  }

  const lifecycle = new AudioLifecycle({
    enabled,
    release(reason) {
      for (const [tone, gain] of activeTones) releaseTone(tone, gain, true)
      if (reason === 'replace' && output) {
        const previousOutput = output
        output = undefined
        try { previousOutput.disconnect() } catch {}
      }
    },
  })

  function playNotes(generation: number, chord: Note[], delay: number, level = 1, attack?: number) {
    lifecycle.play(generation, delay * 1000 + lateToleranceMs, (context, elapsedMs) => {
      if (!output) {
        const gain = context.createGain()
        gain.connect(context.destination)
        output = gain
      }
      const cueStart = context.currentTime + Math.max(0, delay - elapsedMs / 1000)
      for (const [pitch, offset, duration, volume, type] of chord) {
        const start = cueStart + offset
        const end = start + duration
        const attackEnd = start + Math.min(attack ?? .008, duration * .5)
        const tone = context.createOscillator()
        const gain = context.createGain()
        try {
          tone.type = type
          tone.frequency.value = pitch
          gain.gain.setValueAtTime(.001, start)
          gain.gain.exponentialRampToValueAtTime(volume * level, attackEnd)
          if (attack === undefined) gain.gain.exponentialRampToValueAtTime(.001, end)
          else gain.gain.linearRampToValueAtTime(0, end)
          tone.connect(gain).connect(output)
          activeTones.set(tone, gain)
          tone.onended = () => releaseTone(tone, gain, false)
          tone.start(start)
          tone.stop(end)
        } catch {
          releaseTone(tone, gain, true)
        }
      }
    })
  }

  return {
    lifecycle,
    play(generation: number, cue: Cue, delay = 0) {
      playNotes(generation, notes[cue], delay)
    },
    playWin(generation: number, profile: WinProfile, drawDelay: number) {
      const chord = profile.accentCue ? [...notes[profile.cue], ...notes[profile.accentCue]] : notes[profile.cue]
      const combinedPeak = chord.reduce((total, [, , , volume]) => total + volume, 0)
      const gain = Math.min(1, profile.soundPeak / combinedPeak)
      playNotes(generation, chord, drawDelay + profile.soundDelay, gain, profile.soundAttack)
    },
  }
}
