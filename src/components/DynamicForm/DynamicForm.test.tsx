// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { fireEvent, render, screen, waitFor } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { describe, expect, it, vi } from 'vitest'
import type { FieldDescriptor } from '@shared/domain/model'
import { startAssetDrag } from '@/helpers/assetDrag'
import { dragTransfer } from '@/helpers/drag-fixtures'
import type { FormValues } from '@/helpers/dynamicForm'
import { field } from '@/helpers/dynamicForm-fixtures'
import { DynamicForm } from './DynamicForm'

/**
 * Ported from AI Desktop Studio's `DynamicForm.test.tsx`, on the editor's files: a picture is a
 * project file, written `project:<path>`. What stayed behind: the French dictionary of model
 * words (the editor has none, so a label reads as the model wrote it) and the dictation case
 * (`insertAtCaret` has no counterpart here).
 */

// What the project holds, as the slots read it: a listing is a file system this suite has no use for.
const listing = vi.hoisted(() => ({
  pictures: [
    { id: 'Images/flat.png', name: 'flat.png' },
    { id: 'Images/moss.png', name: 'moss.png' },
  ],
  models: [{ id: 'Models/rock.glb', name: 'rock.glb' }],
}))

vi.mock('@/hooks/useProjectPictures', () => ({
  useProjectPictures: (types: readonly string[]) =>
    types.includes('model') ? listing.models : listing.pictures,
}))

// The picture of a file, read where it is shown (`useThumbnail`): an image is its own, and a 3D
// file no page reads has none to stand for it.
vi.mock('@/features/content/useThumbnail', () => ({
  useThumbnail: (path: string) =>
    path.endsWith('.png') ? `http://localhost/@project/${path}` : undefined,
}))

/** Picks a file from a slot's list: a list of files is rows, each beside its picture. */
async function pick(slot: HTMLElement, name: string): Promise<void> {
  await userEvent.click(slot)
  await userEvent.click(screen.getByRole('menuitemradio', { name }))
}

function renderForm(fields: FieldDescriptor[]) {
  const onSubmit = vi.fn()
  render(<DynamicForm fields={fields} onSubmit={onSubmit} submitLabel="Générer" />)
  return onSubmit
}

describe('a picture the form opens on', () => {
  /**
   * The picture field showed the descriptor's own default and never the preset, so an edit that
   * had just filled the form left the field looking empty — the one thing the user is being
   * asked to review before paying for the generation.
   */
  it('shows the one a preset carries, not only the descriptor default', () => {
    const { container } = render(
      <DynamicForm
        fields={[{ key: 'image', kind: 'image', label: 'Image', required: true }]}
        onSubmit={vi.fn()}
        submitLabel="Générer"
        preset={{ image: 'project:Images/flat.png' }}
      />,
    )

    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      'http://localhost/@project/Images/flat.png',
    )
  })

  // The service uploads what the value names when the request leaves: a bare path would be sent
  // to the API as is, and answered as though no reference had been given.
  it('sends a file dropped from the Content Browser as the project file it is', async () => {
    const onSubmit = renderForm([{ key: 'image', kind: 'image', label: 'Image', required: true }])
    const dataTransfer = dragTransfer()
    startAssetDrag({ dataTransfer }, { id: 'Images/moss.png', type: 'texture' })

    fireEvent.drop(screen.getByLabelText(/Image/), { dataTransfer })
    await waitFor(() => expect(screen.getByLabelText(/Image/)).toHaveTextContent('moss.png'))
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ image: 'project:Images/moss.png' })
  })

  it('offers the project’s pictures, and sends the one picked as the project file it is', async () => {
    const onSubmit = renderForm([{ key: 'image', kind: 'image', label: 'Image', required: true }])

    await pick(screen.getByLabelText(/Image/), 'flat.png')
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ image: 'project:Images/flat.png' })
  })

  // An id the cloud already holds, which a preset can carry: named as it is, sent as it is.
  it('keeps a value that names no file of the project', async () => {
    const onSubmit = vi.fn()
    render(
      <DynamicForm
        fields={[{ key: 'image', kind: 'image', label: 'Image', required: false }]}
        onSubmit={onSubmit}
        submitLabel="Générer"
        preset={{ image: 'asset_7' }}
      />,
    )

    expect(screen.getByLabelText(/Image/)).toHaveTextContent('Image introuvable')
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))
    expect(onSubmit).toHaveBeenCalledWith({ image: 'asset_7' })
  })
})

