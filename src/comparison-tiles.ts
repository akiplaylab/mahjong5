export const comparisonImages = import.meta.glob<string>([
  '../comparison/original-v1/*.svg',
  '../comparison/original-v2/*.svg',
  '!../comparison/original-v2/ji6.svg',
], {
  eager: true, query: '?url', import: 'default',
})
comparisonImages['../comparison/original-v2/ji6.svg'] = import.meta.env.BASE_URL + 'assets/ji6-original-v2.svg'

const pinV3Images = import.meta.glob<string>('../comparison/pin-v3/pin*.svg', {
  eager: true, query: '?url', import: 'default',
})
export const originalV2WithPinV3 = {
  ...comparisonImages,
  ...Object.fromEntries(Object.entries(pinV3Images).map(([path, url]) => [path.replace('/pin-v3/', '/original-v2/'), url])),
}
