// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SECOND } from '@shared/domain/time'
import { registerActions, runAction, type ActionSource } from '@/core/actions/registry'
import { FILE_READ_ACTIONS } from '@/features/content/fileReadActions'
import { holdsUnsavedWork } from '@/features/document/documentKinds'
import { EDITOR_ACTIONS } from '@/features/editor/actions'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { followOpenDocuments } from '@/features/shell/Document/documentFollow'
import type { CloseChoice } from '@/features/shell/dialogStore'
import {
  dropDocuments,
  settleBeforeClosing,
  unsavedDocuments,
} from '@/features/shell/Document/unsavedDocuments'
import {
  closePanel,
  documentId,
  openDocument,
  openDocumentIds,
  sequenceEditorTrail,
  shownSequence,
  showDocumentTab,
  useFrontDocument,
  type HeldDocument,
} from '@/features/shell/documents'
import {
  DEFAULT_OPEN,
  isShownIn,
  panelsOffered,
  panelStateOf,
  panelsStore,
} from '@/features/shell/panels'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import type { Sequence } from '@/model/sequence'
import { useLogStore } from '@/stores/editor'
import { sequenceEditorViewOf } from '@/stores/sequenceEditor'
import {
  editLevel,
  isLevelDirty,
  moveLevelDocument,
  openLevel,
  SCENE_DOCUMENT,
  useLevelStore,
} from '@/stores/level'
import { projectFs, useProjectStore } from '@/stores/project'
import {
  documentsCentre,
  LEVEL_AND_MATERIAL,
  MATERIAL,
  SCENE,
} from '@/testing/documentsCentre-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { tabMenuRows } from '@/testing/tabMenu-fixtures'
import { decoder, type FileSystem } from '@/vfs/types'
import { SEQUENCE_ACTIONS } from './actions'
import { sequenceDocuments } from './sequenceDocuments'

/** Every Save, Don't save or Cancel a person is asked, by its title: « … “Main” ? ». */
const ask = vi.fn((_title: string, _message: string) => Promise.resolve<CloseChoice>('discard'))
vi.mock('@/features/shell/dialogStore', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/shell/dialogStore')>()),
  askCloseChoice: (title: string, message: string) => ask(title, message),
}))

/** The files whose text, held in a code tab, has moved from what they hold; those whose save fails. */
const editedTexts = new Set<string>()
const failingTexts = new Set<string>()
// A text model needs Monaco: the code view's own edits stand in sets here.
vi.mock('@/features/code/codeModels', async importOriginal => ({
  ...(await importOriginal<typeof import('@/features/code/codeModels')>()),
  heldCodePaths: () => [...editedTexts],
  codeFileIsDirty: (path: string) => editedTexts.has(path),
  discardCodeFile: (path: string) => editedTexts.delete(path),
  saveCodeFile: async (path: string) => {
    if (failingTexts.has(path)) throw new Error('The disk is full')
    editedTexts.delete(path)
  },
}))

/** An agent's call, as the bridge makes it: no window reaches it. */
const AGENT: ActionSource = 'mcp'

const DOOR = 'Scripts/Door.ts'
const OTHER_SCENE = 'Scenes/Other.scene.json'

const ok = async (name: string, input: unknown, source: ActionSource = AGENT) => {
  const result = await runAction(name, input, source)
  if (!result.ok) throw new Error(result.error)
  return result.data
}

const errorOf = async (name: string, input: unknown, source: ActionSource = AGENT) => {
  const result = await runAction(name, input, source)
  return result.ok ? '' : result.error
}

async function made(name: string): Promise<string> {
  // `as`: `levelSequence.create` answers the path it wrote.
  const answer = (await ok('levelSequence.create', { template: 'custom', name, open: false })) as {
    path: string
  }
  return answer.path
}

const shown = shownSequence
const trailNow = () => sequenceEditorTrail().trail
const unsaved = (path: string) => holdsUnsavedWork({ kind: 'levelSequence', path })
const sceneUnsaved = () => isLevelDirty(useLevelStore.getState())

/** Each question answered by what `answers` says of its title; the rest, Don't save. */
function answering(answers: Record<string, CloseChoice>): void {
  ask.mockImplementation(title => {
    const named = Object.keys(answers).find(name => title.includes(name))
    return Promise.resolve(named ? (answers[named] ?? 'discard') : 'discard')
  })
}

/** Two sequences of the open scene, the first shown in the Sequence editor with work it has not saved. */
async function introShownUnsaved(): Promise<{ intro: string; outro: string }> {
  const intro = await made('Intro')
  const outro = await made('Outro')
  await ok('files.open', { path: intro })
  await ok('levelSequence.settings', { fps: 30 })
  return { intro, outro }
}

/** `outer` playing `inner` from 0, saved, and the sub-sequence's id in it. */
async function nest(outer: string, inner: string): Promise<string> {
  // `as`: `levelSequence.addSub` answers the sub-sequence it laid.
  const laid = (await ok('levelSequence.addSub', { path: outer, sequence: inner, time: 0 })) as {
    subId: string
  }
  await ok('levelSequence.save', { path: outer })
  return laid.subId
}

