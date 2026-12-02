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
const pinV4Images = import.meta.glob<string>('../comparison/pin-v4/pin*.svg', {
  eager: true, query: '?url', import: 'default',
})

function originalV2WithPinImages(pinImages: Record<string, string>) {
  const images = { ...comparisonImages }
  for (const [path, url] of Object.entries(pinImages)) {
    const fileName = path.slice(path.lastIndexOf('/') + 1)
    images[`../comparison/original-v2/${fileName}`] = url
  }
  return images
}

export const originalV2WithPinV3 = originalV2WithPinImages(pinV3Images)
export const originalV2WithPinV4 = originalV2WithPinImages(pinV4Images)
