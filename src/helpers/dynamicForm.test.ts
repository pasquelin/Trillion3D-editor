import { describe, expect, it } from 'vitest'
import type { FieldDescriptor } from '@shared/domain/model'
import { buildBody, defaultValues, groupFields, presetTaken } from './dynamicForm'
import { field } from './dynamicForm-fixtures'

/**
 * Ported from AI Desktop Studio's `dynamicForm.test.ts`. `referencePictures` and its cases stayed
 * behind: it fed the assistant's prompt assistance, which the editor does not have.
 */
describe('a field that holds several values', () => {
  // `''` is neither what its control writes back nor what its schema accepts.
  it('opens on an empty list rather than on a blank', () => {
    const fields = [field({ key: 'files', kind: 'image', repeated: true })]

    expect(defaultValues(fields)).toEqual({ files: [] })
  })
})

describe('default values', () => {
  /**
   * 🛑 Two models sharing a key share nothing else: a scheduler the next one does not list would
   * render a `<select>` on no option at all, and a required field then reads empty in silence.
   */
  it('leaves behind a carried value the new model cannot hold', () => {
    const field: FieldDescriptor = {
      key: 'scheduler',
      kind: 'choice',
      label: 'Scheduler',
      required: true,
      default: 'Euler',
      options: [{ value: 'Euler', label: 'Euler' }],
    }

    expect(defaultValues([field], undefined, { carried: { scheduler: 'DPM++ 2M' } })).toEqual({
      scheduler: 'Euler',
    })
  })

  // A knob carried past the new model's bounds fails validation on a field nobody ever touched.
  it('leaves behind a number the new model puts out of range', () => {
    const field: FieldDescriptor = {
      key: 'steps',
      kind: 'integer',
      label: 'Steps',
      required: false,
      default: 25,
      min: 1,
      max: 30,
    }

    expect(defaultValues([field], undefined, { carried: { steps: 80 } })).toEqual({ steps: 25 })
  })
  /**
   * 🛑 What the panel FILLED is not what the person typed. Carried alike, a source withdrawn from
   * the panel above came straight back into the request it had just left — the list said one
   * thing about what would be sent, the form below it said another.
   */
  it('drops a carried value the last preset had put there, and keeps a typed one', () => {
    const image = field({ key: 'image' })

    const sources = { image: 'asset-1' }

    expect(defaultValues([image], undefined, { carried: { image: 'asset-1' }, sources })).toEqual({
      image: '',
    })
    expect(defaultValues([image], undefined, { carried: { image: 'typed' }, sources })).toEqual({
      image: 'typed',
    })
  })

  /**
   * 🛑 Only the SOURCES may be dropped this way. Told the whole preset instead, this blanked a
   * prompt « regenerate with these parameters » had prefilled, the moment picking an image
   * changed the operation and took the stored preset with it — § 22's own case, undone.
   */
  it('keeps what no source ever put there', () => {
    const rebuilt = (key: string, held: string) =>
      defaultValues([field({ key })], undefined, { carried: { [key]: held }, sources: {} })

    expect(rebuilt('mask', 'drawn')).toEqual({ mask: 'drawn' })
    expect(rebuilt('prompt', 'a cat')).toEqual({ prompt: 'a cat' })
  })

  /**
   * 🛑 A preset value is taken once. An agent prepared « a cat », the person typed « a dog », and
   * picking another picture — which builds the form again — brought the cat back over the dog.
   */
  describe('a preset value the form has taken', () => {
    const prompt = field({ key: 'prompt' })
    const taken = { prompt: 'a cat' }

    it('is not taken again over what the person typed since', () => {
      const rebuild = { carried: { prompt: 'a dog' }, taken }

      expect(defaultValues([prompt], taken, rebuild)).toEqual({ prompt: 'a dog' })
    })

    it('is not taken again over a field the person emptied', () => {
      expect(defaultValues([prompt], taken, { carried: { prompt: '' }, taken })).toEqual({
        prompt: '',
      })
    })

    it('stays while nobody touched it', () => {
      const rebuild = { carried: taken, taken }

      expect(defaultValues([prompt], taken, rebuild)).toEqual(taken)
    })

    it('overrides what the field holds once it changed', () => {
      const rebuild = { carried: { prompt: 'a dog' }, taken }

      expect(defaultValues([prompt], { prompt: 'a bird' }, rebuild)).toEqual({ prompt: 'a bird' })
    })

    // Nothing was taken while the field did not exist: the model it arrives with fills it.
    it('reaches a field the last build did not have', () => {
      const rebuild = { carried: {}, taken: {} }

      expect(defaultValues([prompt], taken, rebuild)).toEqual(taken)
    })

    // `sourcesFor` hands a fresh list each time the form is built: the same files are no change.
    it('compares a list by what it holds', () => {
      const files = field({ key: 'files', kind: 'image', repeated: true })
      const rebuild = {
        carried: { files: ['project:typed.png'] },
        taken: { files: ['project:a.png'] },
      }

      expect(defaultValues([files], { files: ['project:a.png'] }, rebuild)).toEqual({
        files: ['project:typed.png'],
      })
    })
  })

  describe('what the last build took', () => {
    it('lists the preset values its own fields declare, and no other', () => {
      const fields = [field({ key: 'prompt' }), field({ key: 'seed', kind: 'seed' })]

      expect(presetTaken(fields, { prompt: 'a cat', stale: 1 })).toEqual({ prompt: 'a cat' })
      expect(presetTaken(fields)).toEqual({})
    })
  })

  it('uses what the model published, and a blank otherwise', () => {
    expect(
      defaultValues([
        field({ key: 'steps', kind: 'integer', default: 28 }),
        field({ key: 'prompt' }),
        field({ key: 'hires', kind: 'boolean' }),
      ]),
    ).toEqual({ steps: 28, prompt: '', hires: false })
  })
})