/**
 * The way down master › shot › take, each playing the next, the take shown — the master left with
 * unsaved work when `masterUnsaved`.
 */
async function wentDown(masterUnsaved = false) {
  const master = await made('Master')
  const shot = await made('Shot')
  const take = await made('Take')
  const shotId = await nest(master, shot)
  const takeId = await nest(shot, take)
  await ok('files.open', { path: master })
  if (masterUnsaved) await ok('levelSequence.settings', { fps: 30 })
  await ok('levelSequence.enterSub', { subId: shotId })
  await ok('levelSequence.enterSub', { subId: takeId })
  return { master, shot, take, takeId }
}

/** A project whose files are `fs`'s, writes of the files `refuses` names failing. */
const refusingWrites = (fs: FileSystem, refuses: (path: string) => boolean): FileSystem => ({
  ...fs,
  write: async (path, data) => {
    if (refuses(path)) throw new Error('The disk is full')
    await fs.write(path, data)
  },
})

/**
 * The Sequence editor's view as React keeps it while it is open: its sequence's entry gone, it reads it
 * again once React commits, a microtask later (`useFileDocument`). The reads it started.
 */
function viewOfShown(): { reads: Promise<unknown>[]; stop: () => void } {
  const reads: Promise<unknown>[] = []
  const stop = sequenceDocuments.useEntries.subscribe(({ entries }) => {
    const path = shownSequence()
    if (!path || entries[path]) return
    queueMicrotask(() => {
      if (shownSequence() === path && !sequenceDocuments.entryOf(path))
        reads.push(sequenceDocuments.ensure(path))
    })
  })
  return { reads, stop }
}

beforeAll(() =>
  registerActions([...SEQUENCE_ACTIONS, ...FILE_READ_ACTIONS, ...EDITOR_ACTIONS, ...LEVEL_ACTIONS]),
)

beforeEach(() => {
  ask.mockReset()
  ask.mockResolvedValue('discard')
  editedTexts.clear()
  failingTexts.clear()
  // Each suite's sequences its own: what the last one left unsaved is no work of this one.
  for (const path of Object.keys(sequenceDocuments.useEntries.getState().entries))
    sequenceDocuments.forget(path)
  useProjectStore.setState({
    fs: memoryFileSystem({
      [SCENE]: JSON.stringify(emptyLevel('Main')),
      [OTHER_SCENE]: JSON.stringify(emptyLevel('Other')),
    }),
  })
  openLevel(SCENE, emptyLevel('Main'))
  documentsCentre(LEVEL_AND_MATERIAL)
})

describe('the sequence an action given no path works on', () => {
  it('is the one the Sequence editor shows, whatever is in front of the level', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    showDocumentTab(documentId('material', MATERIAL))

    // `as`: the summary `levelSequence.get` answers, read for its path.
    const read = (await ok('levelSequence.get', {})) as { path: string }

    expect(read.path).toBe(intro)
  })

  it('is refused, saying so, while the Sequence editor shows none', async () => {
    expect(await errorOf('levelSequence.get', {})).toMatch(
      /No Level Sequence is open in the Sequence editor/,
    )
    // An action that takes no path is not told to pass one.
    expect(await errorOf('levelSequence.enterSub', { subId: 'shot' })).toMatch(
      /open one in it with files\.open, or pass path to an action that takes one/,
    )
  })

  // Hidden behind a material it would play unseen, its sounds with it, no Stop in reach.
  it('comes forward for an action on it, as play does', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    showDocumentTab(documentId('material', MATERIAL))

    await ok('levelSequence.play', {})

    expect(useFrontDocument.getState().id).toBe(documentId('levelSequence', intro))
    await ok('levelSequence.play', { playing: false })
  })

  // Its transport and its Stop in sight: played with the files shown in its half, it comes up.
  it('brings the Sequence editor up to play', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    const offered = panelsOffered('select', { ...panelStateOf(), sequence: true })
    panelsStore.getState().reset()
    panelsStore
      .getState()
      .declare(offered.map(({ id, zone, slot }) => ({ id, zone, slot, title: id })))
    panelsStore.getState().settle(DEFAULT_OPEN)
    expect(isShownIn(panelsStore.getState(), 'sequenceEditor')).toBe(false)

    await ok('levelSequence.play', {})

    expect(isShownIn(panelsStore.getState(), 'sequenceEditor')).toBe(true)
    await ok('levelSequence.play', { playing: false })
    panelsStore.getState().reset()
  })

  // A link, never a fence: its tab shows a stage of its own, where what it carries plays.
  it('plays a sequence whose scene is not open, or of no scene', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    // Its file the scene the sequence was made for, found by its id once another is open.
    await ok('level.save', {})
    await ok('level.open', { path: OTHER_SCENE })
    expect(await ok('levelSequence.get', {})).toMatchObject({
      workingScene: { open: false, path: SCENE },
      tabShows: 'stage',
    })

    expect(await ok('levelSequence.play', { playing: true })).toMatchObject({ playing: true })
    await ok('levelSequence.play', { playing: false })
    await ok('levelSequence.link', { scene: null })
    expect(await ok('levelSequence.play', { playing: true })).toMatchObject({ playing: true })
    await ok('levelSequence.play', { playing: false })
  })

  // Played unseen it would stop the one shown, and start on its own once shown.
  it('refuses to play a sequence its trail’s unsaved work keeps out of the Sequence editor', async () => {
    const { intro, outro } = await introShownUnsaved()

    expect(await errorOf('levelSequence.play', { path: outro })).toMatch(
      new RegExp(`${outro} is not shown in the Sequence editor: .*saveFirst or discardUnsaved`),
    )
    expect(shown()).toBe(intro)
    expect(sequenceEditorViewOf(outro).playing).toBe(false)
  })

  it('says how to go into a sub-sequence it refuses to play unseen', async () => {
    const master = await made('Master')
    const shot = await made('Shot')
    const subId = await nest(master, shot)
    await ok('files.open', { path: master })
    await ok('levelSequence.settings', { fps: 30 })

    expect(await errorOf('levelSequence.play', { path: shot })).toContain(
      `levelSequence.enterSub { subId: "${subId}" }`,
    )
  })
})

