// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import {
  act,
  cleanup,
  fireEvent,
  render,
  scElement,
  screen,
  tips,
  typeOnSlider,
  within,
} from '@/testing/library-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PropertyClipboard } from '@/components/PropertyClipboard'
import { heldEditGesture } from '@/core/gesture'
import type { EngineSchema, FieldSchema } from '@/engine/engineSchema'
import { i18n } from '@/i18n/i18n'
import schemaJson from '../../../public/engine/schema.json'
import { fieldWords } from './fieldWords'
import { clipboardFieldOf, SchemaForm } from './SchemaForm'

// Each row drawn, counted by the clipboard every row is wrapped in.
vi.mock('@/components/PropertyClipboard', async importOriginal => {
  const real = await importOriginal<typeof import('@/components/PropertyClipboard')>()
  return { ...real, PropertyClipboard: vi.fn(real.PropertyClipboard) }
})

const FIELDS: Record<string, FieldSchema> = {
  near: { type: 'number', minimum: 0, maximum: 10 },
  far: { type: 'number', minimum: 0, maximum: 10 },
  holdout: { type: 'boolean' },
}
const onChange = () => undefined
const words = fieldWords('objects.Mesh')

const form = (values: Record<string, unknown>) => (
  <SchemaForm fields={FIELDS} values={values} onChange={onChange} scId="test" words={words} />
)

describe('an engine form while one of its values is scrubbed', () => {
  it('redraws the row that changed and none other, nothing at all for the same values', () => {
    const drawn = () => vi.mocked(PropertyClipboard).mock.calls.length
    const values = { near: 1, far: 2 }
    const view = render(form(values))
    expect(drawn()).toBe(3)

    view.rerender(form(values))
    expect(drawn()).toBe(3)

    view.rerender(form({ ...values, far: 3 }))
    expect(drawn()).toBe(4)
    expect(vi.mocked(PropertyClipboard).mock.calls.at(-1)?.[0].property).toBe('test.far')
  })

  it('is handed one words object per scope', () => {
    expect(fieldWords('objects.Mesh')).toBe(words)
  })
})