describe('a 3D file', () => {
  const MESH: FieldDescriptor = { key: 'mesh', kind: 'mesh', label: 'Mesh', required: true }

  it('offers the project’s 3D models and takes one dropped', async () => {
    const onSubmit = renderForm([MESH])
    const dataTransfer = dragTransfer()
    startAssetDrag({ dataTransfer }, { id: 'Models/rock.glb', type: 'model' })

    await userEvent.click(screen.getByLabelText(/Mesh/))
    expect(screen.getByRole('menuitemradio', { name: 'rock.glb' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    fireEvent.drop(screen.getByLabelText(/Mesh/), { dataTransfer })
    await waitFor(() => expect(screen.getByLabelText(/Mesh/)).toHaveTextContent('rock.glb'))
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ mesh: 'project:Models/rock.glb' })
  })

  // The same picture words would read « Aucune », and name an image.
  it('speaks of a 3D model where a picture slot speaks of an image', () => {
    renderForm([MESH])

    expect(screen.getByRole('button', { name: 'Retirer le modèle 3D' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Parcourir les modèles 3D' })).toBeInTheDocument()
  })
})

describe('a field that takes several files', () => {
  const VIEWS: FieldDescriptor = {
    key: 'views',
    kind: 'image',
    label: 'Views',
    required: true,
    repeated: true,
  }

  it('is a slot per file, and one empty slot to add the next', async () => {
    const onSubmit = renderForm([VIEWS])

    await pick(screen.getByLabelText(/Views/), 'flat.png')
    await pick(screen.getByLabelText('Views 2'), 'moss.png')

    expect(screen.getByLabelText('Views 3')).toHaveTextContent('Aucune')
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))
    expect(onSubmit).toHaveBeenCalledWith({
      views: ['project:Images/flat.png', 'project:Images/moss.png'],
    })
  })

  it('takes a file dropped on its empty slot', async () => {
    const onSubmit = renderForm([VIEWS])
    const dataTransfer = dragTransfer()
    startAssetDrag({ dataTransfer }, { id: 'Images/moss.png', type: 'texture' })

    fireEvent.drop(screen.getByLabelText(/Views/), { dataTransfer })
    await waitFor(() => expect(screen.getByLabelText('Views 2')).toHaveTextContent('Aucune'))
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ views: ['project:Images/moss.png'] })
  })

  it('takes a view off its list', async () => {
    const onSubmit = vi.fn()
    render(
      <DynamicForm
        fields={[{ ...VIEWS, required: false }]}
        onSubmit={onSubmit}
        submitLabel="Générer"
        preset={{ views: ['project:Images/flat.png', 'project:Images/moss.png'] }}
      />,
    )

    const [first] = screen.getAllByRole('button', { name: 'Retirer cette vue' })
    if (!first) throw new Error('the slot holds no way to clear it')
    await userEvent.click(first)
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ views: ['project:Images/moss.png'] })
  })

  // Two of the same view is not what the endpoint wants.
  it('refuses the same file twice', async () => {
    const onSubmit = renderForm([VIEWS])

    await pick(screen.getByLabelText(/Views/), 'flat.png')
    await pick(screen.getByLabelText('Views 2'), 'flat.png')
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ views: ['project:Images/flat.png'] })
  })
})

describe('what a reset keeps and what it drops', () => {
  const PROMPT = field({ key: 'prompt', label: 'Prompt' })
  const IMAGE: FieldDescriptor = { key: 'image', kind: 'image', label: 'Image', required: true }

  /**
   * 🛑 A source the panel stopped offering must LEAVE the form, or the request goes out with what
   * the list beside it no longer draws — one panel, two answers to what is being sent.
   */
  it('drops a source the workspace has taken back', () => {
    const view = render(
      <DynamicForm
        fields={[IMAGE]}
        onSubmit={vi.fn()}
        submitLabel="Générer"
        preset={{ image: 'project:Images/picked.png' }}
        sources={{ image: 'project:Images/picked.png' }}
      />,
    )

    view.rerender(
      <DynamicForm fields={[IMAGE]} onSubmit={vi.fn()} submitLabel="Générer" preset={{}} />,
    )

    expect(screen.getByLabelText(/Image/)).toHaveTextContent('Aucune')
  })

  /**
   * The other half, and § 22 is the whole point of it: « regenerate with these parameters » fills
   * a prompt, then picking a picture changes the OPERATION and the stored preset goes with it.
   * What the person is looking at must not be blanked under their hand.
   */
  it('keeps what the stored preset filled when the operation changes', () => {
    const view = render(
      <DynamicForm
        fields={[PROMPT]}
        onSubmit={vi.fn()}
        submitLabel="Générer"
        preset={{ prompt: 'a cat' }}
        sources={{}}
      />,
    )

    view.rerender(
      <DynamicForm
        fields={[PROMPT]}
        onSubmit={vi.fn()}
        submitLabel="Générer"
        preset={{}}
        sources={{}}
      />,
    )

    expect(screen.getByLabelText(/Prompt/)).toHaveValue('a cat')
  })
})