describe('another sequence opened in the Sequence editor', () => {
  it('takes the place of the one shown when it holds nothing unsaved', async () => {
    const intro = await made('Intro')
    const outro = await made('Outro')
    await ok('files.open', { path: intro })

    await ok('files.open', { path: outro })

    expect(shown()).toBe(outro)
  })

  it('refuses an agent that said nothing of the unsaved work shown, which stays', async () => {
    const { intro, outro } = await introShownUnsaved()

    expect(await errorOf('files.open', { path: outro })).toMatch(/saveFirst/)
    expect(shown()).toBe(intro)
    expect(unsaved(intro)).toBe(true)
  })

  it('drops that work when the agent says so', async () => {
    const { intro, outro } = await introShownUnsaved()

    await ok('files.open', { path: outro, discardUnsaved: true })

    expect(shown()).toBe(outro)
    expect(unsaved(intro)).toBe(false)
  })

  it('saves that work first when the agent says so', async () => {
    const { intro, outro } = await introShownUnsaved()
    const before = decoder.decode(await projectFs().read(intro))

    await ok('files.open', { path: outro, saveFirst: true })

    expect(shown()).toBe(outro)
    expect(unsaved(intro)).toBe(false)
    expect(decoder.decode(await projectFs().read(intro))).not.toBe(before)
  })

  it('asks a person, whose Cancel keeps the sequence shown with its work', async () => {
    const { intro, outro } = await introShownUnsaved()
    ask.mockResolvedValue('cancel')

    expect(await runAction('files.open', { path: outro }, 'ui')).toMatchObject({
      ok: true,
      data: { cancelled: true },
    })
    expect(shown()).toBe(intro)
    expect(unsaved(intro)).toBe(true)
  })

  // Refused after the file is made, the agent would be left a sequence it never asked for.
  it('by levelSequence.create, is settled before its file is made', async () => {
    const { intro } = await introShownUnsaved()

    expect(await errorOf('levelSequence.create', { template: 'custom', name: 'Shot' })).toMatch(
      /saveFirst/,
    )
    expect(await projectFs().stat('Sequences/Shot.seq.json')).toBeNull()
    expect(shown()).toBe(intro)

    // `as`: `levelSequence.create` answers the path it wrote, and whether it is shown.
    const answer = (await ok('levelSequence.create', {
      template: 'custom',
      name: 'Shot',
      discardUnsaved: true,
    })) as { path: string; shown: boolean }
    expect(shown()).toBe(answer.path)
    expect(answer.shown).toBe(true)
  })

  // Its name claimed before the Sequence editor is settled: a name taken drops nothing.
  it('by levelSequence.create over a name taken, drops nothing', async () => {
    const { intro } = await introShownUnsaved()

    const refused = await errorOf('levelSequence.create', {
      template: 'custom',
      name: 'Intro',
      discardUnsaved: true,
    })

    expect(refused).toMatch(/already exists/)
    expect(shown()).toBe(intro)
    expect(unsaved(intro)).toBe(true)
  })

  // Work landing on the trail while the file is written keeps that trail: the answer says so.
  it('by levelSequence.create, says whether the new sequence is shown', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    const fs = projectFs()
    let pending = false
    let written: () => void = () => undefined
    const writing = new Promise<void>(resolve => (written = resolve))
    useProjectStore.setState({
      fs: {
        ...fs,
        write: async (path, data) => {
          if (path.endsWith('Late.seq.json')) {
            pending = true
            await writing
          }
          await fs.write(path, data)
        },
      },
    })

    const creating = ok('levelSequence.create', { template: 'custom', name: 'Late' })
    await vi.waitFor(() => expect(pending).toBe(true))
    await ok('levelSequence.settings', { fps: 30 })
    written()
    // `as`: `levelSequence.create` answers the path it wrote, and whether it is shown.
    const answer = (await creating) as { path: string; shown: boolean }

    expect(answer.shown).toBe(false)
    expect(shown()).toBe(intro)
  })

  // A question left open outlasts the hold other tabs keep on its name: their file stays.
  it('by levelSequence.create, refuses a file written at its name while its question was open', async () => {
    await introShownUnsaved()
    let answer: (choice: CloseChoice) => void = () => undefined
    ask.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)))

    const creating = runAction('levelSequence.create', { template: 'custom', name: 'Shot' }, 'ui')
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    await projectFs().write('Sequences/Shot.seq.json', 'theirs')
    answer('discard')

    expect(await creating).toMatchObject({
      ok: false,
      error: expect.stringMatching(/already exists/),
    })
    expect(decoder.decode(await projectFs().read('Sequences/Shot.seq.json'))).toBe('theirs')
  })

  // Refused with no wait: nothing is laid down for it, the sequences' folder included.
  it('by levelSequence.create, refuses an agent that said nothing before laying its folder', async () => {
    // `as`: `levelSequence.create` answers the path it wrote.
    const { path: intro } = (await ok('levelSequence.create', {
      template: 'custom',
      name: 'Intro',
      folder: 'Cinematics',
      open: false,
    })) as { path: string }
    await ok('files.open', { path: intro })
    await ok('levelSequence.settings', { fps: 30 })
    expect(await projectFs().stat('Sequences')).toBeNull()

    expect(await errorOf('levelSequence.create', { template: 'custom', name: 'Shot' })).toMatch(
      /saveFirst/,
    )
    expect(await projectFs().stat('Sequences')).toBeNull()
  })

  // Another project opened while the person answered: nothing of this one is made in it.
  it('by levelSequence.create, makes nothing once its project was left during its question', async () => {
    await introShownUnsaved()
    let answer: (choice: CloseChoice) => void = () => undefined
    ask.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)))

    const creating = runAction('levelSequence.create', { template: 'custom', name: 'Shot' }, 'ui')
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    const next = memoryFileSystem({})
    useProjectStore.setState({ fs: next })
    answer('discard')

    expect(await creating).toMatchObject({ ok: false })
    expect(await next.stat('Sequences/Shot.seq.json')).toBeNull()
  })

  // A sequence is a document of its own: the level's tab closing on the way changes nothing of it.
  it('by levelSequence.create, shows the new sequence though the level’s tab closes meanwhile', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    const fs = projectFs()
    let closed = false
    const closing = <T>(read: () => Promise<T>): Promise<T> => {
      if (!closed) closePanel('level')
      closed = true
      return read()
    }
    useProjectStore.setState({
      fs: {
        ...fs,
        list: dir => closing(() => fs.list(dir)),
        stat: path => closing(() => fs.stat(path)),
      },
    })

    // `as`: `levelSequence.create` answers the path it wrote, and whether it is shown.
    const answer = (await ok('levelSequence.create', { template: 'custom', name: 'Shot' })) as {
      path: string
      shown: boolean
    }

    expect(answer.shown).toBe(true)
    expect(trailNow()).toEqual([answer.path])
    expect(openDocumentIds()).not.toContain('level')
  })

  // Launched from anywhere: with no scene, its tab is a stage of its own, and it works with none.
  it('by levelSequence.create with no scene open, shows it, working with no scene', async () => {
    documentsCentre([['material', MATERIAL]])
    useLevelStore.setState({ level: null, path: null })

    // `as`: `levelSequence.create` answers the path it wrote, and whether it is shown.
    const answer = (await ok('levelSequence.create', { template: 'custom', name: 'Later' })) as {
      path: string
      shown: boolean
      sequence: Sequence
    }

    expect(answer.shown).toBe(true)
    expect(answer.sequence.levelId).toBeNull()
    expect(shown()).toBe(answer.path)
    expect(await ok('levelSequence.get', {})).toMatchObject({
      workingScene: null,
      tabShows: 'stage',
    })
  })

  it('opens with no scene open: a sequence is a document of its own', async () => {
    const intro = await made('Intro')
    documentsCentre([['material', MATERIAL]])

    await ok('files.open', { path: intro })

    expect(shown()).toBe(intro)
    expect(openDocumentIds()).toContain(documentId('levelSequence', intro))
  })
})

