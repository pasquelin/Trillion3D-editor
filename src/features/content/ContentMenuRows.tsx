import {
  mdiBookmarkPlusOutline,
  mdiContentCopy,
  mdiContentDuplicate,
  mdiDeleteEmptyOutline,
  mdiDeleteRestore,
  mdiFileImportOutline,
  mdiFolderOpenOutline,
  mdiFolderPlusOutline,
  mdiInformationOutline,
  mdiOpenInNew,
  mdiRenameBoxOutline,
  mdiRenameOutline,
  mdiSelectionSearch,
  mdiSendOutline,
  mdiShapePlusOutline,
  mdiTrashCanOutline,
  mdiTuneVariant,
} from '@mdi/js'
import type { TFunction } from 'i18next'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { commandDescriptor } from '@shared/domain/command'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { closingRow } from '@/components/closingRow'
import { act } from '@/core/actions/registry'
import { Separator } from '@/components/Separator'
import { SubmenuRow } from '@/components/SubmenuRow'
import { commandChord } from '@/hooks/useShortcutLabel'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useSubmenus } from '@/hooks/useSubmenus'
import { creatablesOfRole, kindFacts } from '@/features/document/creatable'
import { createDocumentOfKind } from '@/features/document/newDocument'
import { showBulkRename } from '@/features/shell/dialogStore'
import { needs } from '@/features/shell/menuRefusals'
import { openPathOf } from '@/features/shell/documents'
import { isSkySource, opensAsSky } from '@/model/skybox'
import { roleFolderOf, roleOfFolder } from '@/project/roleFolders'
import { useLevelStore } from '@/stores/level'
import {
  copyPaths,
  createFolder,
  deleteEntries,
  duplicateEntries,
  emptyTrash,
  openEntry,
  restoreEntries,
} from './contentCommands'
import { CollectionMenuRows } from './CollectionMenuRows'
import { createCollection } from './collectionCommands'
import { revealEntry, startRename } from './contentStore'
import { actorCites } from './fileInfo'
import { pickAndImportFiles } from './importFiles'
import { baseColourTargets } from './baseColour'
import { assetPathOf, isInTrash, isMovable, type ListedEntry } from './fileOps'
import { KIND_ICON, KIND_INK } from './kindStyle'

/**
 * What a right-click offers. `entries` are what it was on (empty on blank space); `folder` is
 * where something new would go. `creates` adds what can be made there, which a file omits.
 */
export type ContentMenuTarget = {
  folder: string
  entries: readonly ListedEntry[]
  creates: boolean
  /** Whether the entries were found by a search, so "show in folder" means something. */
  searched?: boolean
}

type Words = { label: string; hint: string }

function row(
  key: string,
  icon: string,
  { label, hint }: Words,
  run: () => void,
  {
    refused,
    ...extra
  }: {
    /** What to do first: the row is greyed, and its tooltip says this rather than what it does. */
    refused?: string | null
    shortcut?: string
    ink?: string
  } = {},
): MenuRowSpec {
  const waits = refused ? { disabled: true } : undefined
  return closingRow({ key, icon, label, tip: HINT_RIGHT(refused || hint), ...extra, ...waits }, run)
}

const words = (t: TFunction, label: string, hint = `${label}Hint`): Words => ({
  label: t(label),
  hint: t(hint),
})

/**
 * What can be made in `folder`, each row on its own: the menus place them in different groups.
 * `kinds` are the « Nouveau document » window on each kind, in this folder, as ADS's explorer rows
 * are, but what the folder's role is for rather than a fixed list: its kinds, every one where no
 * role says (`creatablesOfRole`), worded and explained as File › New file words them.
 */
function makers(folder: string, t: TFunction) {
  const refused = isInTrash(folder) ? t('content.needs.notInTrash') : null
  const make = (key: string, icon: string, label: string, run: () => void) =>
    row(key, icon, words(t, label), run, { refused })
  return {
    folder: make('newFolder', mdiFolderPlusOutline, 'explorer.newFolder', () => {
      void createFolder(folder)
    }),
    kinds: creatablesOfRole(roleOfFolder(folder)).map(kind =>
      row(
        `new-${kind}`,
        KIND_ICON[kind],
        {
          label: t(`documents.newByKind.${kind}`),
          hint: t(commandDescriptor(kindFacts(kind).command)?.helpKey ?? ''),
        },
        () => void createDocumentOfKind(kind, folder),
        { refused },
      ),
    ),
    import: make('import', mdiFileImportOutline, 'content.menu.import', () => {
      void pickAndImportFiles(folder)
    }),
  }
}

/** What can be made in `folder`: the Add button's menu. A collection gathers files from any
 *  folder, so it is offered here too, the browser's one « + » (AGENTS.md: one entry point). */
