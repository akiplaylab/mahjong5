import type { WinResult, challengeRank } from './game'

export const winCutInDuration = 2500
const confettiColors = ['#ffce64', '#ff8bac', '#91dfba', '#80caff', '#e3b2ff', '#fff2b2']
const basicConfetti = { count: 28, spread: .84, duration: 760, waves: 1, colors: confettiColors }
export const challengeConfetti = {
  win: basicConfetti,
  twoHan: basicConfetti,
  threeHan: { ...basicConfetti, count: 36, spread: .93, duration: 850 },
  mangan: { ...basicConfetti, count: 44, spread: 1, duration: 920, waves: 2 },
  haneman: { ...basicConfetti, count: 56, spread: 1.05, duration: 1000, waves: 2 },
  baiman: { ...basicConfetti, count: 68, spread: 1.10, duration: 1090, waves: 2 },
  sanbaiman: { ...basicConfetti, count: 76, spread: 1.12, duration: 1150, waves: 2 },
  yakuman: {
    count: 84, spread: 1.14, duration: 1220, waves: 3,
    colors: ['#ffd066', '#fff2ad', '#ffad61', '#fff8e1', '#c4a2ff'],
  },
} satisfies Record<ReturnType<typeof challengeRank>, typeof basicConfetti>

type Stage = WinResult['celebration']
type WinCue = 'win' | 'win1' | 'win2' | 'win3' | Exclude<Stage, number>
type Profile = {
  count: number
  spread: number
  rise: number
  size: number
  rays: number
  glow: number
  duration: number
  soundDelay: number
  soundAttack: number
  soundPeak: number
  visualDelay: number
  particleDelay: number
  palette: readonly [string, string, ...string[]]
  symbols: readonly [string, ...string[]]
  cue: WinCue
}

const base: Profile = {
  count: 12, spread: .68, rise: 0, size: 3.1, rays: 0, glow: .34, duration: 1350,
  soundDelay: .19, soundAttack: .11, soundPeak: .22, visualDelay: .045, particleDelay: 240,
  palette: ['#fff6c7', '#ffcf69'], symbols: ['✦', '★'], cue: 'win',
}

const profiles = {
  1: {},
  2: { glow: .43, cue: 'win1' },
  3: { glow: .54, spread: .76, cue: 'win2', palette: ['#fff6c7', '#8df1c9'] },
  4: { glow: .62, spread: .82, rays: .17, cue: 'win3', palette: ['#fff5c2', '#8cecd2'] },
  mangan: { count: 16, spread: .87, size: 3.7, rays: .23, glow: .65, duration: 1450, cue: 'mangan' },
  haneman: { count: 20, spread: .95, size: 4.4, rays: .32, glow: .74, duration: 1500, cue: 'haneman',
    palette: ['#e3fff1', '#6ef0bd', '#ffeaa3'] },
  baiman: { count: 26, spread: 1.07, size: 5.2, rays: .43, glow: .86, duration: 1550, cue: 'baiman',
    palette: ['#f4e7ff', '#c8a1ff', '#81f4ee', '#ffdb84'] },
  sanbaiman: { count: 32, spread: 1.15, size: 5.8, rays: .48, glow: .93, duration: 1600, cue: 'sanbaiman',
    palette: ['#fff2cb', '#ff9ee2', '#8bf6ff', '#ffd275'] },
  tenhou: { count: 40, spread: 1.12, rise: -.28, size: 6.1, rays: .45, glow: 1, duration: 1650, cue: 'tenhou',
    palette: ['#fff4dc', '#ffd881', '#ff99bf', '#9dffca', '#86daff', '#c7a5ff'], symbols: ['★', '✦', '✧'] },
  chinroutou: { count: 36, spread: 1.04, rise: .15, size: 6.1, rays: .58, glow: 1, duration: 1650,
    cue: 'chinroutou', palette: ['#fff8d7', '#ffcc64', '#ffe6a1'], symbols: ['◆', '✦', '▪'] },
} satisfies Record<Stage, Partial<Profile>>

export function selectWinProfile(win: Pick<WinResult, 'celebration' | 'yaku'>) {
  const stage = Object.hasOwn(profiles, win.celebration) ? win.celebration : 4
  const profile: Profile = { ...base, ...profiles[stage] }
  const double = stage === 'tenhou' && win.yaku.includes('清老頭')
  return {
    ...profile,
    palette: double ? ['#fff1af', '#ffbd49', ...profile.palette] : profile.palette,
    rays: double ? profiles.chinroutou.rays : profile.rays,
    count: Math.min(44, profile.count + (double ? 4 : 0)),
    stage: double ? 'double-yakuman' : stage,
    accentCue: double ? 'yakumanGold' as const : undefined,
  }
}