describe('an engine form’s choices', () => {
  const side: Record<string, FieldSchema> = {
    side: { type: 'string', enum: ['front', 'back', 'double'], default: 'double' },
  }
  const scope = fieldWords('objects.test')
  const draw = (fields: Record<string, FieldSchema>, values: Record<string, unknown> = {}) =>
    render(
      <SchemaForm fields={fields} values={values} onChange={onChange} scId="t" words={scope} />,
    )

  i18n.addResourceBundle(
    'fr',
    'translation',
    {
      engineFields: {
        values: { objects: { test: { side: { front: 'Avant', double: 'Les deux' } } } },
        valueHints: { objects: { test: { side: { double: 'Le dos est dessiné aussi.' } } } },
        objects: { test: { side: 'Quelles faces sont dessinées.' } },
      },
    },
    true,
    true,
  )

  it('are the reader’s words, the stored value unchanged, the word missing shown as stored', () => {
    draw(side)

    const options = screen.getAllByRole('option')
    expect(options.map(one => one.textContent)).toEqual(['Avant', 'back', 'Les deux'])
    expect(options.map(one => one.getAttribute('value'))).toEqual(['front', 'back', 'double'])
  })

  it('explain the one in hand after what the row does', () => {
    draw(side)

    expect(tips()).toContain('Quelles faces sont dessinées. Le dos est dessiné aussi.')
  })

  it('stay with what the row does when the one in hand needs no sentence', () => {
    draw(side, { side: 'front' })

    expect(tips()).toContain('Quelles faces sont dessinées.')
  })

  // The engine takes these two alone (`2 | 4`): a 3 typed would leave the vehicle refused at Play.
  it('offer a vehicle sound’s strokes as the numbers the engine takes, handing one back', () => {
    const picked = vi.fn()
    // The generated file, read as the editor fetches it.
    const { sound } = (schemaJson as unknown as EngineSchema).objects.vehicle
    const strokes = sound?.properties?.strokes ?? {}
    render(
      <SchemaForm
        fields={{ strokes }}
        values={{}}
        onChange={picked}
        scId="t"
        words={fieldWords('objects.vehicle.soundFields')}
      />,
    )

    const options = screen.getAllByRole('option')
    expect(options.map(one => one.getAttribute('value'))).toEqual(['2', '4'])
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '2' } })
    expect(picked).toHaveBeenCalledWith('strokes', 2)
  })

  // A load priority held as a word (`high`) read « unset » where the engine loads by its mark.
  it('show a word of the load priority’s scale as the number it stands for, never unset', () => {
    // The generated file, read as the editor fetches it.
    const { streamingSource } = (schemaJson as unknown as EngineSchema).objects
    const priority = streamingSource?.priority ?? {}
    render(
      <SchemaForm
        fields={{ priority }}
        values={{ priority: 'high' }}
        onChange={onChange}
        scId="t"
        words={fieldWords('objects.streamingSource')}
      />,
    )

    expect(screen.getByRole('slider').getAttribute('aria-valuenow')).toBe('64')
  })

  // `loadPriorityOf`: none written, the object loads by its parent's, not by the root's 128.
  it('say that a value left unwritten follows the parent’s', () => {
    const priority: FieldSchema = {
      anyOf: [{ type: 'integer', minimum: 0, maximum: 255 }],
      inherited: true,
    }
    render(
      <SchemaForm
        fields={{ priority }}
        values={{}}
        onChange={onChange}
        scId="t"
        words={fieldWords('objects.Mesh')}
      />,
    )

    expect(screen.getByRole('textbox').getAttribute('placeholder')).toBe(
      i18n.t('details.inherited'),
    )
    expect(i18n.t('details.inherited')).not.toBe('details.inherited')
  })

  // Two objects, one with none written and one at `high`: the row says they disagree.
  it('say « Multiple Values », not that the value follows the parent’s, for a mixed selection', () => {
    const priority: FieldSchema = {
      anyOf: [{ type: 'integer', minimum: 0, maximum: 255 }],
      inherited: true,
    }
    render(
      <SchemaForm
        fields={{ priority }}
        values={{}}
        mixed={new Set(['priority'])}
        onChange={onChange}
        scId="t"
        words={fieldWords('objects.Mesh')}
      />,
    )

    const field = screen.getByRole('textbox')
    expect(field.getAttribute('placeholder')).toBe(i18n.t('details.multipleValues'))
    // What is typed shows until the field is left, the selection still mixed meanwhile.
    fireEvent.change(field, { target: { value: '12' } })
    expect(field).toHaveProperty('value', '12')
  })
})

describe('an engine form’s numbers', () => {
  const draw = (field: FieldSchema, changed: (name: string, value: unknown) => void = onChange) =>
    render(
      <SchemaForm
        fields={{ amount: field }}
        values={{}}
        onChange={changed}
        scId="t"
        words={words}
      />,
    )
  const slider = () => screen.queryByRole('slider')
  const number = () => screen.queryByRole('spinbutton')

  it('slide where both ends are known', () => {
    draw({ type: 'number', minimum: 0, maximum: 1, default: 0.5 })

    expect(slider()).not.toBeNull()
    expect(number()).toBeNull()
  })

  it('are typed where an end is open', () => {
    draw({ type: 'number', minimum: 0, default: 2 })

    expect(slider()).toBeNull()
    expect(number()).not.toBeNull()
  })

  it('are typed where the range holds too many notches for a track to hit one', () => {
    draw({ type: 'integer', minimum: 0, maximum: 100000, default: 2 })

    expect(slider()).toBeNull()
    expect(number()).not.toBeNull()
  })

  it('slide by the notch their schema names', () => {
    const changed = vi.fn()
    draw({ type: 'number', minimum: 0, maximum: 10, step: 0.05, default: 0.7 }, changed)

    const at = slider()
    if (!at) throw new Error('no slider')
    fireEvent.keyDown(at, { key: 'ArrowRight' })
    fireEvent.keyUp(at, { key: 'ArrowRight' })
    expect(changed).toHaveBeenLastCalledWith('amount', 0.75)
  })

  // A count the engine refuses at 12.5: typed whole, as the slider's notch of 1 gives it.
  it('take a whole number typed in a count that holds none yet', () => {
    const changed = vi.fn()
    draw({ type: 'integer', minimum: 0, maximum: 255 }, changed)

    const field = screen.getByRole('textbox')
    act(() => field.focus())
    fireEvent.change(field, { target: { value: '12.5' } })
    act(() => field.blur())
    expect(changed).toHaveBeenLastCalledWith('amount', 13)
  })

  it('wait for a first value, even with both ends known, where the engine holds none', () => {
    draw({ type: 'number', minimum: 0, maximum: 1 })

    expect(slider()).toBeNull()
    expect(screen.getByRole('textbox')).not.toBeNull()
  })
})