describe('a source the workspace offers', () => {
  const PROMPT = field({ key: 'prompt', label: 'Prompt' })
  const form = (sources?: FormValues) => (
    <DynamicForm fields={[PROMPT]} onSubmit={vi.fn()} submitLabel="Générer" sources={sources} />
  )

  it('fills its field, leaves it when taken back, and fills it again when offered again', () => {
    const { rerender } = render(form({ prompt: 'offered' }))
    expect(screen.getByLabelText(/Prompt/)).toHaveValue('offered')

    rerender(form())
    expect(screen.getByLabelText(/Prompt/)).toHaveValue('')

    rerender(form({ prompt: 'offered' }))
    expect(screen.getByLabelText(/Prompt/)).toHaveValue('offered')
  })

  it('leaves what was typed over it while it is offered unchanged', async () => {
    const { rerender } = render(form({ prompt: 'offered' }))
    const input = screen.getByLabelText(/Prompt/)
    await userEvent.clear(input)
    await userEvent.type(input, 'typed')

    rerender(form({ prompt: 'offered' }))

    expect(screen.getByLabelText(/Prompt/)).toHaveValue('typed')
  })
})

describe('a preset the form has already taken', () => {
  const PROMPT = field({ key: 'prompt', label: 'Prompt' })
  const form = (preset: FormValues, revision?: number) => (
    <DynamicForm
      fields={[PROMPT]}
      onSubmit={vi.fn()}
      submitLabel="Générer"
      preset={preset}
      revision={revision}
    />
  )

  /**
   * 🛑 An agent prepared « a cat », the person typed « a dog », and picking another picture — which
   * hands the form a new preset, the same prompt in it — brought the cat back over the dog.
   */
  it('does not come back over what the person typed', async () => {
    const { rerender } = render(form({ prompt: 'a cat' }))
    const input = screen.getByLabelText(/Prompt/)
    await userEvent.clear(input)
    await userEvent.type(input, 'a dog')

    rerender(form({ prompt: 'a cat', image: 'project:Images/flat.png' }))

    expect(screen.getByLabelText(/Prompt/)).toHaveValue('a dog')
  })

  it('gives way to a value that changed', async () => {
    const { rerender } = render(form({ prompt: 'a cat' }))
    await userEvent.type(screen.getByLabelText(/Prompt/), ' and a dog')

    rerender(form({ prompt: 'a bird' }))

    await waitFor(() => expect(screen.getByLabelText(/Prompt/)).toHaveValue('a bird'))
  })

  // Another operation's form hands no preset: coming back to this one must not bring it back.
  it('stays taken across a build without it', async () => {
    const { rerender } = render(form({ prompt: 'a cat' }))
    const input = screen.getByLabelText(/Prompt/)
    await userEvent.clear(input)
    await userEvent.type(input, 'a dog')

    rerender(form({}))
    rerender(form({ prompt: 'a cat' }))

    expect(screen.getByLabelText(/Prompt/)).toHaveValue('a dog')
  })

  // An agent asking for the same prompt again is asking for it: the form answers what it holds.
  it('is taken anew when the caller hands it over again on purpose', async () => {
    const { rerender } = render(form({ prompt: 'a cat' }, 1))
    const input = screen.getByLabelText(/Prompt/)
    await userEvent.clear(input)
    await userEvent.type(input, 'a dog')

    rerender(form({ prompt: 'a cat' }, 2))

    await waitFor(() => expect(screen.getByLabelText(/Prompt/)).toHaveValue('a cat'))
  })
})

