// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { aiRoleId } from '@shared/domain/aiRole'
import type { Job } from '@shared/domain/job'
import type { FieldDescriptor, ModelDescriptor } from '@shared/domain/model'
import type { Project } from '@/model/project'
import { field } from '@/helpers/dynamicForm-fixtures'
import { selectEntries } from '@/features/content/contentStore'
import { setPictureOffer, type PictureOffer } from '@/features/image/pictureOffer'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { DEFAULT_CANVAS } from '@/engines/canvas/canvasState'
import { useAccounts } from '@/stores/accounts'
import { canvasEntryOf, forgetCanvas, holdCanvas } from '@/stores/canvases'
import { useGeneration } from '@/stores/generation'
import { useJobs } from '@/stores/jobs'
import { useModels } from '@/stores/models'
import { useProjectStore } from '@/stores/project'
import { generatorHost } from '../../generatorBridge'
import { Generator } from './Generator'

/** Each describe, held until a case answers it: the read a form has to survive. */
const service = vi.hoisted(() => ({
  waiting: new Map<string, () => void>(),
  fields: new Map<string, unknown>(),
}))

vi.mock('@/services/generation', () => ({
  generation: {
    provider: {
      describeModel: (modelId: string) =>
        new Promise(resolve =>
          service.waiting.set(modelId, () =>
            resolve({
              id: modelId,
              name: modelId,
              family: 'image',
              runsOn: 'scenario',
              capabilities: ['txt2img'],
              tags: [],
              fields: service.fields.get(modelId),
            } satisfies Omit<ModelDescriptor, 'fields'> & { fields: unknown }),
          ),
        ),
      estimateCost: async () => null,
      plan: async () => null,
    },
    accounts: { onActiveChange: () => () => undefined },
  },
}))

// What a job is claimed for is read here; landing it is `aiLanding.test.ts`'s.
const landing = vi.hoisted(() => ({ claimForPicture: vi.fn() }))
vi.mock('@/features/image/aiLanding', () => landing)

// The catalogue it lists has nothing to do with what the form keeps.
vi.mock('./GeneratorModel', () => ({ GeneratorModel: () => null }))
vi.mock('@/features/content/useProjectFileUrl', () => ({ useProjectUrlsReady: () => true }))

const ROLE = aiRoleId('image', 'img2img')

const PROMPT = field({ key: 'prompt', label: 'Prompt', kind: 'longText' })

const fieldsOf = (id: string, fields: readonly FieldDescriptor[]): void => {
  service.fields.set(id, fields)
}

/** Lets the read of `modelId` land, and the form it builds settle. */
async function answer(modelId: string): Promise<void> {
  await waitFor(() => expect(service.waiting.has(modelId)).toBe(true))
  await act(async () => service.waiting.get(modelId)?.())
}

async function opened(modelId: string): Promise<void> {
  useModels.setState({ selected: { [ROLE]: modelId } })
  render(<Generator />)
  await answer(modelId)
}

async function typePrompt(text: string): Promise<void> {
  const box = await screen.findByLabelText(/Prompt/)
  await userEvent.clear(box)
  await userEvent.type(box, text)
}

const armed = () => generatorHost.get()?.armed() ?? null

beforeEach(() => {
  service.waiting.clear()
  service.fields.clear()
  useAccounts.setState({
    accounts: [{ id: 'a', name: 'Studio', providerId: 'scenario', active: true }],
  })
  // `as`: the panel only asks whether a project is open.
  useProjectStore.setState({ project: { name: 'Test' } as Project })
  useGeneration.setState({ family: 'image', forcedCapability: null })
  useModels.setState({ selected: {}, preset: {}, preparations: 0 })
  selectEntries([])
})

describe('switching model', () => {
  beforeEach(() => {
    useGeneration.setState({ forcedCapability: ROLE })
    fieldsOf('first', [PROMPT, field({ key: 'alpha', label: 'Knob alpha' })])
    fieldsOf('second', [PROMPT, field({ key: 'beta', label: 'Knob beta' })])
  })

  /**
   * 🛑 The panel took its form down while the next model was read, so the carry-over of what the
   * two declare had nothing to carry: a prompt went with the model it was typed under.
   */
  it('keeps what was typed in a field both models declare', async () => {
    await opened('first')
    await typePrompt('a dog')

    act(() => useModels.getState().select(ROLE, 'second'))
    await answer('second')

    expect(await screen.findByLabelText(/Knob beta/)).toBeInTheDocument()
    expect(screen.getByLabelText(/Prompt/)).toHaveValue('a dog')
    expect(screen.queryByLabelText(/Knob alpha/)).toBeNull()
  })

  // An agent's submit right after a choice must never send the last model's form under this one.
  it('arms nothing until the form holds the new model', async () => {
    await opened('first')
    await typePrompt('a dog')
    await waitFor(() => expect(armed()?.modelId).toBe('first'))

    act(() => useModels.getState().select(ROLE, 'second'))
    expect(armed()).toBeNull()

    await answer('second')

    await waitFor(() => expect(armed()?.modelId).toBe('second'))
    expect(armed()?.parameters).toEqual({ prompt: 'a dog' })
  })
})