describe('an engine form’s list of numbers', () => {
  const scope = fieldWords('objects.list')
  i18n.addResourceBundle(
    'fr',
    'translation',
    {
      engineFields: {
        channels: { objects: { list: { wind: { 0: 'Vent X', 1: 'Vent Z', 3: 'Vitesse' } } } },
      },
    },
    true,
    true,
  )
  const wind: FieldSchema = {
    type: 'array',
    items: { type: 'number' },
    minItems: 4,
    maxItems: 4,
    minimum: 0,
    step: 0.5,
    default: [1, 1, 0.5, 2],
  }

  it('asks each number its own name, one row each, leaving out what the engine never reads', () => {
    render(<SchemaForm fields={{ wind }} values={{}} onChange={onChange} scId="t" words={scope} />)

    expect(screen.getByRole('spinbutton', { name: 'Vent X' })).not.toBeNull()
    expect(screen.getByRole('spinbutton', { name: 'Vitesse' })).not.toBeNull()
    expect(screen.getAllByRole('spinbutton')).toHaveLength(3)
    expect(screen.queryByRole('textbox')).toBeNull()
  })

  it('writes the whole list back, the other numbers kept, the unnamed one included', () => {
    const changed = vi.fn()
    render(
      <SchemaForm
        fields={{ wind }}
        values={{ wind: [1, 2, 3, 4] }}
        onChange={changed}
        scId="t"
        words={scope}
      />,
    )

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Vitesse' }), {
      target: { value: '7' },
    })

    expect(changed).toHaveBeenCalledWith('wind', [1, 2, 3, 7])
  })

  it('stays a raw list where no number has a name', () => {
    render(
      <SchemaForm
        fields={{ other: wind }}
        values={{}}
        onChange={onChange}
        scId="t"
        words={scope}
      />,
    )

    expect(screen.queryAllByRole('spinbutton')).toHaveLength(0)
    expect(screen.getByRole('textbox')).not.toBeNull()
  })
})

