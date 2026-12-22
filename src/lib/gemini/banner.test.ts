import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateWelcomeBannerImage } from './banner'

const mockCreate = vi.fn()

vi.mock('server-only', () => ({}))
vi.mock('@/lib/gemini/adapter', () => ({
  getGeminiClient: () => ({ interactions: { create: mockCreate, get: vi.fn() } }),
  extractImageBufferFromInteraction: ({
    interaction,
  }: {
    interaction: { output_image?: { data: string } }
  }) =>
    interaction.output_image
      ? {
          buffer: Buffer.from(interaction.output_image.data, 'base64'),
          mimeType: 'image/jpeg',
        }
      : null,
}))

const params = { prompt: 'a banner', images: [{ data: 'cmVm', mimeType: 'image/jpeg' }] }

describe('generateWelcomeBannerImage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('asks for a 16:9 JPEG that Google does not store', async () => {
    mockCreate.mockResolvedValue({
      status: 'completed',
      output_image: { data: Buffer.from('img').toString('base64') },
    })

    const result = await generateWelcomeBannerImage(params)

    expect(result).toEqual({ ok: true, buffer: Buffer.from('img') })
    expect(mockCreate.mock.calls[0][0]).toMatchObject({
      model: 'gemini-nano-banana-3',
      store: false,
      input: [
        { type: 'image', data: 'cmVm', mime_type: 'image/jpeg' },
        { type: 'text', text: 'a banner' },
      ],
      response_format: {
        type: 'image',
        mime_type: 'image/jpeg',
        aspect_ratio: '16:9',
        image_size: '1K',
      },
    })
  })

  it('says Gemini would not draw it when no image comes back', async () => {
    mockCreate.mockResolvedValue({ status: 'completed' })

    const result = await generateWelcomeBannerImage(params)

    expect(result).toEqual({ ok: false, error: expect.stringMatching(/wouldn.t draw/i) })
  })

  it('does not blame the description when the model is missing', async () => {
    mockCreate.mockRejectedValue(Object.assign(new Error('Model not found'), { status: 404 }))

    const result = await generateWelcomeBannerImage(params)

    expect(result).toEqual({ ok: false, error: 'Model not found' })
  })
})
