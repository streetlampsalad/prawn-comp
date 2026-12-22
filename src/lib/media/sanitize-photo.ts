/**
 * Strips all EXIF/location/device metadata from a photo and resizes it to max 1600px
 * by re-encoding onto an HTMLCanvasElement as a fresh JPEG blob (Issue #5).
 */
export async function sanitizeAndShrinkPhoto(file: File): Promise<{
  blob: Blob
  mimeType: string
}> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const objectUrl = URL.createObjectURL(file)
    img.onload = () => {
      URL.revokeObjectURL(objectUrl)
      const maxDim = 1600
      let width = img.naturalWidth || img.width
      let height = img.naturalHeight || img.height
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width)
          width = maxDim
        } else {
          width = Math.round((width * maxDim) / height)
          height = maxDim
        }
      }
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) {
        reject(new Error('Could not initialize image canvas.'))
        return
      }
      // JPEG has no transparency, which would otherwise turn black.
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(img, 0, 0, width, height)
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Failed to encode resized photo.'))
            return
          }
          resolve({ blob, mimeType: 'image/jpeg' })
        },
        'image/jpeg',
        0.85,
      )
    }
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      reject(new Error('Could not decode image file.'))
    }
    img.src = objectUrl
  })
}
