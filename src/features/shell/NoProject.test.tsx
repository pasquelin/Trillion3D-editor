// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { mdiCreationOutline } from '@mdi/js'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore as useProject } from '@/stores/project'
import { COMMANDS } from './commands'
import { NoProject } from './NoProject'

/**
 * Ported from AI Desktop Studio's `NoProject.test.tsx`. Its two gestures are the project store's
 * `openPicked` and `createPicked`; the editor's are its project browser, through `COMMANDS`.
 */
vi.mock('./commands', () => ({ COMMANDS: { openProject: vi.fn(), newProject: vi.fn() } }))

const settled = (): void => useProject.setState({ project: null, known: true })

beforeEach(() => {
  vi.clearAllMocks()
  useProject.setState({ project: null, known: false })
})

const GESTURES: [string, 'openProject' | 'newProject'][] = [
  ['Ouvrir un projet', 'openProject'],
  ['Créer un projet', 'newProject'],
]

describe('a panel that needs a project and has none', () => {
  it('says why this panel needs one, in its own words', () => {
    settled()
    render(<NoProject icon={mdiCreationOutline} message="Ouvrez un projet pour générer." />)

    expect(screen.getByText('Ouvrez un projet pour générer.')).toBeInTheDocument()
  })

  it('offers both ways to get one, on the start screen', () => {
    settled()
    render(<NoProject icon={mdiCreationOutline} message="Ouvrez un projet." offers />)

    expect(screen.getByRole('button', { name: 'Ouvrir un projet' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Créer un projet' })).toBeInTheDocument()
  })

  // The start screen beside it offers them: a second pair asks the same question twice.
  it('offers no way of its own in a panel', () => {
    settled()
    render(<NoProject icon={mdiCreationOutline} message="Ouvrez un projet pour générer." />)

    expect(screen.queryByRole('button')).toBeNull()
  })

  it.each(GESTURES)('%s opens the project browser', async (label, gesture) => {
    settled()

    render(<NoProject icon={mdiCreationOutline} message="Ouvrez un projet." offers />)
    await userEvent.click(screen.getByRole('button', { name: label }))

    expect(COMMANDS[gesture]).toHaveBeenCalled()
  })

  /**
   * `project` starts `null` and means "not asked yet" until `known` turns. The editor reopens
   * the last project on launch, so a panel that took that first `null` for an answer offered to
   * create a project to someone who already had one — for as long as the reopening took.
   */
  it('offers the two ways even before the reopening is known, as the start screen asks it then', () => {
    render(<NoProject icon={mdiCreationOutline} message="Ouvrez un projet pour générer." offers />)

    expect(screen.getByText('Ouvrez un projet pour générer.')).toBeInTheDocument()
    expect(screen.getAllByRole('button')).toHaveLength(2)
  })

  it('waits out loud rather than drawing nothing', () => {
    render(<NoProject icon={mdiCreationOutline} message="Ouvrez un projet pour générer." />)

    expect(screen.getByText('Chargement…')).toBeInTheDocument()
  })
})