describe('an engine form’s row that waits on another option', () => {
  const WHY = 'Activez d’abord le soleil.'
  const fields: Record<string, FieldSchema> = {
    amount: { type: 'number', minimum: 0, maximum: 1, default: 0.5 },
    free: { type: 'number', minimum: 0, maximum: 1, default: 0.5 },
    far: { type: 'number', minimum: 0, default: 2 },
    on: { type: 'boolean', default: false },
    side: { type: 'string', enum: ['front', 'back'], default: 'front' },
    tint: { type: 'array', format: 'color', items: { type: 'number' }, minItems: 3 },
    wind: { type: 'array', items: { type: 'number' }, minItems: 3, default: [0, 0, 0] },
    name: { type: 'string', default: 'un' },
    unset: { type: 'number', minimum: 0 },
  }
  const everyRowButFree = Object.fromEntries(
    Object.keys(fields)
      .filter(name => name !== 'free')
      .map(name => [name, WHY]),
  )
  const draw = (changed = vi.fn(), values: Record<string, unknown> = {}) => {
    render(
      <SchemaForm
        fields={fields}
        values={values}
        onChange={changed}
        scId="t"
        words={words}
        blocked={everyRowButFree}
      />,
    )
    return changed
  }
  const handle = (name: string) => scElement(`t.${name}`)

  it('is greyed, and says first what to turn on', () => {
    draw()

    for (const name of ['amount', 'far', 'on', 'side', 'tint', 'name', 'unset']) {
      const control = handle(name)?.closest('[aria-disabled="true"]')
      expect(control?.getAttribute('data-tooltip-content'), name).toContain(WHY)
    }
    expect(handle('free')?.closest('[aria-disabled="true"]')).toBeNull()
    expect(screen.getAllByRole('spinbutton').filter(box => box.ariaDisabled !== 'true')).toEqual([])
  })

  it('takes no change, a reset included, and its neighbour still does', () => {
    const changed = draw(vi.fn(), { far: 9, name: 'deux' })

    for (const control of document.querySelectorAll(
      '[aria-disabled="true"] input, input[aria-disabled="true"]',
    ))
      fireEvent.change(control, { target: { value: '0.25' } })
    const sliders = document.querySelectorAll('[aria-disabled="true"] [role="slider"]')
    expect(sliders.length).toBeGreaterThan(0)
    for (const slider of sliders) {
      fireEvent.keyDown(slider, { key: 'ArrowRight' })
      fireEvent.keyUp(slider, { key: 'ArrowRight' })
      expect(() => typeOnSlider(slider, '0.25')).toThrow('the slider opened no field to type in')
    }
    expect(changed).not.toHaveBeenCalled()

    const free = handle('free')
    if (!free) throw new Error('the free row')
    typeOnSlider(free, '0.25')
    expect(changed).toHaveBeenCalledWith('free', 0.25)
  })

  it('offers no reset while it waits, even set away from its default', () => {
    render(
      <SchemaForm
        fields={{ far: fields.far ?? {} }}
        values={{ far: 9 }}
        onChange={onChange}
        scId="t"
        words={words}
        blocked={{ far: WHY }}
      />,
    )
    const reset = screen.getByRole('button', { name: /défaut/i })

    expect(reset.getAttribute('aria-disabled')).toBe('true')
  })

  it('takes no paste', () => {
    const pasted = vi.fn()
    vi.mocked(PropertyClipboard).mockClear()
    render(
      <SchemaForm
        fields={{ far: fields.far ?? {} }}
        values={{}}
        onChange={onChange}
        onPaste={pasted}
        scId="t"
        words={words}
        blocked={{ far: WHY }}
      />,
    )

    vi.mocked(PropertyClipboard).mock.calls.at(-1)?.[0].onChange?.(3)

    expect(pasted).not.toHaveBeenCalled()
  })
})

describe('an engine form’s nested section', () => {
  const WHY = 'Turn the film on first.'
  const film: Record<string, FieldSchema> = {
    film: {
      type: 'object',
      properties: {
        strength: { type: 'number', minimum: 0, maximum: 1, default: 0 },
        roughness: { type: 'number', minimum: 0, maximum: 1, default: 0.5 },
      },
    },
  }
  const draw = (blocked: Record<string, string>, values: Record<string, unknown> = {}) => {
    const changed = vi.fn()
    render(
      <SchemaForm
        fields={film}
        values={values}
        onChange={changed}
        scId="t"
        words={words}
        blocked={blocked}
      />,
    )
    // Folded on sight: its title opens it.
    fireEvent.click(screen.getByText('Film'))
    return changed
  }
  const handle = (name: string) => scElement(`t.film.${name}`)

  it('greys a child by its own gate, `section.child`, and not its sibling', () => {
    draw({ 'film.roughness': WHY })

    expect(handle('roughness')?.closest('[aria-disabled="true"]')).not.toBeNull()
    expect(handle('strength')?.closest('[aria-disabled="true"]')).toBeNull()
  })

  it('does not take a top-level gate of the same name for a child’s', () => {
    draw({ strength: WHY })

    expect(handle('roughness')?.closest('[aria-disabled="true"]')).toBeNull()
    expect(handle('strength')?.closest('[aria-disabled="true"]')).toBeNull()
  })

  it('greys every child, its own gate or not, when the section itself waits', () => {
    draw({ film: WHY })

    expect(handle('roughness')?.closest('[aria-disabled="true"]')).not.toBeNull()
  })

  it('pastes over a section but for the children that wait, which keep what they hold', () => {
    const changed = draw({ 'film.strength': WHY }, { film: { strength: 0, roughness: 0.2 } })
    const section = vi
      .mocked(PropertyClipboard)
      .mock.calls.map(call => call[0])
      .filter(props => props.property === 't.film')
      .at(-1)

    section?.onChange?.({ strength: 1, roughness: 0.9 })

    expect(changed).toHaveBeenCalledWith('film', { strength: 0, roughness: 0.9 })
  })

  it('keeps a waiting child the clipboard does not name, as it keeps one it does', () => {
    const changed = draw({ 'film.strength': WHY }, { film: { strength: 0.4, roughness: 0.2 } })
    const section = vi
      .mocked(PropertyClipboard)
      .mock.calls.map(call => call[0])
      .filter(props => props.property === 't.film')
      .at(-1)

    section?.onChange?.({ roughness: 0.9 })

    expect(changed).toHaveBeenCalledWith('film', { strength: 0.4, roughness: 0.9 })
  })

  it('keeps an emptied section as {}, which the engine reads as on', () => {
    const changed = draw({}, { film: { roughness: 0.2 } })

    // Up from the row's label to the first line that holds a reset: that row's own.
    let line = screen.getByText('Roughness').parentElement
    while (line && within(line).queryAllByRole('button', { name: /défaut/i }).length === 0)
      line = line.parentElement
    const childReset = line && within(line).getAllByRole('button', { name: /défaut/i })[0]
    if (!childReset) throw new Error('the roughness row’s reset')
    fireEvent.click(childReset)

    expect(changed).toHaveBeenCalledWith('film', {})
  })
})

