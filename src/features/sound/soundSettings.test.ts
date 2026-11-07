// @vitest-environment jsdom
// The settings come with the window's registry, which reads the page's address.
import { describe, expect, it } from 'vitest'
import { SETTING_REGISTRY } from '@/features/settings/registry'

const audio = SETTING_REGISTRY.filter(descriptor => descriptor.section === 'audio')

describe('Project Settings › Audio', () => {
  it('sets each sound class: its volume, its count and the rule past it', () => {
    expect(audio.map(descriptor => descriptor.path)).toEqual(
      ['master', 'music', 'sfx', 'voice'].flatMap(group => [
        `audio.${group}.volume`,
        `audio.${group}.maxCount`,
        `audio.${group}.rule`,
      ]),
    )
  })

  it('offers no limit to the classes under Master, never to Master itself', () => {
    const counts = (group: string) =>
      audio.find(descriptor => descriptor.path === `audio.${group}.maxCount`)?.options ?? []
    expect(counts('master').some(option => option.value === 0)).toBe(false)
    expect(counts('music')[0]).toMatchObject({ value: 0, labelKey: 'sound.settings.noLimit' })
  })

  it('starts each row from its default', () => {
    const fallback = (path: string) =>
      audio.find(descriptor => descriptor.path === path)?.source.fallback
    expect(fallback('audio.master.maxCount')).toBe(32)
    expect(fallback('audio.sfx.maxCount')).toBe(0)
    expect(fallback('audio.voice.volume')).toBe(1)
    expect(fallback('audio.music.rule')).toBe('stopFarthestThenOldest')
  })
})
