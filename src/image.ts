// Client-side downscaling of a photo before uploading it to /api/scan.

const MAX_SIDE = 1600
const QUALITY = 0.8

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('Could not read that image'))
    }
    img.src = url
  })
}

/**
 * Resizes the image so its long side is at most 1600px and re-encodes it as
 * JPEG (~0.8). Returns base64 without the data: prefix. Browsers apply the
 * EXIF orientation when decoding into an <img>, so phone photos come out upright.
 */
export async function downscaleToJpeg(file: File): Promise<{ base64: string; mimeType: string }> {
  const img = await loadImage(file)
  const w = img.naturalWidth
  const h = img.naturalHeight
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas not available')
  ctx.fillStyle = '#fff' // transparent PNGs would turn black in JPEG
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const dataUrl = canvas.toDataURL('image/jpeg', QUALITY)
  return { base64: dataUrl.slice(dataUrl.indexOf(',') + 1), mimeType: 'image/jpeg' }
}
