import { foldForFileName } from '@shared/domain/fileName'
import { orElse } from '@shared/promises'
import { documentPathFor } from '@/model/project'
import {
  askTabsHolds,
  holdsOpenProject,
  onOpenProjectChange,
  onTabClaim,
  onTabsAsk,
  openProjectId,
  ProjectChanged,
  projectFs,
  requireOpenProject,
  takeBackUnlessOpen,
  tellTabsClaim,
  useProjectStore,
  type Hold,
} from '@/stores/project'
import { normalizePath, walkFiles, type FileSystem } from '@/vfs/types'

/** Until when each holder holds a path: this tab (`MINE`), or another tab by its id. */
type Holds = Map<string, number>
const MINE = ''

/**
 * The paths given out for a document being made, by their folded form, each with who holds it —
 * this tab, or another by its id — and until when: two documents made at once — two presses,
 * an agent's parallel calls, two tabs — would each find the same name free, and the second write
 * the first's file over. A path stays held while its document is made (`making`), let go once
 * made — written, it is a file then — or failed, its name free for the next try. One a picker
 * never says how it made goes after `CLAIM_MS`; another tab's under way after `REMOTE_MAKING_MS`
 * — its end is told, but a tab closed on the way tells nothing. Each holder's hold is its own:
 * none's word ends another's.
 */
const claimed = new Map<string, Holds>()
const CLAIM_MS = 30_000
const REMOTE_MAKING_MS = 10 * 60_000
/** Until when this tab holds a path it is making: until told it is made, however long. */
const MAKING_UNTIL = Number.POSITIVE_INFINITY
// Another project's names are its own; one joined asks its tabs what they hold, told once and
// missed while this tab had another open.
onOpenProjectChange(() => {
  claimed.clear()
  askTabsHolds()
})

/** `path` held by `holder` until `until`, or let go by it (0); gone once nobody holds it. */
function hold(path: string, holder: string, until: number): void {
  const folded = foldForFileName(path)
  const holds = claimed.get(folded) ?? new Map<string, number>()
  if (until > Date.now()) holds.set(holder, until)
  else holds.delete(holder)
  if (holds.size) claimed.set(folded, holds)
  else claimed.delete(folded)
}

// Another tab's hold, as this tab's own — the project's files are every tab's.
onTabClaim(({ tab, claim: path, hold: kind }) =>
  hold(
    path,
    tab,
    kind === null ? 0 : Date.now() + (kind === 'making' ? REMOTE_MAKING_MS : CLAIM_MS),
  ),
)

// A tab joining the project asks: what this one holds, it hears again.
onTabsAsk(() => {
  settleClaims()
  for (const [folded, holds] of claimed) {
    const until = holds.get(MINE)
    if (until !== undefined) tellTabsClaim(folded, until === MAKING_UNTIL ? 'making' : 'pick')
  }
})

/** Held for a pick's while, or (`making`) until its document is made; told to the other tabs. */
function claim(path: string, kind: Hold): void {
  hold(path, MINE, kind === 'making' ? MAKING_UNTIL : Date.now() + CLAIM_MS)
  tellTabsClaim(path, kind)
}

/**
 * `path` let go, told to the tabs of `project`; held here no more while that project is still the
 * open one — another one's holds are its own, the same path among them.
 */
function release(path: string, project: string | undefined): void {
  if (openProjectId() === project) hold(path, MINE, 0)
  tellTabsClaim(path, null, project)
}

/**
 * The project each path a picker gave out was picked in, by path, with the files it was picked for
 * when its caller named them: made in another one opened since, it would name a file that project
 * may hold already.
 */
const pickedIn = new Map<string, { project: string | undefined; files?: FileSystem }>()

/** Lets go of the holds past their time. */
function settleClaims(): void {
  const now = Date.now()
  for (const [folded, holds] of claimed) {
    for (const [holder, until] of holds) if (until <= now) holds.delete(holder)
    if (!holds.size) claimed.delete(folded)
  }
}

/**
 * `make` run for a document at `path`, which a picker gave out: the path held until it ends,
 * however long — a question asked on the way, a slow write —, then let go, made or not. What it
 * answers. Refused (`ProjectChanged`), its pick let go of, when the name was picked in another
 * project than the open one, or for files no longer the open project's. Its files no longer the
 * open project's once it ran, `path` is taken back from them and it is refused:
 * what its caller does next — open it, hold it, add it to a scene — would land in the wrong
 * project. Unless `keep`: a copy saved under a new name is the person's work, and stays where it
 * was written.
 */
