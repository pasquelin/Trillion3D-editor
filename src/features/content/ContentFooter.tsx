import { mdiTrashCanOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { FolderCrumbs } from '@/components/FolderCrumbs'
import { HINT_TOP } from '@/helpers/tooltip'
import { useCloud } from '@/features/cloud/cloudStore'
import { TRASH } from '@/model/project'
import { viewContent } from './contentCommands'
import { browsedFolder, useContentStore } from './contentStore'
import { useProjectFolderName } from './useProjectFolderName'

/**
 * The browser's foot: where it stands, and how much it shows — a count footer
 * (« 12 éléments (1 sélectionné) »), on ADS's: the crumbs sit at the foot of its explorer, and its
 * status line is `text-muted text-tiny`, one line, the gutter around it.
 */
export function ContentFooter({ count }: { count: number }) {
  const { t } = useTranslation()
  const folder = useContentStore(browsedFolder)
  const picked = useContentStore(state => state.selection.length)
  const shelf = useContentStore(state => state.browsedCollection)
  // The library counts its own tiles and picks: none of them is a file of the project yet.
  const remote = useContentStore(state => state.browsedSource !== null)
  const shownAssets = useCloud(state => state.shown)
  // The root under the project's name, as the folder list names it.
  const project = useProjectFolderName()
  const pickedAssets = useCloud(state => state.picked.length)
  const place = remote
    ? t('assets.sourceName.mine')
    : shelf !== null
      ? t('content.collections.footer', { name: shelf })
      : null
  const chosen = remote ? pickedAssets : picked

  return (
    <footer className="border-border text-muted text-tiny flex shrink-0 items-center gap-3 border-t pe-2">
      {/* A collection or a library is no place on disk: it is named where the path would be. The
          path gives way from its start: the folder one stands in is the end of it. */}
      {place !== null ? (
        <span className="min-w-0 truncate px-2 py-1.5">{place}</span>
      ) : (
        <div className="flex min-w-0 justify-end overflow-hidden">
          <FolderCrumbs
            folder={folder}
            onPick={crumb => viewContent({ folder: crumb })}
            labels={{
              nav: t('explorer.crumbs'),
              projectFolder: project,
              hint: t('explorer.crumbHint'),
              here: t('explorer.crumbHereHint'),
            }}
            tip={HINT_TOP}
            className="shrink-0"
            crumb={at =>
              at === TRASH ? { name: t('content.trash'), icon: mdiTrashCanOutline } : undefined
            }
          />
        </div>
      )}
      <span className="ms-auto shrink-0 whitespace-nowrap">
        {remote ? t('assets.count', { count: shownAssets }) : t('content.items', { count })}
        {chosen > 0 && ` ${t('content.selected', { count: chosen })}`}
      </span>
    </footer>
  )
}
