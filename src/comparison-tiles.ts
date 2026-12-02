export const originalImages = import.meta.glob<string>('../comparison/original-v1/*.svg', {
  eager: true, query: '?url', import: 'default',
})