describe('the row of each kind', () => {
  it('draws the editor’s own field for each', () => {
    renderForm([
      field({ key: 'prompt', label: 'Prompt', kind: 'longText' }),
      field({ key: 'steps', label: 'Steps', kind: 'integer', default: 28 }),
      field({ key: 'hires', label: 'High resolution', kind: 'boolean' }),
      field({
        key: 'mode',
        label: 'Mode',
        kind: 'choice',
        options: [{ value: 'txt2img', label: 'Text' }],
      }),
      field({ key: 'tint', label: 'Tint', kind: 'color', default: '#ff0000' }),
    ])

    expect(screen.getByLabelText(/Prompt/).tagName).toBe('TEXTAREA')
    expect(screen.getByRole('spinbutton', { name: 'Steps' })).toHaveValue('28')
    expect(screen.getByLabelText(/High resolution/)).toHaveAttribute('type', 'checkbox')
    expect(screen.getByLabelText(/Mode/).tagName).toBe('SELECT')
    expect(screen.getByLabelText('Tint')).toHaveValue('#ff0000')
  })

  it('takes a task with options from a list, and one without as text', () => {
    renderForm([
      field({ key: 'a', label: 'From', kind: 'task', options: [{ value: 'x', label: 'X' }] }),
      field({ key: 'b', label: 'Run', kind: 'task' }),
    ])

    expect(screen.getByLabelText(/From/).tagName).toBe('SELECT')
    expect(screen.getByLabelText(/Run/)).toHaveAttribute('type', 'text')
  })

  it('keeps the handle a script drives it by', () => {
    renderForm([field({ key: 'prompt', label: 'Prompt' })])

    expect(screen.getByLabelText(/Prompt/)).toHaveAttribute('data-sc', 'field:generation.prompt')
  })

  it('stars what the model requires', () => {
    renderForm([
      field({ key: 'a', label: 'Needed', required: true }),
      field({ key: 'b', label: 'Spare' }),
    ])

    expect(screen.getByText('Needed *')).toBeInTheDocument()
    expect(screen.getByText('Spare')).toBeInTheDocument()
  })

  it('puts a value back on the default the model published, and offers it only once moved', async () => {
    renderForm([field({ key: 'tone', label: 'Tone', default: 'warm' })])
    const reset = screen.getByRole('button', { name: 'Revenir à la valeur par défaut' })
    expect(reset).toHaveAttribute('aria-disabled', 'true')

    const input = screen.getByLabelText(/Tone/)
    await userEvent.type(input, 'er')
    expect(input).toHaveValue('warmer')
    await userEvent.click(reset)

    expect(input).toHaveValue('warm')
  })

  it('takes a typed number once the field is left, in the bounds the model set', async () => {
    const onSubmit = renderForm([
      field({ key: 'steps', label: 'Steps', kind: 'integer', min: 1, max: 50 }),
    ])

    await userEvent.type(screen.getByLabelText(/Steps/), '80')
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ steps: 50 })
    expect(screen.getByRole('spinbutton', { name: 'Steps' })).toHaveValue('50')
  })

  // Enter submits without leaving the field: the form must already hold what was typed.
  it('holds a typed number from the first digit', async () => {
    const onSubmit = renderForm([field({ key: 'steps', label: 'Steps', kind: 'integer' })])

    await userEvent.type(screen.getByLabelText(/Steps/), '12{Enter}')

    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ steps: 12 }))
  })

  // Turned into a number field on the first digit, the swap took the caret away mid-number.
  it('keeps the caret in a number being typed', async () => {
    renderForm([field({ key: 'steps', label: 'Steps', kind: 'integer' })])

    await userEvent.type(screen.getByLabelText(/Steps/), '123')

    expect(screen.getByLabelText(/Steps/)).toHaveValue('123')
    expect(screen.getByLabelText(/Steps/)).toHaveFocus()
  })

  it('reports a number as it is typed', async () => {
    const onValuesChange = vi.fn()
    render(
      <DynamicForm
        fields={[field({ key: 'steps', label: 'Steps', kind: 'integer' })]}
        onValuesChange={onValuesChange}
      />,
    )

    await userEvent.type(screen.getByLabelText(/Steps/), '7')

    expect(onValuesChange).toHaveBeenLastCalledWith({ steps: 7 })
  })

  it('leaves an untouched optional choice out of the request', async () => {
    const onSubmit = renderForm([
      field({ key: 'mode', label: 'Mode', kind: 'choice', options: [{ value: 'a', label: 'A' }] }),
    ])

    expect(screen.getByLabelText(/Mode/)).toHaveValue('')
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({})
  })
})