export function creationRows(folder: string, t: TFunction): MenuRowSpec[] {
  const made = makers(folder, t)
  const collection = row(
    'newCollection',
    mdiBookmarkPlusOutline,
    words(t, 'content.collections.new'),
    () => void createCollection(),
  )
  return [made.folder, ...made.kinds, made.import, collection]
}

/** A name is typed where the entry is drawn: in the files of the folder that holds it. */
function rename(entry: ListedEntry): void {
  revealEntry(entry.path)
  startRename(entry.path)
}

/**
 * The rows, in ADS's groups (`entryMenu.ts`): what the entry is, what it is copied as, what is
 * done to it, then what is made beside it. Greyed rather than dropped, as ADS's are: a menu whose
 * length follows the selection cannot be learnt.
 */
function groupsFor(
  target: ContentMenuTarget,
  t: TFunction,
  levelOpen: boolean,
  usedInLevel: boolean,
): MenuRowSpec[][] {
  const { folder, entries, creates, searched } = target
  const paths = entries.map(entry => entry.path)
  const [only] = entries.length === 1 ? entries : []
  // A compiled model is opened into no tab: it is placed in the scene, as a drag places it.
  const opening = only?.manifest
    ? row(
        'place',
        mdiShapePlusOutline,
        words(t, 'content.menu.place'),
        () => void openEntry(only),
        // Not from the trash: the scene would point at a file waiting to be erased.
        {
          refused:
            needs(levelOpen, 'common.needs.openScene') ??
            needs(!isInTrash(only.path), 'content.needs.restoreFirst'),
          shortcut: commandChord('explorer.open'),
        },
      )
    : row('open', mdiOpenInNew, words(t, 'content.menu.open'), () => only && void openEntry(only), {
        refused: needs(Boolean(only), 'content.needs.oneFile'),
        shortcut: commandChord('explorer.open'),
      })
  const trashed = paths.length > 0 && paths.every(isInTrash)
  const movable = paths.length > 0 && paths.every(isMovable)
  const fixed: [met: boolean, sentence: string] = [
    movable,
    paths.some(isInTrash) ? 'content.needs.restoreFirst' : 'content.needs.fixed',
  ]
  const trashing = trashed
    ? row('restore', mdiDeleteRestore, words(t, 'content.menu.restore'), () => {
        void restoreEntries(paths)
      })
    : row(
        'trash',
        mdiTrashCanOutline,
        words(t, 'explorer.trash', 'content.menu.trashHint'),
        () => void deleteEntries(paths),
        { refused: needs(...fixed), shortcut: commandChord('explorer.delete') },
      )
  const emptying = isInTrash(folder)
    ? [
        [
          row('emptyTrash', mdiDeleteEmptyOutline, words(t, 'content.menu.emptyTrash'), () => {
            void emptyTrash()
          }),
        ],
      ]
    : []

  const made = makers(folder, t)
  // ADS's blank menu: bring files in, then make something.
  if (!paths.length) return [[made.import], [made.folder, ...made.kinds], ...emptying]

  return [
    [
      opening,
      row(
        'reveal',
        mdiFolderOpenOutline,
        words(t, 'content.menu.reveal'),
        () => {
          if (only) revealEntry(only.path)
        },
        {
          refused:
            needs(Boolean(only), 'content.needs.oneFile') ??
            needs(Boolean(searched), 'content.needs.searchOnly'),
        },
      ),
      // ADS's identity rows end on the file's information: who cites it, what it cites, its size.
      row(
        'fileInfo',
        mdiInformationOutline,
        words(t, 'explorer.fileInfo'),
        () => only && act('files.info', { path: only.path, show: true }, 'menu'),
        {
          refused:
            needs(Boolean(only), 'content.needs.oneFile') ??
            needs(only?.kind === 'file', 'content.needs.fileOnly'),
        },
      ),
      // The actors of the open scene that use this asset, selected.
      row(
        'selectUsing',
        mdiSelectionSearch,
        words(t, 'content.menu.selectUsing'),
        () => only && act('level.selectUsing', { path: assetPathOf(only) }, 'menu'),
        {
          refused:
            needs(Boolean(only), 'content.needs.oneFile') ??
            needs(levelOpen, 'common.needs.openScene') ??
            needs(usedInLevel, 'content.needs.unused'),
        },
      ),
      // Per-asset build settings: a model's HLOD layers, grids and objects, and its rebuild.
      row(
        'compileSettings',
        mdiTuneVariant,
        words(t, 'content.menu.compileSettings'),
        () => only && act('compile.showModelSettings', { model: only.path }, 'menu'),
        {
          refused:
            needs(Boolean(only), 'content.needs.oneFile') ??
            needs(only?.asset === 'model', 'content.needs.modelsOnly') ??
            needs(!isInTrash(only?.path ?? ''), 'content.needs.restoreFirst'),
        },
      ),
    ],
    [
      row(
        'copyPath',
        mdiContentCopy,
        words(t, 'content.menu.copyPath'),
        () => void copyPaths(entries.map(assetPathOf)),
      ),
    ],
    [
      made.folder,
      row(
        'duplicate',
        mdiContentDuplicate,
        words(t, 'explorer.duplicate'),
        () => {
          void duplicateEntries(paths)
        },
        { refused: needs(...fixed), shortcut: commandChord('explorer.duplicate') },
      ),
      row('rename', mdiRenameOutline, words(t, 'explorer.rename'), () => only && rename(only), {
        refused: needs(Boolean(only), 'content.needs.oneFile') ?? needs(...fixed),
        shortcut: commandChord('explorer.rename'),
      }),
      row(
        'bulkRename',
        mdiRenameBoxOutline,
        words(t, 'content.bulkRename.row'),
        () => void showBulkRename(paths),
        { refused: needs(paths.length >= 2, 'content.needs.twoFiles') ?? needs(...fixed) },
      ),
      trashing,
    ],
    ...(creates ? [[...made.kinds, made.import]] : []),
    ...emptying,
  ]
}