describe('what an agent prepared', () => {
  const PICTURE: FieldDescriptor = { key: 'image', kind: 'image', label: 'Image', required: false }

  beforeEach(() => {
    fieldsOf('model', [PROMPT, PICTURE])
    // As `generator.prepare` leaves it: pointed at this operation, whatever the context suggests.
    useGeneration.setState({ forcedCapability: ROLE })
  })

  /**
   * 🛑 The prepared value sat in the preset until the next preparation, so picking a picture —
   * which hands the form a new preset — brought it back over what the person typed since.
   */
  it('does not come back when a picture is picked afterwards', async () => {
    await opened('model')
    act(() => useModels.getState().prepare(ROLE, 'model', { prompt: 'a cat' }))
    await waitFor(() => expect(screen.getByLabelText(/Prompt/)).toHaveValue('a cat'))
    await typePrompt('a dog')

    act(() => selectEntries(['Images/ref.png']))

    await waitFor(() => expect(armed()?.parameters.image).toBe('project:Images/ref.png'))
    expect(screen.getByLabelText(/Prompt/)).toHaveValue('a dog')
    expect(armed()?.parameters.prompt).toBe('a dog')
  })

  // The panel follows the tab in front: going to another family and back rebuilds the form twice.
  it('does not come back when the family changes and returns', async () => {
    await opened('model')
    act(() => useModels.getState().prepare(ROLE, 'model', { prompt: 'a cat' }))
    await waitFor(() => expect(screen.getByLabelText(/Prompt/)).toHaveValue('a cat'))
    await typePrompt('a dog')

    act(() => useGeneration.setState({ forcedCapability: aiRoleId('image', 'txt2img') }))
    act(() => useGeneration.setState({ forcedCapability: ROLE }))

    await waitFor(() => expect(armed()?.parameters.prompt).toBe('a dog'))
    expect(screen.getByLabelText(/Prompt/)).toHaveValue('a dog')
  })

  // A mask folded out of sight would run a paid generation on an ordinary picture.
  it('pours a picked picture into the source, never into the mask', async () => {
    const MASK: FieldDescriptor = {
      key: 'mask',
      kind: 'image',
      label: 'Mask',
      required: false,
      maskFrom: 'image',
    }
    fieldsOf('model', [PROMPT, MASK, PICTURE])
    await opened('model')

    act(() => selectEntries(['Images/a.png', 'Images/b.png']))

    await waitFor(() => expect(armed()?.parameters.image).toBe('project:Images/a.png'))
    expect(armed()?.parameters.mask).toBeUndefined()
  })

  // What the panel took on its own must read before the button is pressed.
  it('lists a picked picture in its own section, for as long as it is picked', async () => {
    await opened('model')

    act(() => selectEntries(['Images/ref.png']))

    expect(await screen.findByRole('button', { name: 'Sources' })).toHaveAttribute(
      'data-sc',
      'section:generation.sources',
    )
    expect(screen.getByRole('button', { name: 'Retirer cette source' })).toBeInTheDocument()

    act(() => selectEntries([]))

    expect(screen.queryByRole('button', { name: 'Sources' })).toBeNull()
  })

  // `generator.prepare` waits on the marker, and answers with what the form then holds.
  it('fills the form again when an agent prepares the same values', async () => {
    await opened('model')
    act(() => useModels.getState().prepare(ROLE, 'model', { prompt: 'a cat' }))
    await waitFor(() => expect(screen.getByLabelText(/Prompt/)).toHaveValue('a cat'))
    await typePrompt('a dog')

    act(() => useModels.getState().prepare(ROLE, 'model', { prompt: 'a cat' }))

    await waitFor(() => expect(screen.getByLabelText(/Prompt/)).toHaveValue('a cat'))
    expect(armed()?.parameters.prompt).toBe('a cat')
  })
})