export async function making<T>(
  path: string,
  make: () => Promise<T>,
  { keep = false }: { keep?: boolean } = {},
): Promise<T> {
  const project = openProjectId()
  const folded = foldForFileName(path)
  const pick = pickedIn.get(folded)
  pickedIn.delete(folded)
  // The files it was picked for, else the open project's: what `make` writes into.
  const files = pick?.files ?? useProjectStore.getState().fs
  if (pick && (pick.project !== project || (pick.files && !holdsOpenProject(pick.files)))) {
    release(path, pick.project)
    throw new ProjectChanged()
  }
  claim(path, 'making')
  try {
    const made = await make()
    if (files && !keep) await takeBackUnlessOpen(files, path)
    return made
  } finally {
    release(path, project)
  }
}

/**
 * What a picker may be given: the paths `taken` in place of the folder's (a control map walks the
 * whole project's, as ADS's does, a series its own); the `files` of the project the action was
 * asked in, refused once they are no longer the open project's — before any walk or claim in the
 * one opened since.
 */
type PickOptions = { taken?: readonly string[]; files?: FileSystem }

/**
 * ADS's `availablePath`: where a new document named `stem` goes in `folder` — `stem`, then
 * `stem-2`, `stem-3`… past what is taken, case aside: what the folder holds, or the paths given.
 * Held until its document is made (`making`).
 */
export async function availableDocumentPath(
  stem: string,
  folder: string,
  extension: string,
  { taken, files }: PickOptions = {},
): Promise<string> {
  if (files) requireOpenProject(files)
  settleClaims()
  const project = openProjectId()
  const paths =
    taken ??
    (await orElse(walkFiles(files ?? projectFs(), normalizePath(folder)), [])).map(
      file => file.path,
    )
  // Another project opened during the walk: its tabs are told no name it never asked for.
  if (openProjectId() !== project) throw new ProjectChanged()
  // Folded as the « Nouveau document » window folds: « Fumée » typed or copied (NFD) is one name.
  // Held from the pick on, with no wait between: a call at once picks past it.
  const occupied = new Set([...paths.map(foldForFileName), ...claimed.keys()])
  let copy = 1
  let path = documentPathFor(stem, folder, extension)
  while (occupied.has(foldForFileName(path))) {
    copy += 1
    path = documentPathFor(`${stem}-${copy}`, folder, extension)
  }
  claim(path, 'pick')
  pickedIn.set(foldForFileName(path), { project, files })
  return path
}

/**
 * Where the document named `name` goes in `folder`, refused when a file is there already — or one
 * of the paths given (`taken`) — or one of that name is being made. Held until its document is
 * made (`making`).
 */
export async function claimedPath(
  name: string,
  folder: string,
  extension: string,
  { taken, files }: PickOptions = {},
): Promise<string> {
  if (files) requireOpenProject(files)
  settleClaims()
  const project = openProjectId()
  const path = documentPathFor(name, folder, extension)
  const folded = foldForFileName(path)
  if (claimed.has(folded)) throw new Error(`${path} is being made`)
  // Held before the disk is asked: a call at once with the same name is refused here.
  claim(path, 'pick')
  try {
    const exists = taken
      ? taken.some(one => foldForFileName(one) === folded)
      : await (files ?? projectFs()).stat(path)
    if (exists) throw new Error(`${path} already exists`)
    // Another project opened during the look: the name is let go of where it was told.
    if (openProjectId() !== project) throw new ProjectChanged()
  } catch (error) {
    release(path, project)
    throw error
  }
  pickedIn.set(folded, { project, files })
  return path
}

/**
 * Where a new document goes: the name given (`claimedPath`); else the first free `stem`, `stem-2`…
 * (`availableDocumentPath`), each given the same `PickOptions`.
 */
export async function newDocumentPath({
  name,
  stem,
  folder,
  extension,
  ...options
}: {
  name?: string
  stem: string
  folder: string
  extension: string
} & PickOptions): Promise<string> {
  return name
    ? claimedPath(name, folder, extension, options)
    : availableDocumentPath(stem, folder, extension, options)
}