describe('what a rebuild carries over', () => {
  it('keeps a number on a field listing its values as text', () => {
    const fields = [
      field({
        key: 'duration',
        kind: 'number',
        default: 5,
        options: [
          { value: '5', label: '5' },
          { value: '10', label: '10' },
        ],
      }),
    ]

    expect(defaultValues(fields, undefined, { carried: { duration: 10 } })).toEqual({
      duration: 10,
    })
  })

  // Two models sharing a key share nothing else: a held value the next field cannot draw is sent
  // unseen.
  it('leaves behind a value of another shape than the new field', () => {
    const number = [field({ key: 'duration', kind: 'number', default: 5 })]
    const single = [field({ key: 'image', kind: 'image' })]

    expect(defaultValues(number, undefined, { carried: { duration: '10' } })).toEqual({
      duration: 5,
    })
    expect(defaultValues(single, undefined, { carried: { image: ['project:a.png'] } })).toEqual({
      image: '',
    })
  })

  it('takes a withdrawn source out of a list, and keeps the views added beside it', () => {
    const fields = [field({ key: 'views', kind: 'image', repeated: true })]
    const carried = { views: ['project:a.png', 'project:c.png'] }

    expect(
      defaultValues(fields, undefined, { carried, sources: { views: ['project:a.png'] } }),
    ).toEqual({ views: ['project:c.png'] })
    expect(
      defaultValues(fields, undefined, {
        carried: { views: ['project:a.png'] },
        sources: { views: ['project:a.png'] },
      }),
    ).toEqual({ views: [] })
  })
})

describe('body building', () => {
  it('drops what was left empty rather than sending a blank', () => {
    const body = buildBody([field({ key: 'prompt' }), field({ key: 'negative' })], {
      prompt: 'a rock',
      negative: '',
    })

    expect(body).toEqual({ prompt: 'a rock' })
  })

  it('keeps a false boolean, which is a value and not an absence', () => {
    expect(buildBody([field({ key: 'hires', kind: 'boolean' })], { hires: false })).toEqual({
      hires: false,
    })
  })

  it('keeps a zero, which is a value and not an absence', () => {
    expect(buildBody([field({ key: 'seed', kind: 'seed' })], { seed: 0 })).toEqual({ seed: 0 })
  })
})

describe('grouping', () => {
  it('keeps the order the model published, ungrouped fields first', () => {
    const grouped = groupFields([
      field({ key: 'prompt' }),
      field({ key: 'steps', group: 'Advanced' }),
      field({ key: 'seed', group: 'Advanced' }),
    ])

    expect(grouped.map(([name, items]) => [name, items.map(item => item.key)])).toEqual([
      ['', ['prompt']],
      ['Advanced', ['steps', 'seed']],
    ])
  })
})