describe('the picture in front', () => {
  const WALL = 'Textures/Wall.png'
  const INPAINT = aiRoleId('image', 'inpaint')
  const PICTURE: FieldDescriptor = { key: 'image', kind: 'image', label: 'Image', required: false }
  const MASK: FieldDescriptor = { ...PICTURE, key: 'mask', label: 'Mask', maskFrom: 'image' }

  beforeEach(() => {
    holdCanvas(WALL, DEFAULT_CANVAS, [])
    useFrontDocument.setState({ id: documentId('image', WALL) })
    fieldsOf('inpaint', [PROMPT, MASK, PICTURE])
    useGeneration.setState({ forcedCapability: INPAINT })
  })

  afterEach(() => {
    setPictureOffer(null)
    forgetCanvas(WALL)
    useFrontDocument.setState({ id: null })
  })

  /** What Image › AI › Regenerate leaves: the flat picture and its mask, written in `.ai`. */
  const regenerated = (id = 'offer-1'): PictureOffer => {
    const generation = canvasEntryOf(WALL)?.generation
    if (generation === undefined) throw new Error('not held')
    const offer: PictureOffer = {
      id,
      generation,
      from: 'picture',
      edit: 'regenerate',
      image: `.ai/Wall regenerate ${id}.png`,
      mask: `.ai/Wall regenerate mask ${id}.png`,
    }
    setPictureOffer(offer)
    return offer
  }

  it('fills the model’s picture and mask with a model edit’s files, as project files', async () => {
    regenerated()
    useModels.setState({ selected: { [INPAINT]: 'inpaint' } })
    render(<Generator />)
    await answer('inpaint')

    await waitFor(() =>
      expect(armed()?.parameters).toMatchObject({
        image: 'project:.ai/Wall regenerate offer-1.png',
        mask: 'project:.ai/Wall regenerate mask offer-1.png',
      }),
    )
    expect(screen.getByText('Wall regenerate mask offer-1.png')).toBeInTheDocument()
  })

  // An edit that fails once the Generator is armed takes its offer back, and deletes its files:
  // fields left pointing at them would send a model nothing, and be paid for.
  it('takes an edit’s files out of the model’s fields once its offer is taken back', async () => {
    const sent = regenerated()
    useModels.setState({ selected: { [INPAINT]: 'inpaint' } })
    render(<Generator />)
    await answer('inpaint')
    await waitFor(() => expect(armed()?.parameters.image).toBe(`project:${sent.image}`))

    act(() => setPictureOffer(null))

    await waitFor(() => expect(armed()?.parameters).not.toHaveProperty('image'))
    expect(armed()?.parameters).not.toHaveProperty('mask')
  })

  // Prepared again while the first travels: the job sent lands, and frees, what it was sent with.
  it('claims a job for the offer it was sent with, another taken during the send', async () => {
    const sent = regenerated()
    const sending: { accept?: (job: Job) => void } = {}
    useJobs.setState({ submit: () => new Promise<Job>(resolve => (sending.accept = resolve)) })
    useModels.setState({ selected: { [INPAINT]: 'inpaint' } })
    render(<Generator />)
    await answer('inpaint')
    await waitFor(() => expect(armed()?.parameters.image).toBe(`project:${sent.image}`))

    const submitted = generatorHost.get()?.submit()
    await waitFor(() => expect(sending.accept).toBeDefined())
    act(() => void regenerated('offer-2'))
    // `as`: the panel reads the job's id alone.
    sending.accept?.({ id: 'job-1' } as Job)
    await act(async () => void (await submitted))

    expect(landing.claimForPicture).toHaveBeenCalledWith('job-1', sent, INPAINT)
  })

  it('offers the picture as a source, and lists another picture’s offer nowhere', async () => {
    useModels.setState({ selected: { [INPAINT]: 'inpaint' } })
    render(<Generator />)
    await answer('inpaint')

    expect(await screen.findByRole('combobox', { name: /Image ouverte/ })).toBeInTheDocument()
    // Taken from a picture that is not in front: not this picture's to send.
    setPictureOffer({
      id: 'other',
      generation: -1,
      from: 'picture',
      edit: null,
      image: '.ai/Other picture.png',
      mask: null,
    })
    await waitFor(() => expect(armed()?.modelId).toBe('inpaint'))
    expect(armed()?.parameters.image).toBeUndefined()
  })
})
