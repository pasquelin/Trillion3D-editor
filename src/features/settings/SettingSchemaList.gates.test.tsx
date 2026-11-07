// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { useSettingsDraft } from '@/stores/settingsDraft'
import { fieldWords } from './fieldWords'
import { GateContext } from './gates/gateContext'
import { gateKey } from './gates/gate'
import { SettingSchemaList } from './SettingSchemaList'

const FIELDS: Record<string, FieldSchema> = {
  sw: { type: 'boolean', default: true },
  menu: { type: 'string', enum: ['a', 'b'], default: 'a' },
  bounded: { type: 'number', minimum: 0, maximum: 10, default: 1 },
  free: { type: 'number', default: 1 },
  word: { type: 'string', default: 'x' },
  awake: { type: 'boolean', default: true },
}

const KEY = 'settings.gates.testReason'
const WHY = 'Activez d’abord le maître.'
i18n.addResourceBundle(
  'fr',
  'translation',
  { settings: { gates: { testReason: WHY } } },
  true,
  true,
)

const greyed = new Map(
  ['sw', 'menu', 'bounded', 'free', 'word'].map(name => [gateKey('settings', name), KEY]),
)

const draw = (reasons: ReadonlyMap<string, string> = greyed) =>
  render(
    <GateContext.Provider value={reasons}>
      <SettingSchemaList
        fields={FIELDS}
        source="settings"
        scope="project"
        section="world"
        words={fieldWords('world')}
      />
    </GateContext.Provider>,
  )

const staged = () => useSettingsDraft.getState().staged
const nameOf = (control: Element | null) => control?.getAttribute('data-sc')

/** The holder a greyed control stands in: what the pointer and a screen reader meet. */
const holderOf = (control: Element) => control.closest('[aria-disabled="true"]')

/** The control of the line a field's name stands on. */
const controlOf = (name: string) => {
  const control = document.getElementById(`setting-engine.project.${name}`)
  if (!control) throw new Error(`no control for ${name}`)
  return control
}

describe('a project’s line the open level sets for itself', () => {
  const level = { settings: { engine: { values: { sw: false } } } }
  const list = (scope: 'project' | 'level') => (
    <SettingSchemaList
      fields={FIELDS}
      source="settings"
      scope={scope}
      section="world"
      words={fieldWords('world')}
    />
  )

  beforeEach(() => {
    useSettingsDraft.setState({ staged: {} })
    useProjectStore.setState({ project: null })
    useLevelStore.setState({
      level,
    } as unknown as Parameters<typeof useLevelStore.setState>[0]) // only what the list reads
  })
  afterEach(() => useLevelStore.setState({ level: null }))

  it('stays editable at the project, and says the open level imposes its own value', () => {
    render(list('project'))
    expect(holderOf(controlOf('sw'))).toBeNull()
    expect(
      screen.getByText(new RegExp(i18n.t('settings.gates.levelOverrides').slice(0, 20))),
    ).toBeTruthy()
    expect(
      document.getElementById('setting-engine.project.awake-help')?.textContent ?? '',
    ).not.toContain(i18n.t('settings.gates.levelOverrides'))
    fireEvent.click(controlOf('sw'))
    expect(staged()['engine.project.sw']).toBeDefined()
  })

  it('stops saying so once the level’s own value is staged away', () => {
    useSettingsDraft.setState({
      staged: {
        'engine.level.sw': {
          section: 'world',
          value: null,
          target: {
            action: 'engine.setSettings',
            input: { scope: 'level' },
            field: ['values', 'sw'],
          },
        },
      },
    })
    render(list('project'))
    expect(
      screen.queryByText(new RegExp(i18n.t('settings.gates.levelOverrides').slice(0, 20))),
    ).toBeNull()
  })

  it('stays open at the level, which is where it is changed', () => {
    render(list('level'))
    const control = document.getElementById('setting-engine.level.sw')
    if (!control) throw new Error('no line')
    expect(holderOf(control)).toBeNull()
    fireEvent.click(control)
    expect(staged()['engine.level.sw']).toBeDefined()
  })
})

describe('a settings line whose option waits on another', () => {
  beforeEach(() => {
    useSettingsDraft.setState({ staged: {} })
    useProjectStore.setState({ project: null })
  })

  it('wears aria-disabled and the reason, never the native attribute', () => {
    draw()
    for (const name of ['sw', 'menu', 'bounded', 'free', 'word']) {
      const control = controlOf(name)
      expect(control.hasAttribute('disabled')).toBe(false)
      const holder = holderOf(control)
      expect(holder?.getAttribute('data-tooltip-content')).toBe(WHY)
    }
  })

  it('stands in an inert holder, so neither the pointer nor the keyboard reaches it', () => {
    draw()
    expect(controlOf('menu').closest('[inert]')).not.toBeNull()
    // The reason has to stay readable from the keyboard: the holder keeps a stop in the tab order.
    expect(holderOf(controlOf('menu'))?.getAttribute('tabindex')).toBe('0')
  })

  it('takes no change, whatever reaches the control', () => {
    draw()
    fireEvent.click(controlOf('sw'))
    fireEvent.change(controlOf('menu'), { target: { value: 'b' } })
    fireEvent.change(controlOf('bounded'), { target: { value: '7' } })
    fireEvent.change(controlOf('free'), { target: { value: '7' } })
    fireEvent.change(controlOf('word'), { target: { value: 'y' } })
    fireEvent.blur(controlOf('word'))
    expect(staged()).toEqual({})
  })

  it('takes no restore either', () => {
    useProjectStore.setState({
      project: { engine: { values: { sw: false } } },
    } as unknown as Parameters<typeof useProjectStore.setState>[0]) // only what the list reads
    draw()
    const restores = screen.getAllByRole('button', { name: /Sw$/ })
    expect(restores).toHaveLength(1)
    const restore = restores[0]
    if (!restore) throw new Error('no restore')
    expect(restore.getAttribute('aria-disabled')).toBe('true')
    fireEvent.click(restore)
    expect(staged()).toEqual({})
  })

  it('wears the reason on its name too, which labels nothing while it is greyed', () => {
    draw()
    const name = screen.getByText('Sw')
    expect(name.closest('[data-tooltip-content]')?.getAttribute('data-tooltip-content')).toBe(WHY)
    expect(name.closest('label')).toBeNull()
  })

  it('leaves a line that waits on nothing as it was', () => {
    draw()
    const control = controlOf('awake')
    expect(holderOf(control)).toBeNull()
    fireEvent.click(control)
    expect(staged()['engine.project.awake']?.value).toBe(false)
    expect(nameOf(control)).toBeTruthy()
  })

  it('wakes as soon as nothing holds it back', () => {
    const view = draw()
    expect(holderOf(controlOf('sw'))).not.toBeNull()
    view.rerender(
      <GateContext.Provider value={new Map()}>
        <SettingSchemaList
          fields={FIELDS}
          source="settings"
          scope="project"
          section="world"
          words={fieldWords('world')}
        />
      </GateContext.Provider>,
    )
    expect(holderOf(controlOf('sw'))).toBeNull()
    fireEvent.click(controlOf('sw'))
    expect(staged()['engine.project.sw']?.value).toBe(false)
  })
})
