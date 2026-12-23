import { describe, expect, it } from 'vitest'
import {
  GEMINI_MODELS,
  buildJudgeGenerationConfig,
  buildJudgeVideoSettings,
  normalizeModelId,
} from './models'

describe('normalizeModelId', () => {
  it('strips the models/ prefix and whitespace, case-insensitively', () => {
    expect(normalizeModelId('models/gemini-3.8-flash')).toBe('gemini-3.8-flash')
    expect(normalizeModelId('  Models/gemini-helium \n')).toBe('gemini-helium')
    expect(normalizeModelId('gemini-3.8-flash')).toBe('gemini-3.8-flash')
  })

  it('returns an empty string for missing input', () => {
    expect(normalizeModelId(null)).toBe('')
    expect(normalizeModelId(undefined)).toBe('')
  })
})

describe('GEMINI_MODELS', () => {
  it('never names a retired model', () => {
    const retired = ['gemini-omni-1.1-flash', 'gemini-4-argon']
    for (const id of Object.values(GEMINI_MODELS)) {
      expect(retired).not.toContain(id)
    }
  })

  it('keeps the grounded Location Briefing off Lite models, which reject Search plus Maps', () => {
    expect(GEMINI_MODELS.locationBriefing).not.toMatch(/lite/i)
  })

  it('uses Omni 1.2 for video', () => {
    expect(GEMINI_MODELS.video).toBe('gemini-omni-1.2-flash')
  })
})

describe('buildJudgeGenerationConfig', () => {
  it('asks for deep thinking', () => {
    expect(buildJudgeGenerationConfig(GEMINI_MODELS.judgeDefault)).toEqual({
      thinking_level: 'high',
    })
    expect(buildJudgeGenerationConfig('models/gemini-3.8-flash')).toEqual({
      thinking_level: 'high',
    })
  })

  it('asks for detailed video', () => {
    expect(buildJudgeVideoSettings(GEMINI_MODELS.judgeDefault)).toEqual({ resolution: 'high' })
  })

  it('leaves both out for Gemini 2.x, which does not take them', () => {
    expect(buildJudgeGenerationConfig('gemini-2.5-pro')).toBeUndefined()
    expect(buildJudgeVideoSettings('models/gemini-2.5-pro')).toEqual({})
  })
})