describe('a sub-sequence gone down into', () => {
  it('takes the place of the one shown, its trail growing, which agents read', async () => {
    const { master, shot, take } = await wentDown()

    expect(shown()).toBe(take)
    // `as`: the summary `levelSequence.get` answers, read for its trail.
    const read = (await ok('levelSequence.get', {})) as { trail: string[] }
    expect(read.trail).toEqual([master, shot, take])
    // `as`: what `editor.state` answers of the Sequence editor.
    const state = (await ok('editor.state', {})) as { sequenceEditor: { trail: string[] } }
    expect(state.sequenceEditor.trail).toEqual([master, shot, take])
  })

  // files.open of a sequence on the trail is the way back up: the breadcrumb's crumbs run it.
  it('goes back up by files.open asking nothing, what it left below kept', async () => {
    const { master, shot, take } = await wentDown()
    await ok('levelSequence.settings', { fps: 30 })

    await ok('files.open', { path: shot })

    expect(shown()).toBe(shot)
    expect(unsaved(take)).toBe(true)
    // `as`: what `editor.state` answers of the Sequence editor.
    const state = (await ok('editor.state', {})) as {
      sequenceEditor: { trail: string[]; unsaved: string[]; offTrail: string[] }
    }
    expect(state.sequenceEditor).toMatchObject({
      trail: [master, shot],
      unsaved: [take],
      offTrail: [],
    })
  })

  // As in the reference editor: going down is no leave, the parent stays open in memory.
  it('asks nothing on the way down: the one left stays kept with its unsaved work', async () => {
    const master = await made('Master')
    const shot = await made('Shot')
    const shotId = await nest(master, shot)
    await ok('files.open', { path: master })
    await ok('levelSequence.settings', { fps: 30 })

    await ok('levelSequence.enterSub', { subId: shotId })

    expect(shown()).toBe(shot)
    expect(unsaved(master)).toBe(true)
  })

  it('ends with a sequence opened off it, every unsaved one of it settled together', async () => {
    const { master, take } = await wentDown(true)
    await ok('levelSequence.settings', { fps: 30 })
    const other = await made('Other')

    const refused = await errorOf('files.open', { path: other })
    expect(refused).toContain(master)
    expect(refused).toContain(take)
    expect(shown()).toBe(take)

    await ok('files.open', { path: other, discardUnsaved: true })
    expect(shown()).toBe(other)
    expect([unsaved(master), unsaved(take)]).toEqual([false, false])
  })

  it('ends with the Sequence editor closed, every sequence it went into settled first', async () => {
    const { master, take } = await wentDown(true)
    const before = decoder.decode(await projectFs().read(master))

    expect(await errorOf('editor.closeDocument', { path: take })).toMatch(
      new RegExp(`unsaved work: ${master}`),
    )
    expect(shown()).toBe(take)

    await ok('editor.closeDocument', { path: take, saveFirst: true })
    expect(shown()).toBeNull()
    expect(unsaved(master)).toBe(false)
    expect(decoder.decode(await projectFs().read(master))).not.toBe(before)
  })

  // A question stays open while an agent works: what its trail went into meanwhile is settled too.
  it('ends settling what the trail went into while its question was open', async () => {
    const master = await made('Master')
    const shot = await made('Shot')
    const take = await made('Take')
    const shotId = await nest(master, shot)
    const takeId = await nest(shot, take)
    await ok('files.open', { path: master })
    await ok('levelSequence.settings', { fps: 30 })
    await ok('levelSequence.enterSub', { subId: shotId })
    let answer: (choice: CloseChoice) => void = () => undefined
    ask.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)))

    const closing = runAction('editor.closeDocument', { path: shot }, 'ui')
    await vi.waitFor(() => expect(ask).toHaveBeenCalledOnce())
    await ok('levelSequence.enterSub', { subId: takeId })
    await ok('levelSequence.settings', { fps: 30 })
    answer('discard')
    await closing

    expect([unsaved(master), unsaved(take)]).toEqual([false, false])
  })

  // A file written whole can make a sub-sequence play one above it, which `addSub` refuses: the
  // trail cuts back to it rather than name it twice.
  it('cuts the trail back to a sequence gone into that is on it already', async () => {
    const { master, shot, take } = await wentDown()
    // `as`: the summary `levelSequence.get` answers, read for the sequence it holds.
    const read = (await ok('levelSequence.get', { path: take })) as { sequence: Sequence }
    const back = { id: 'back', path: shot, start: 0, duration: SECOND, offset: 0 }
    await ok('levelSequence.set', {
      path: take,
      sequence: { ...read.sequence, subs: [...read.sequence.subs, back] },
    })

    await ok('levelSequence.enterSub', { subId: 'back' })

    expect(trailNow()).toEqual([master, shot])
  })

  it('is refused for a sub-sequence the sequence shown does not play', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })

    expect(await errorOf('levelSequence.enterSub', { subId: 'nope' })).toMatch(
      /No sub-sequence nope/,
    )
    expect(shown()).toBe(intro)
  })
})