/** Why the base colour row is greyed, by `baseColourTargets`' answer. */
const BASE_COLOUR_REFUSALS = {
  nothing: 'intents.materialChannelNothing',
  notMesh: 'intents.materialChannelNotMesh',
  fileMaterial: 'intents.materialChannelFile',
}

/**
 * ADS's « Envoyer vers » (`assetMenu.ts`), where a file can go beyond its own double-click, in
 * ADS's order: the sky, the material, then the row of the file itself. Left out when it opens onto
 * nothing, as there; greyed, saying why, when what it needs is not there. What ADS sends to a layer
 * or a montage has no gesture here yet (`docs/fr/audit-iso.md`).
 */
function SendToRows({ entry, onClose }: { entry: ListedEntry; onClose: () => void }) {
  const { t } = useTranslation()
  const submenus = useSubmenus()
  const { path } = entry
  if (entry.kind !== 'file' || isInTrash(path) || !isSkySource(path)) return null

  const sky = openPathOf('skybox')
  const asSky = opensAsSky(path, roleFolderOf('skyboxes'))
  // Read at the press that opened the menu, as `openPathOf` is: a menu is open for a moment.
  const { level, selection } = useLevelStore.getState()
  const meshes = baseColourTargets(level, selection)
  // ADS's `PICTURES`: a material is coloured by a picture, never by a film.
  const colours = entry.asset === 'texture'
  const rows = [
    row(
      'useAsSky',
      KIND_ICON.skybox,
      words(t, 'intents.skyboxSource'),
      () => sky && act('skybox.setSource', { path: sky, source: path }, 'menu'),
      { refused: sky ? null : t('intents.skyboxSourceNone'), ink: KIND_INK.skybox },
    ),
    ...(colours
      ? [
          row(
            'useAsBaseColour',
            KIND_ICON.material,
            words(t, 'intents.materialChannel'),
            () =>
              'ids' in meshes &&
              act(
                'level.updateActor',
                { ids: meshes.ids, patch: { material: { map: path } } },
                'menu',
              ),
            {
              refused: 'ids' in meshes ? null : t(BASE_COLOUR_REFUSALS[meshes.refused]),
              ink: KIND_INK.material,
            },
          ),
        ]
      : []),
    // The one a double-click does not do: a picture of the skyboxes folder opens as its sky.
    asSky
      ? row(
          'showPicture',
          KIND_ICON.texture,
          words(t, 'content.menu.showPicture'),
          () => act('files.open', { path }, 'menu'),
          { ink: KIND_INK.texture },
        )
      : row(
          'openAsSky',
          KIND_ICON.skybox,
          words(t, 'content.menu.openAsSky'),
          () => act('skybox.openPicture', { source: path }, 'menu'),
          { ink: KIND_INK.skybox },
        ),
  ]

  return (
    <>
      <Separator orientation="horizontal" className="self-center" />
      <SubmenuRow id="sendTo" label={t('assets.sendTo')} icon={mdiSendOutline} submenus={submenus}>
        {renderMenuRows(rows, onClose)}
      </SubmenuRow>
    </>
  )
}

export function ContentMenuRows({
  target,
  onClose,
}: {
  target: ContentMenuTarget
  onClose: () => void
}) {
  const { t } = useTranslation()
  const levelOpen = useLevelStore(state => state.level !== null)
  const [only] = target.entries.length === 1 ? target.entries : []
  const usedInLevel = useLevelStore(state =>
    Boolean(only && state.level?.actors.some(actor => actorCites(actor, only))),
  )

  return (
    <>
      {groupsFor(target, t, levelOpen, usedInLevel).map((group, at) => (
        <Fragment key={group[0]?.key ?? at}>
          {at > 0 && <Separator orientation="horizontal" className="self-center" />}
          {renderMenuRows(group, onClose)}
        </Fragment>
      ))}
      {only && <SendToRows entry={only} onClose={onClose} />}
      <CollectionMenuRows target={target} onClose={onClose} />
    </>
  )
}
