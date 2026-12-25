import { trackShare } from './analytics'
import type { selectWinProfile } from './celebration'
import type { WinResult } from './game'

type Profile = ReturnType<typeof selectWinProfile>

async function renderImage(hand: HTMLElement, profile: Profile, title: string, detail: string) {
  const tiles = [...hand.querySelectorAll('img')]
  await Promise.all(tiles.map(tile => tile.decode()))
  const canvas = document.createElement('canvas')
  canvas.width = 1200
  canvas.height = 630
  const context = canvas.getContext('2d')!
  const font = getComputedStyle(document.body).fontFamily
  context.fillStyle = '#01491c'
  context.fillRect(0, 0, 1200, 630)
  context.textAlign = 'center'
  context.textBaseline = 'middle'
  context.fillStyle = '#fff'
  context.font = 'bold 42px ' + font
  context.fillText('Mahjong5', 600, 57)
  context.font = '28px ' + font
  context.fillText('https://akiplaylab.github.io/mahjong5/', 600, 584)

  const frame = getComputedStyle(document.querySelector('.win-cut-in-text')!)
  const border = frame.getPropertyValue('--cut-border')
  context.shadowColor = border || profile.palette[1]
  context.shadowBlur = 42 * profile.glow
  context.fillStyle = '#142620'
  context.beginPath()
  context.roundRect(100, 112, 1000, 212, 26)
  context.fill()
  context.shadowBlur = 0
  if (border) {
    context.strokeStyle = border
    context.lineWidth = 4
    context.stroke()
  }
  context.fillStyle = profile.palette[0]
  context.font = '900 76px ' + font
  context.fillText(title || 'ツモ！', 600, 179)
  context.fillStyle = '#fff'
  context.font = 'bold 38px ' + font
  context.fillText(detail, 600, 267, 940)

  const width = Math.min(126, Math.floor(990 / tiles.length))
  const height = width / .75
  let x = (1200 - (width + 6) * tiles.length - 20) / 2
  for (const tile of tiles) {
    if (tile.parentElement!.classList.contains('drawn')) x += 26
    context.drawImage(tile, x, 449 - height / 2, width, height)
    x += width + 6
  }
  return new Promise<File>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(new File([blob], 'Mahjong5.png', { type: 'image/png' }))
      else reject()
    }, 'image/png')
  })
}

export function createShare(hand: HTMLElement) {
  const button = document.querySelector<HTMLButtonElement>('#share')!
  let current: { file: File; win: WinResult; size: number } | undefined
  let generation = 0

  function clear() {
    generation++
    current = undefined
    button.hidden = button.disabled = true
  }

  async function prepare(win: WinResult, profile: Profile, title: string, detail: string) {
    clear()
    button.hidden = false
    const id = generation
    try {
      const file = await renderImage(hand, profile, title, detail)
      if (generation !== id) return
      current = { file, win, size: hand.childElementCount }
      button.disabled = false
    } catch {
      if (generation === id) alert('和了画像を作成できませんでした。')
    }
  }

  button.onclick = async () => {
    const result = current
    if (!result || button.disabled) return
    const { file, win, size } = result
    const data = { files: [file] }
    button.disabled = true
    try {
      trackShare('share_click', size, win)
      if (typeof navigator.share === 'function' && navigator.canShare?.(data)) {
        await navigator.share(data)
        trackShare('share', size, win)
      } else {
        const link = document.createElement('a')
        link.href = URL.createObjectURL(file)
        link.download = file.name
        link.click()
        setTimeout(() => URL.revokeObjectURL(link.href), 60000)
        trackShare('save_image', size, win)
      }
    } catch (error) {
      if (current === result && !(error instanceof DOMException && error.name === 'AbortError')) {
        alert('和了画像を共有できませんでした。')
      }
    } finally {
      if (current === result) button.disabled = false
    }
  }
  return { clear, prepare }
}
