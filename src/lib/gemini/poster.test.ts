import { beforeEach, describe, expect, it, vi } from 'vitest'
import { generateResultsPosterImage } from './poster'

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

describe('generateResultsPosterImage', () => {
  beforeEach(() => vi.clearAllMocks())

  it('asks for a 2K 9:16 JPEG, thinking hard, that Google does not store', async () => {
    mockCreate.mockResolvedValue({
      status: 'completed',
      output_image: { data: Buffer.from('img').toString('base64') },
    })

    const result = await generateResultsPosterImage({ prompt: 'a poster', images: [] })

    expect(result).toEqual({ ok: true, buffer: Buffer.from('img') })
    expect(mockCreate.mock.calls[0][0]).toMatchObject({
      model: 'gemini-nano-banana-3',
      store: false,
      generation_config: { thinking_level: 'high' },
      response_format: { aspect_ratio: '9:16', image_size: '2K', mime_type: 'image/jpeg' },
    })
  })
})
