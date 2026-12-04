/**
 * Shrink a picked photo and return it as a JPEG data URL, small enough to keep
 * a handful in localStorage. A production app would upload the original.
 */
export function fileToDataUrl(file: File, maxSide = 900, quality = 0.7): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, maxSide / Math.max(img.width, img.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.round(img.width * scale)
      canvas.height = Math.round(img.height * scale)
      canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
      URL.revokeObjectURL(url)
      resolve(canvas.toDataURL('image/jpeg', quality))
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read that photo'))
    }
    img.src = url
  })
}

/** Bundled sample photo, e.g. samplePhoto('a-heavy-1'). */
export const samplePhoto = (name: string) => `${import.meta.env.BASE_URL}photos/${name}.jpg`
