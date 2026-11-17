import {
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
} from '@mdi/js'
import type { TFunction } from 'i18next'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { commandHelpKey } from '@shared/domain/command'
import { renderMenuRows, type MenuRowSpec } from '@/components/menuRows'
import { closingRow } from '@/components/closingRow'
import { act } from '@/core/actions/registry'
import { projectModules, useModuleOn } from '@/engine/openProjectModules'
import { Separator } from '@/components/Separator'
import { SubmenuRow } from '@/components/SubmenuRow'
import { commandChord } from '@/hooks/useShortcutLabel'
import { HINT_RIGHT } from '@/helpers/tooltip'
import { useSubmenus, type Submenus } from '@/hooks/useSubmenus'
import { creatablesOfRole, kindFacts } from '@/features/document/creatable'
import { createDocumentOfKind } from '@/features/document/newDocument'
import { showBulkRename } from '@/features/shell/dialogStore'
import { needs, needsSceneTab, refusalInWords } from '@/features/shell/menuRefusals'
import { openPathOf } from '@/features/shell/documents'
import { canHang, isSkyDocument, isSkySource, opensAsSky } from '@/model/skybox'
import { roleFolderOf, roleOfFolder } from '@/project/roleFolders'
import { noLevel, useLevelStore } from '@/stores/level'
import { useOpenGameMode } from '@/stores/project'
import { basename } from '@/vfs/types'
import {
  copyPaths,
  createFolder,
  deleteEntries,
  duplicateEntries,
  emptyTrash,
  openEntries,
  placeModel,
  restoreEntries,
} from './contentCommands'
import { CollectionMenuRows } from './CollectionMenuRows'
import { revealEntry, startRename } from './contentStore'
import { actorCites, startAvatarOf } from './actorFiles'
import { pickAndImportFiles } from './importFiles'
import { baseColourTargets } from './baseColour'
import { assetPathOf, isInTrash, isMovable, NO_FACES, splitName, type ListedEntry } from './fileOps'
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
  /**
   * The project's exported faces (`projectFaces`), which open as pictures rather than as skies:
   * what « Envoyer vers » offers in place of a double-click. Absent, none is known.
   */
  faces?: ReadonlySet<string>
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
    kinds: creatablesOfRole(roleOfFolder(folder), projectModules()).map(kind =>
      row(
        `new-${kind}`,
        KIND_ICON[kind],
        {
          label: t(`documents.newByKind.${kind}`),
          hint: t(commandHelpKey(kindFacts(kind).command)),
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

/**
 * What can be made in `folder`: the Add button's menu, files and folders only. A collection is no
 * file: the « + » of the Collections row makes one (AGENTS.md: one entry point per action).
 */
export function creationRows(folder: string, t: TFunction): MenuRowSpec[] {
  const made = makers(folder, t)
  return [made.folder, ...made.kinds, made.import]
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
  // Not from the trash: a tab or a scene would point at a file waiting to be erased.
  const modelsKept = entries.every(entry => !entry.manifest || !isInTrash(entry.path))
  const opening = row(
    'open',
    mdiOpenInNew,
    words(t, 'content.menu.open'),
    () => void openEntries(entries),
    {
      refused: needs(modelsKept, 'content.needs.restoreFirst'),
      shortcut: commandChord('explorer.open'),
    },
  )
  const model = only?.manifest
  const placing = model
    ? [
        row(
          'place',
          mdiShapePlusOutline,
          words(t, 'content.menu.place'),
          () => void placeModel(model),
          {
            refused:
              needs(levelOpen, 'common.needs.openScene') ??
              needs(modelsKept, 'content.needs.restoreFirst'),
          },
        ),
      ]
    : []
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
      ...placing,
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
            // As the action refuses it: no scene open, or a sequence's own stage in front.
            refusalInWords(noLevel()) ??
            needs(usedInLevel, 'content.needs.unused'),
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
 * Where a picture or a 360° video goes besides the scene: into the sky being edited, onto the
 * material, then the row of the file itself (ADS's `assetMenu.ts`). Read at the press that opened
 * the menu, as `openPathOf` is: a menu is open for a moment. Nothing goes to a sky while the
 * project switches the sky off (`sky`): the picture is shown as a picture, never opened as one.
 */
function sourceRows(
  entry: ListedEntry,
  faces: ReadonlySet<string>,
  t: TFunction,
  sky: boolean,
): MenuRowSpec[] {
  const { path } = entry
  const open = openPathOf('skybox')
  const asSky = opensAsSky(path, roleFolderOf('skyboxes'), faces)
  const { level, selection } = useLevelStore.getState()
  const meshes = baseColourTargets(level, selection)
  // ADS's `PICTURES`: a material is coloured by a picture, never by a film.
  const colours = entry.asset === 'texture'
  return [
    ...(sky
      ? [
          row(
            'useAsSky',
            KIND_ICON.skybox,
            {
              label: t('intents.skyboxSource'),
              // Named, as several skies may be open: the one in front, else the first.
              hint: t('intents.skyboxSourceHint', {
                sky: open ? splitName(basename(open))[0] : '',
              }),
            },
            () => open && act('skybox.setSource', { path: open, source: path }, 'menu'),
            { refused: open ? null : t('intents.skyboxSourceNone'), ink: KIND_INK.skybox },
          ),
        ]
      : []),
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
              refused:
                needsSceneTab() ??
                ('ids' in meshes ? null : t(BASE_COLOUR_REFUSALS[meshes.refused])),
              ink: KIND_INK.material,
            },
          ),
        ]
      : []),
    // The one a double-click does not do: a picture of the skyboxes folder opens as its sky.
    ...(asSky
      ? [
          row(
            'showPicture',
            KIND_ICON.texture,
            words(t, 'content.menu.showPicture'),
            () => act('files.open', { path }, 'menu'),
            { ink: KIND_INK.texture },
          ),
        ]
      : sky
        ? [
            row(
              'openAsSky',
              KIND_ICON.skybox,
              words(t, 'content.menu.openAsSky'),
              () => act('skybox.openPicture', { source: path }, 'menu'),
              { ink: KIND_INK.skybox },
            ),
          ]
        : []),
  ]
}

/**
 * « Envoyer vers », where a file can go beyond its own double-click: behind the scene first, what a
 * person holding a picture most often means, then the rows of a picture or a video. Left out when
 * it opens onto nothing; greyed, saying why, when what it needs is not there. Any `.gltf` is offered
 * the scene: one filed outside the skyboxes folder is read as a model, and its greyed row says so.
 * What ADS sends to a layer or a video clip has no gesture here yet (`docs/fr/audit-iso.md`).
 */
function SendToRows({
  entry,
  faces,
  onClose,
  submenus,
}: {
  entry: ListedEntry
  faces: ReadonlySet<string>
  onClose: () => void
  submenus: Submenus
}) {
  const { t } = useTranslation()
  // A sky switched off by the project: nothing is hung nor opened as one.
  const sky = useModuleOn('sky')
  const { path } = entry
  const source = isSkySource(path)
  if (entry.kind !== 'file' || isInTrash(path) || !(source || isSkyDocument(path))) return null

  // Details › Backdrop › Sky's own write: one undo step, behind the clouds and the fog under a
  // physical sky (`withSkyParts`). The file is said first: no scene makes a model hang.
  const backdrop = row(
    'putBehindScene',
    KIND_ICON.level,
    words(t, 'intents.backdrop'),
    () => act('level.updateSettings', { skybox: path }, 'menu'),
    {
      refused: canHang(path)
        ? refusalInWords(noLevel())
        : t('intents.backdropModel', { folder: roleFolderOf('skyboxes') }),
      ink: KIND_INK.level,
    },
  )
  // A sky document hangs whole: no sky takes it as its picture, and a double-click opens it.
  const rows = [...(sky ? [backdrop] : []), ...(source ? sourceRows(entry, faces, t, sky) : [])]
  if (rows.length === 0) return null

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
  // One for the whole menu: a submenu takes the place of the one open, wherever its rows are drawn.
  const submenus = useSubmenus()
  const levelOpen = useLevelStore(state => state.level !== null)
  const [only] = target.entries.length === 1 ? target.entries : []
  const game = useOpenGameMode()
  const usedInLevel = useLevelStore(state => {
    const level = state.level
    // A Player Start uses the avatar the scene spawns there, as level.selectUsing reads it.
    const avatar = level ? startAvatarOf(game, level.settings) : undefined
    return Boolean(only && level?.actors.some(actor => actorCites(actor, only, avatar)))
  })

  return (
    <>
      {groupsFor(target, t, levelOpen, usedInLevel).map((group, at) => (
        <Fragment key={group[0]?.key ?? at}>
          {at > 0 && <Separator orientation="horizontal" className="self-center" />}
          {/* Any other row the pointer comes onto closes the submenu open, as in a native menu. */}
          <div className="flex flex-col" onPointerEnter={() => submenus.hover(null, null)}>
            {renderMenuRows(group, onClose)}
          </div>
        </Fragment>
      ))}
      {only && (
        <SendToRows
          entry={only}
          faces={target.faces ?? NO_FACES}
          onClose={onClose}
          submenus={submenus}
        />
      )}
      <CollectionMenuRows target={target} onClose={onClose} submenus={submenus} />
    </>
  )
}