describe('an engine form’s vector', () => {
  it('resets to its schema’s default, axis by axis and whole', () => {
    render(
      <SchemaForm
        fields={{
          wind: { type: 'array', items: { type: 'number' }, minItems: 3, default: [1, 2, 3] },
        }}
        values={{ wind: [1, 2, 9] }}
        onChange={onChange}
        scId="t"
        words={words}
      />,
    )

    const reset = screen.getAllByRole('button', { name: /défaut/i })
    expect(reset.some(one => !one.hasAttribute('aria-disabled'))).toBe(true)
  })
})

describe('an engine form’s own filter', () => {
  const scope = fieldWords('objects.filtered')
  i18n.addResourceBundle(
    'fr',
    'translation',
    { engineFields: { labels: { objects: { filtered: { bloomResolutionShare: 'Halo' } } } } },
    true,
    true,
  )
  const fields: Record<string, FieldSchema> = {
    bloomResolutionShare: { type: 'boolean' },
    holdout: { type: 'boolean' },
  }

  it('finds a field by the engine’s name spelled out, as the settings search does', () => {
    render(
      <SchemaForm
        fields={fields}
        values={{}}
        onChange={onChange}
        scId="t"
        words={scope}
        filter="bloom resolution"
      />,
    )

    const [found, ...others] = screen.getAllByRole('checkbox')
    expect(found?.getAttribute('data-sc')).toBe('field:t.bloomResolutionShare')
    expect(others).toEqual([])
  })
})

describe('a list written as JSON', () => {
  const fields: Record<string, FieldSchema> = {
    grids: { type: 'array', items: { type: 'string' } },
  }
  const sent = vi.fn()
  const view = (grids: string[], mixed?: ReadonlySet<string>) => (
    <SchemaForm fields={fields} values={{ grids }} mixed={mixed} scId="source" onChange={sent} />
  )
  /** The row's text, held by the hand: what a person typing in it does first. */
  const held = () => {
    const input = screen.getByRole('textbox')
    act(() => input.focus())
    return input
  }
  const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } })

  afterEach(() => sent.mockClear())

  it('sends nothing while half typed, then the value whole, in one gesture', () => {
    render(view(['MainGrid']))
    const input = held()
    expect(heldEditGesture()).not.toBeNull()
    type(input, '["Main')
    expect(sent).not.toHaveBeenCalled()
    expect(input).toHaveProperty('value', '["Main')
    type(input, '["Main", "HLOD"]')
    expect(sent).toHaveBeenCalledWith('grids', ['Main', 'HLOD'])
    act(() => input.blur())
    expect(heldEditGesture()).toBeNull()
    expect(input).toHaveProperty('value', '["MainGrid"]')
  })

  it('sends a value written another way once only', () => {
    render(view(['A']))
    const input = held()
    type(input, '["A", "B"]')
    type(input, '["A","B"]')
    type(input, '[ "A", "B" ]')
    expect(sent).toHaveBeenCalledTimes(1)
  })

  it('keeps a draft that never reads as JSON, said refused, until the value changes elsewhere', () => {
    const { rerender } = render(view(['MainGrid']))
    const input = held()
    type(input, '[MainGrid]')
    act(() => input.blur())
    expect(input).toHaveProperty('value', '[MainGrid]')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('alert').textContent).toMatch(/JSON/)
    rerender(view(['Other']))
    expect(input).toHaveProperty('value', '["Other"]')
    expect(input.getAttribute('aria-invalid')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('gives way to a value set elsewhere while held, the next change typed over it', () => {
    const { rerender } = render(view(['A']))
    const input = held()
    type(input, '["A", ')
    rerender(view(['B']))
    expect(input).toHaveProperty('value', '["B"]')
    type(input, '["B", "C"]')
    expect(sent).toHaveBeenLastCalledWith('grids', ['B', 'C'])
  })

  it('gives way to an undo back to the value it was typed over, once its own came back', () => {
    const { rerender } = render(view(['A']))
    const input = held()
    type(input, '["A", "B"]')
    rerender(view(['A', 'B']))
    type(input, '["A", "B", ')
    act(() => input.blur())
    rerender(view(['A']))
    expect(input).toHaveProperty('value', '["A"]')
  })

  it('takes a draft typed over « Multiple Values »', () => {
    render(view(['A'], new Set(['grids'])))
    const input = held()
    expect(input).toHaveProperty('value', '')
    type(input, '["')
    expect(input).toHaveProperty('value', '["')
    type(input, '["A"]')
    expect(sent).toHaveBeenCalledWith('grids', ['A'])
  })
})

