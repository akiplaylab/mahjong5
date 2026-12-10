const storagePrefix = import.meta.env.MODE === 'pages-test'
  ? `mahjong5.test.pr-${import.meta.env.VITE_TEST_PR || 'local'}.`
  : 'mahjong5.'

export function read(key: string) {
  try { return localStorage.getItem(storagePrefix + key) } catch { return null }
}

export function save(key: string, value: string) {
  try { localStorage.setItem(storagePrefix + key, value) } catch {}
}