describe('DynamicForm', () => {
  // A model a cloud just added must stay usable.
  it('renders an unknown kind as free input rather than dropping the form', () => {
    renderForm([field({ key: 'mystery', label: 'Mystery', kind: 'raw' })])
    expect(screen.getByLabelText(/Mystery/)).toHaveAttribute('type', 'text')
  })

  it('says so when a model takes no parameter, instead of showing nothing', () => {
    renderForm([])
    expect(screen.getByText('Ce modèle n’attend aucun paramètre.')).toBeInTheDocument()
  })

  it('submits only what was filled in', async () => {
    const onSubmit = renderForm([
      field({ key: 'prompt', label: 'Prompt', required: true }),
      field({ key: 'negative', label: 'Negative' }),
    ])

    await userEvent.type(screen.getByLabelText(/Prompt/), 'a boulder')
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ prompt: 'a boulder' })
  })

  it('refuses to submit while a required field is empty', async () => {
    const onSubmit = renderForm([field({ key: 'prompt', label: 'Prompt', required: true })])

    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).not.toHaveBeenCalled()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Valeur invalide.'))
  })

  it('rolls a new seed on demand', async () => {
    renderForm([field({ key: 'seed', label: 'Seed', kind: 'seed' })])

    expect(screen.getByLabelText(/Seed/)).toHaveValue('')

    await userEvent.click(screen.getByRole('button', { name: 'Aléatoire' }))

    expect(screen.getByRole('spinbutton', { name: 'Seed' })).not.toHaveValue('')
  })

  // A seed registered as a string was validated against a number: a hand-typed one never
  // passed, and only the roll button worked.
  it('submits a hand-typed seed as a number', async () => {
    const onSubmit = renderForm([field({ key: 'seed', label: 'Seed', kind: 'seed' })])

    await userEvent.type(screen.getByLabelText(/Seed/), '1234')
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ seed: 1234 })
  })

  it('draws each group as a section, what no group claims under its own title', () => {
    renderForm([
      field({ key: 'prompt', label: 'Prompt' }),
      field({ key: 'steps', label: 'Steps', kind: 'integer', group: 'Settings' }),
    ])

    const settings = screen.getByRole('button', { name: 'Settings' })
    expect(settings).toHaveAttribute('aria-expanded', 'true')
    expect(settings).toHaveAttribute('data-sc', 'section:generation.Settings')
    expect(screen.getByRole('button', { name: 'Paramètres' })).toHaveAttribute(
      'data-sc',
      'section:generation.parameters',
    )
  })

  // Every section folds now, and « fold everything » is one press away: the same silence.
  it('opens a section the person folded when a refused value is in it', async () => {
    const onSubmit = renderForm([field({ key: 'prompt', label: 'Prompt', required: true })])

    await userEvent.click(screen.getByRole('button', { name: 'Paramètres' }))
    expect(screen.queryByLabelText(/Prompt/)).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(await screen.findByLabelText(/Prompt/)).toBeVisible()
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('Valeur invalide.'))
  })

  it('keeps what a folded section holds in the request', async () => {
    const onSubmit = renderForm([field({ key: 'prompt', label: 'Prompt' })])

    await userEvent.type(screen.getByLabelText(/Prompt/), 'a boulder')
    await userEvent.click(screen.getByRole('button', { name: 'Paramètres' }))
    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).toHaveBeenCalledWith({ prompt: 'a boulder' })
  })
})

describe('what the model itself wrote', () => {
  it('is left as it came when nobody translated it, rather than showing a key', () => {
    render(
      <DynamicForm
        fields={[field({ key: 'sampler', label: 'Sampler', help: 'Karras sigmas' })]}
        onSubmit={vi.fn()}
        submitLabel="Générer"
      />,
    )

    expect(screen.getByText('Sampler').parentElement).toHaveAttribute(
      'data-tooltip-content',
      'Karras sigmas',
    )
  })

  it('explains a file slot on its name, as every other field', () => {
    render(
      <DynamicForm
        fields={[field({ key: 'image', label: 'Image', kind: 'image', help: 'The reference' })]}
        onSubmit={vi.fn()}
        submitLabel="Générer"
      />,
    )

    expect(screen.queryByText('The reference')).not.toBeInTheDocument()
    expect(document.querySelector('[data-tooltip-content="The reference"]')).not.toBeNull()
  })

  // A prompt's box has no name column to carry the sentence, so the sentence reads under it.
  it('reads under a long text, which has no name column to hang it on', () => {
    render(
      <DynamicForm
        fields={[field({ key: 'prompt', label: 'Prompt', kind: 'longText', help: 'Be precise' })]}
        onSubmit={vi.fn()}
        submitLabel="Générer"
      />,
    )

    expect(screen.getByText('Be precise')).toBeInTheDocument()
  })
})