describe('a number the engine counts in a unit', () => {
  const scope = fieldWords('objects.unit')
  const draw = (field: FieldSchema, value: number, changed = vi.fn()) => {
    render(
      <SchemaForm
        fields={{ field }}
        values={{ field: value }}
        onChange={changed}
        scId="t"
        words={scope}
      />,
    )
    return { input: screen.getByRole('spinbutton'), changed }
  }

  it('shows and takes an angle counted in radians in degrees, written back in radians', () => {
    const { input, changed } = draw({ type: 'number', unit: 'radians' }, Math.PI / 4)
    expect(input).toHaveProperty('value', '45')

    fireEvent.change(input, { target: { value: '90' } })
    expect(changed.mock.calls.at(-1)?.[1]).toBeCloseTo(Math.PI / 2)
  })

  it('copies an angle as the row shows it, in degrees, and takes a paste back in radians', () => {
    const { changed } = draw({ type: 'number', unit: 'radians' }, Math.PI / 4)
    const menu = vi.mocked(PropertyClipboard).mock.calls.at(-1)?.[0]
    expect(menu?.field.value).toBeCloseTo(45)

    act(() => menu?.onChange(90))
    expect(changed.mock.calls.at(-1)?.[1]).toBeCloseTo(Math.PI / 2)
  })

  it('keeps a number typed between notches, a count rounded to a whole one', () => {
    const typed = draw({ type: 'number', unit: 'metres' }, 2)
    fireEvent.change(typed.input, { target: { value: '0.45' } })
    expect(typed.changed).toHaveBeenLastCalledWith('field', 0.45)
    cleanup()

    const count = draw({ type: 'integer' }, 2)
    fireEvent.change(count.input, { target: { value: '3.4' } })
    expect(count.changed).toHaveBeenLastCalledWith('field', 3)
  })

  it('writes nothing at an exclusive lowest, which the engine refuses', () => {
    const { input, changed } = draw({ type: 'number', exclusiveMinimum: 0 }, 2)
    fireEvent.change(input, { target: { value: '0' } })
    expect(changed).not.toHaveBeenCalled()
  })

  // Its highest left out, the row took a value past it, which the engine refused.
  it('stops at an exclusive highest, and writes nothing there', () => {
    const { input, changed } = draw({ type: 'number', minimum: 0, exclusiveMaximum: 2000 }, 2)
    fireEvent.change(input, { target: { value: '2500' } })
    expect(changed).not.toHaveBeenCalled()
  })

  it('offers an unset row whose default is none to any number pasted', () => {
    const field = clipboardFieldOf('speed', { type: 'number', default: null }, undefined)
    expect(field).toMatchObject({ value: undefined, shape: 'number' })
  })

  it('shows any other unit as the engine counts it', () => {
    const { input } = draw({ type: 'number', unit: 'metres' }, 2)
    expect(input).toHaveProperty('value', '2')
  })
})
