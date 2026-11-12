import { describe, expect, it } from 'vitest'
import { TRANSLATIONS } from '@/i18n'
import { i18n } from '@/i18n/i18n'
import { createComponent } from '@/model/factory'
import { componentBlocked, componentWaitsOn } from './componentNeeds'

const t = i18n.getFixedT('fr')

describe('what a component’s field waits on', () => {
  it('waits on « Actif » for every field while the component is off', () => {
    const off = { ...createComponent('oscillator'), enabled: false }
    for (const key of ['offset', 'period'])
      expect(componentBlocked(t, off, key)).toBe('Activez d’abord « Actif ».')
    const script = { ...createComponent('script', { source: 'Scripts/A.ts' }), enabled: false }
    expect(componentWaitsOn(script, 'source')).toEqual(componentWaitsOn(off, 'offset'))
  })

  it('waits on an offset for the period of a swing that goes nowhere', () => {
    const still = createComponent('oscillator', { offset: [0, 0, 0] })
    expect(componentBlocked(t, still, 'period')).toBe('Changez d’abord « Décalage (m) ».')
    expect(componentWaitsOn(still, 'offset')).toBeUndefined()
    expect(componentWaitsOn(createComponent('oscillator'), 'period')).toBeUndefined()
  })

  it('waits on a file for the settings of a script that runs none', () => {
    const none = createComponent('script', { speed: 3 })
    expect(componentBlocked(t, none, 'speed')).toMatch(
      /^Choisissez d’abord un script dans « Fichier »/,
    )
    // The file itself is the way out.
    expect(componentWaitsOn(none, 'source')).toBeUndefined()
    expect(
      componentWaitsOn(createComponent('script', { source: 'Scripts/A.ts', speed: 3 }), 'speed'),
    ).toBeUndefined()
  })

  it('waits on a grid listed for how a streaming source reads its list', () => {
    const none = createComponent('streamingSource')
    expect(componentWaitsOn(none, 'targetBehavior')).toEqual({
      turn: 'change',
      names: [{ field: 'targetGrids', scope: 'objects.streamingSource' }],
    })
    expect(componentWaitsOn(none, 'priority')).toBeUndefined()
    const listed = createComponent('streamingSource', { targetGrids: ['MainGrid'] })
    expect(componentWaitsOn(listed, 'targetBehavior')).toBeUndefined()
  })

  it('leaves a turning rotator alone', () => {
    expect(componentWaitsOn(createComponent('rotator'), 'speed')).toBeUndefined()
  })

  it('names its own sentence in both reference languages, the key being no literal of a `t()`', () => {
    const wait = componentWaitsOn(createComponent('script', { speed: 3 }), 'speed')
    expect(wait).toEqual({ own: 'game.needs.script' })
    expect(TRANSLATIONS.fr.game.needs.script).toMatch(/^Choisissez d’abord un script/)
    expect(TRANSLATIONS.en.game.needs.script).toMatch(/^Choose a script in “File” first/)
  })
})