describe('what survives a change of model', () => {
  const SHARED: FieldDescriptor[] = [
    field({ key: 'prompt', label: 'Description', kind: 'longText' }),
    field({ key: 'alpha', label: 'Knob alpha', kind: 'integer', default: 20 }),
  ]
  const OTHER: FieldDescriptor[] = [
    field({ key: 'prompt', label: 'Description', kind: 'longText' }),
    field({ key: 'beta', label: 'Knob beta', kind: 'integer', default: 7 }),
  ]

  /**
   * § 22: a prompt written over several minutes went with the model it was typed under. What the
   * two models share is carried; what only the old one declared is dropped.
   */
  it('keeps what the new model also declares', async () => {
    const { rerender } = render(<DynamicForm fields={SHARED} onSubmit={vi.fn()} />)
    await userEvent.type(screen.getByLabelText(/Description/), 'a stylised robot')

    rerender(<DynamicForm fields={OTHER} onSubmit={vi.fn()} />)

    expect(screen.getByLabelText(/Description/)).toHaveValue('a stylised robot')
    expect(screen.queryByLabelText(/Knob alpha/)).toBeNull()
  })

  // A field the previous model left empty must take the new one's default rather than emptying
  // a knob nobody touched.
  it('lets the new model default a field the old one never had', () => {
    const { rerender } = render(<DynamicForm fields={OTHER} onSubmit={vi.fn()} />)
    rerender(<DynamicForm fields={SHARED} onSubmit={vi.fn()} />)

    expect(screen.getByLabelText(/Knob alpha/)).toHaveValue('20')
  })
})

describe('the advanced knobs', () => {
  const FIELDS: FieldDescriptor[] = [
    field({ key: 'prompt', label: 'Description', kind: 'longText' }),
    field({ key: 'seed', label: 'Knob gamma', kind: 'seed', group: 'advanced' }),
  ]

  /**
   * § 14: a panel that shows everything shows nothing. Seed, steps and guidance are not what most
   * generations are about, so they wait one click away rather than filling the column.
   */
  it('are folded away until they are asked for', () => {
    render(<DynamicForm fields={FIELDS} onSubmit={vi.fn()} submitLabel="Générer" />)

    expect(screen.getByRole('button', { name: 'Avancé' })).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByLabelText(/Knob gamma/)).not.toBeInTheDocument()
  })

  // A required mask is folded by default: refused unseen, Generate would do nothing and say nothing.
  it('open by themselves when a refused value is among them', async () => {
    const onSubmit = vi.fn()
    const fields = [
      field({ key: 'knob', label: 'Knob', kind: 'text', group: 'advanced', required: true }),
    ]
    render(<DynamicForm fields={fields} onSubmit={onSubmit} submitLabel="Générer" />)

    await userEvent.click(screen.getByRole('button', { name: 'Générer' }))

    expect(onSubmit).not.toHaveBeenCalled()
    expect(await screen.findByLabelText(/Knob/)).toBeVisible()
  })

  it('open on the heading that folds them', async () => {
    render(<DynamicForm fields={FIELDS} onSubmit={vi.fn()} submitLabel="Générer" />)

    await userEvent.click(screen.getByRole('button', { name: 'Avancé' }))

    expect(screen.getByLabelText(/Knob gamma/)).toBeVisible()
  })

  /**
   * 🛑 A model declaring a dozen plain fields pushed the one button this form has out of sight.
   * Stuck to the foot of the scroller instead — jsdom has no layout, so the class is the witness.
   */
  it('keeps the button that runs the generation stuck to the foot', () => {
    render(<DynamicForm fields={FIELDS} onSubmit={vi.fn()} submitLabel="Générer" />)

    const foot = screen.getByRole('button', { name: 'Générer' }).parentElement

    expect(foot?.className).toContain('sticky')
    expect(foot?.className).toContain('bottom-0')
  })
})