describe('a sequence moved or trashed', () => {
  /** What the file operations tell the documents once `from` went to `to`. */
  const moved = (from: string, to: string) => followOpenDocuments([{ from, to }], null, [])
  const trashed = (from: string) => moved(from, `.trash/1/${from}`)

  it('follows the sequence shown renamed, the ones above it kept on the trail', async () => {
    const { master, shot } = await wentDown()

    moved('Sequences/Take.seq.json', 'Sequences/Take 2.seq.json')

    expect(shown()).toBe('Sequences/Take 2.seq.json')
    expect(trailNow()).toEqual([master, shot, 'Sequences/Take 2.seq.json'])
  })

  it('follows a sequence above it renamed: its crumb leads there, and the end settles it', async () => {
    const { take } = await wentDown(true)

    moved('Sequences/Master.seq.json', 'Sequences/Main.seq.json')

    expect(trailNow()).toEqual(['Sequences/Main.seq.json', 'Sequences/Shot.seq.json', take])
    expect(await errorOf('files.open', { path: await made('Other') })).toMatch(
      /unsaved work: Sequences\/Main\.seq\.json/,
    )
  })

  // Saved at the end of the trail, its work would write the trashed file back.
  it('takes a trashed sequence above it off the trail, its unsaved work with it', async () => {
    const { master, shot, take } = await wentDown(true)

    trashed(master)

    expect(unsaved(master)).toBe(false)
    expect(trailNow()).toEqual([shot, take])
    await ok('files.open', { path: await made('Other') })
  })

  // Nothing settles in a file operation: the Sequence editor goes back up rather than close over work.
  it('goes back up when the sequence shown is trashed, the rest of the trail kept', async () => {
    const { master, shot, take } = await wentDown(true)

    trashed(take)

    expect(shown()).toBe(shot)
    expect(trailNow()).toEqual([master, shot])
    expect(unsaved(master)).toBe(true)
  })

  // Saved on leaving, its work would write the trashed file back.
  it('drops a trashed sequence edited off the trail with its unsaved work', async () => {
    const { outro } = await introShownUnsaved()
    await ok('levelSequence.settings', { path: outro, fps: 30 })
    expect(unsaved(outro)).toBe(true)

    trashed(outro)

    expect(unsaved(outro)).toBe(false)
  })
})

