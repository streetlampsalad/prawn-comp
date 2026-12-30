import 'server-only'
import sharp from 'sharp'

/** A small JPEG of a stored picture, so that many of them fit in one AI request. */
export async function shrinkToJpeg(input: Buffer, maxSide = 768): Promise<Buffer> {
  return sharp(input)
    .resize({ width: maxSide, height: maxSide, fit: 'inside', withoutEnlargement: true })
    // JPEG has no transparency, which would otherwise turn black.
    .flatten({ background: '#fff' })
    .jpeg({ quality: 85 })
    .toBuffer()
}
