const storagePrefix = import.meta.env.MODE === 'pages-test'
  ? `mahjong5.test.pr-${import.meta.env.VITE_TEST_PR || 'local'}.`
  : 'mahjong5.'

export function storageKey(key: string) {
  return storagePrefix + key
}

export function read(key: string) {
  try { return localStorage.getItem(storageKey(key)) } catch { return null }
}

export function save(key: string, value: string) {
  try { localStorage.setItem(storageKey(key), value) } catch {}
}