describe('tabs closed beside the Sequence editor', () => {
  /** The scene, a script and the Sequence editor each holding unsaved work, the material in front. */
  async function everythingUnsaved(): Promise<string> {
    const { intro } = await introShownUnsaved()
    editLevel('test', level => ({ ...level, name: 'Changed' }))
    openDocument('code', DOOR)
    editedTexts.add(DOOR)
    showDocumentTab(documentId('material', MATERIAL))
    return intro
  }

  it('refuses an agent naming every unsaved document of the call', async () => {
    await everythingUnsaved()

    const refused = await errorOf('editor.closeDocument', { path: MATERIAL, others: true })

    for (const path of [SCENE, DOOR, 'Sequences/Intro.seq.json']) expect(refused).toContain(path)
    expect(useLevelStore.getState().level).not.toBeNull()
  })

  /** The titles of the questions asked so far, in order. */
  const askedTitles = () => ask.mock.calls.map(([title]) => title).join(' | ')

  // The level's tab and the sequence's are two documents, closed in turn: a Cancel of the
  // sequence's question keeps it and its trail, the scene gone as answered before.
  it('keeps the sequence and its trail on a Cancel of its question, the scene gone as answered', async () => {
    const intro = await everythingUnsaved()
    answering({ Main: 'discard', Intro: 'cancel' })

    await runAction('editor.closeDocument', { path: MATERIAL, others: true }, 'ui')

    expect(askedTitles()).toMatch(/Main.*Intro/)
    expect(useLevelStore.getState().level).toBeNull()
    expect(unsaved(intro)).toBe(true)
    expect(shown()).toBe(intro)
    expect(editedTexts.has(DOOR)).toBe(true)
  })

  // A sequence is a document of its own: its tab stays, a stage of its own, its trail and its work
  // with it. Closing the scene asks nothing of them, an agent's call included.
  it('leaves the sequence, its trail and its work when the level’s tab closes', async () => {
    const { intro } = await introShownUnsaved()
    const shot = await made('Shot')
    // `as`: `levelSequence.addSub` answers the sub-sequence it laid.
    const laid = (await ok('levelSequence.addSub', { sequence: shot, time: 0 })) as {
      subId: string
    }
    await ok('levelSequence.enterSub', { subId: laid.subId })

    // `as`: what `editor.closeDocument` answers it closed.
    const answer = (await ok('editor.closeDocument', { path: 'level' })) as {
      closed: { kind: string; path: string }[]
    }

    expect(answer.closed).toEqual([{ kind: 'level', path: SCENE }])
    expect(useLevelStore.getState().level).toBeNull()
    expect(shown()).toBe(shot)
    expect(trailNow()).toEqual([intro, shot])
    expect(unsaved(intro)).toBe(true)
    expect(ask).not.toHaveBeenCalled()
  })

  it('keeps the scene and its Sequence editor on a Cancel of the scene’s question', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    editLevel('test', level => ({ ...level, name: 'Changed' }))
    ask.mockResolvedValue('cancel')

    await runAction('editor.closeDocument', { path: 'level' }, 'ui')

    expect(useLevelStore.getState().level).not.toBeNull()
    expect(shown()).toBe(intro)
  })

  // The level's close takes the Sequence editor with it: nothing is left to say it was not open.
  it('closing every other tab says nothing of the Sequence editor gone with the level', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    const said = () => useLogStore.getState().entries.filter(entry => entry.source === 'documents')
    const before = said().length

    await ok('editor.closeDocument', { path: MATERIAL, others: true }, 'ui')

    expect(shown()).toBeNull()
    expect(said()).toHaveLength(before)
  })

  // A sequence's tab is a tab like any other: the level's Close other tabs closes it, its trail
  // ending with it.
  it('closing every tab but the level closes the sequence’s tab too, its trail ended', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    const closeOthers = () =>
      tabMenuRows('level').find(row => 'key' in row && row.key === 'closeOthers')
    expect(closeOthers()).toMatchObject({ disabled: false })

    await ok('editor.closeDocument', { path: 'level', others: true }, 'ui')

    expect(shown()).toBeNull()
    expect(trailNow()).toEqual([])
    expect(openDocumentIds()).toEqual(['level'])
    expect(closeOthers()).toMatchObject({ disabled: true })
  })

  // A tab like any other: the sequence's Close other tabs closes the level's too.
  it('closes the level’s tab from the sequence’s Close other tabs, the sequence kept', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    await ok('editor.closeDocument', { path: MATERIAL })
    const closeOthers = () =>
      tabMenuRows(documentId('levelSequence', intro)).find(
        row => 'key' in row && row.key === 'closeOthers',
      )
    expect(closeOthers()).toMatchObject({ disabled: false })

    await ok('editor.closeDocument', { path: intro, others: true }, 'ui')

    expect(openDocumentIds()).toEqual([documentId('levelSequence', intro)])
    expect(shown()).toBe(intro)
  })

  // The scene's tab stays open; the sequence's is not asked about: it does not close.
  it('tells a person whose scene did not save at the level’s turn that its tab stays open', async () => {
    await everythingUnsaved()
    useProjectStore.setState({
      fs: refusingWrites(projectFs(), path => /\.(scene|seq)\.json$/.test(path)),
    })
    answering({ Main: 'save', Intro: 'save' })

    const result = await runAction('editor.closeDocument', { path: 'level' }, 'ui')

    expect(result.ok ? [] : result.toPerson).toEqual([
      i18n.t('documents.closeSaveFailed', { path: SCENE, error: 'The disk is full' }),
    ])
    expect(askedTitles()).not.toMatch(/Intro/)
    expect(sceneUnsaved()).toBe(true)
  })

  // Saved by the round, then another scene opened into the level's tab: said as saved.
  it('tells an agent the scene its round saved was saved, another scene taking its tab', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    editLevel('test', level => ({ ...level, name: 'Changed' }))
    const fs = projectFs()
    useProjectStore.setState({
      fs: {
        ...fs,
        write: async (path, data) => {
          await fs.write(path, data)
          if (path !== SCENE) return
          openLevel(OTHER_SCENE, emptyLevel('Other'))
          openDocument('level', OTHER_SCENE)
        },
      },
    })

    // `as`: what `editor.closeDocument` answers it closed, and its notes.
    const answer = (await ok('editor.closeDocument', { path: 'level', saveFirst: true })) as {
      closed: unknown[]
      notes: string[]
    }

    expect(answer.notes).toEqual([
      expect.stringContaining(`${SCENE} was saved; its tab is not open any more`),
    ])
    expect(useLevelStore.getState().path).toBe(OTHER_SCENE)
  })

  // The Sequence editor keeps its view open till it goes: dropped before, a sequence would be read back
  // by it, and held for good.
  it.each([
    [
      'its tab closed',
      () => runAction('editor.closeDocument', { path: 'Sequences/Intro.seq.json' }, 'ui'),
    ],
    [
      'another sequence opened',
      () => runAction('files.open', { path: 'Sequences/Outro.seq.json' }, 'ui'),
    ],
  ])('holds nothing of a sequence a person did not save, %s', async (_way, leave) => {
    const { intro } = await introShownUnsaved()
    const view = viewOfShown()

    expect(await leave()).toMatchObject({ ok: true })
    view.stop()
    await Promise.all(view.reads)

    expect(view.reads).toHaveLength(0)
    expect(sequenceDocuments.entryOf(intro)).toBeNull()
  })

  // Neither ends the trail: the sequence stays shown with what it holds unsaved, asked nothing.
  it.each([
    ['the level’s tab closed', () => runAction('editor.closeDocument', { path: 'level' }, 'ui')],
    ['another scene opened', () => runAction('level.open', { path: OTHER_SCENE }, 'ui')],
  ])('keeps the sequence shown with its unsaved work, %s', async (_way, leave) => {
    const { intro } = await introShownUnsaved()

    expect(await leave()).toMatchObject({ ok: true })

    expect(shown()).toBe(intro)
    expect(unsaved(intro)).toBe(true)
    expect(ask).not.toHaveBeenCalled()
  })

  it('keeping the sequence shown closes its level too, the trail and its work kept', async () => {
    const { intro } = await introShownUnsaved()

    await ok('editor.closeDocument', { path: intro, others: true, discardUnsaved: true })

    expect(shown()).toBe(intro)
    expect(unsaved(intro)).toBe(true)
    expect(useLevelStore.getState().level).toBeNull()
  })
})

describe('another scene opened, the Sequence editor kept', () => {
  // The scene alone is settled: the sequence works on, its tab showing the new scene's world or a
  // stage of its own.
  it('level.open settles the scene alone, the Sequence editor keeping its trail and its work', async () => {
    const { intro } = await introShownUnsaved()
    editLevel('test', level => ({ ...level, name: 'Changed' }))

    const refused = await errorOf('level.open', { path: OTHER_SCENE })
    expect(refused).toContain(SCENE)
    expect(refused).not.toContain(intro)

    await ok('level.open', { path: OTHER_SCENE, discardUnsaved: true })
    expect(useLevelStore.getState().path).toBe(OTHER_SCENE)
    expect(shown()).toBe(intro)
    expect(unsaved(intro)).toBe(true)
  })

  // Dropped in turn, as the scene's Don't save always was: an agent's call waiting behind the
  // question finds nothing of it to save. The sequence is no part of it.
  it('level.create drops what a person did not save before a call queued behind it saves it', async () => {
    const { intro } = await introShownUnsaved()
    editLevel('test', level => ({ ...level, name: 'Changed' }))
    let answer: (choice: CloseChoice) => void = () => undefined
    const answered = new Promise<CloseChoice>(resolve => (answer = resolve))
    ask.mockImplementation(() => answered)
    const fs = projectFs()
    const written: string[] = []
    useProjectStore.setState({
      fs: {
        ...fs,
        write: async (path, data) => {
          written.push(path)
          await fs.write(path, data)
        },
      },
    })

    const creating = runAction('level.create', { name: 'New' }, 'ui')
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    const agent = runAction('level.open', { path: OTHER_SCENE, saveFirst: true }, AGENT)
    await new Promise(resolve => setTimeout(resolve, 0))
    answer('discard')
    await Promise.all([creating, agent])

    expect(written).not.toContain(SCENE)
    expect(written).not.toContain(intro)
  })

  // What no view still shows is dropped in turn — the scene, as it always was —; a sequence waits
  // for the Sequence editor to go, unsaved to every other settling meanwhile.
  it('drops in turn the scene a person did not save, a sequence once its caller says', async () => {
    const { intro } = await introShownUnsaved()
    editLevel('test', level => ({ ...level, name: 'Changed' }))
    const viewed = (document: HeldDocument) => document.kind === 'levelSequence'

    const dropped = await settleBeforeClosing(
      'ui',
      { saveFirst: false, discardUnsaved: false },
      () => true,
      viewed,
    )

    expect(sceneUnsaved()).toBe(false)
    expect(unsaved(intro)).toBe(true)
    expect(unsavedDocuments()).toEqual([])
    dropDocuments(dropped ?? [])
    expect(unsaved(intro)).toBe(false)
  })

  // The scene renamed while its question is open is the same scene: a Cancel keeps its Sequence editor.
  it('level.open called off keeps the Sequence editor of the scene renamed meanwhile', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    editLevel('test', level => ({ ...level, name: 'Changed' }))
    let answer: (choice: CloseChoice) => void = () => undefined
    ask.mockImplementationOnce(() => new Promise(resolve => (answer = resolve)))

    const opening = runAction('level.open', { path: OTHER_SCENE }, 'ui')
    await vi.waitFor(() => expect(ask).toHaveBeenCalled())
    moveLevelDocument(SCENE_DOCUMENT, 'Scenes/Renamed.scene.json')
    answer('cancel')

    expect(await opening).toMatchObject({ ok: true, data: { cancelled: true } })
    expect(shown()).toBe(intro)
  })

  it('level.open of the same scene keeps its Sequence editor and its trail', async () => {
    const { intro } = await introShownUnsaved()

    await ok('level.open', { path: SCENE })

    expect(shown()).toBe(intro)
    expect(unsaved(intro)).toBe(true)
  })

  it('level.create over a name taken leaves the scene and its Sequence editor as they were', async () => {
    const { intro } = await introShownUnsaved()

    expect(await errorOf('level.create', { name: 'Other', discardUnsaved: true })).toMatch(
      /already exists/,
    )
    expect(shown()).toBe(intro)
    expect(unsaved(intro)).toBe(true)
  })

  // Failing after its question: the old scene stays, its Sequence editor with it.
  it('level.create that fails to write keeps the scene and its Sequence editor', async () => {
    const intro = await made('Intro')
    await ok('files.open', { path: intro })
    useProjectStore.setState({
      fs: refusingWrites(projectFs(), path => path.endsWith('.scene.json')),
    })

    expect(await errorOf('level.create', { name: 'New', discardUnsaved: true })).toMatch(
      /The disk is full/,
    )
    expect(useLevelStore.getState().path).toBe(SCENE)
    expect(shown()).toBe(intro)
  })
})

describe('an edit naming another sequence', () => {
  it('shows it in place of a clean one, and works unseen beside unsaved work', async () => {
    const intro = await made('Intro')
    const outro = await made('Outro')
    await ok('files.open', { path: intro })

    await ok('levelSequence.settings', { path: outro, fps: 30 })
    expect(shown()).toBe(outro)

    await ok('levelSequence.settings', { path: intro, fps: 30 })
    expect(shown()).toBe(outro)
    expect(unsaved(intro)).toBe(true)
    // `as`: what `editor.state` answers of the Sequence editor.
    const state = (await ok('editor.state', {})) as { sequenceEditor: { offTrail: string[] } }
    expect(state.sequenceEditor.offTrail).toEqual([intro])
  })
})
