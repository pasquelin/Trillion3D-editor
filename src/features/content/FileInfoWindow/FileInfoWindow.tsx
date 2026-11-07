import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/Button'
import { ModalWindow, type WindowSize } from '@/components/ModalWindow'
import { SectionFoldScope } from '@/components/SectionFoldScope'
import { WindowNote } from '@/components/WindowNote'
import { HINT_BOTTOM } from '@/helpers/tooltip'
import { basename } from '@/vfs/types'
import { FileInfoWindowBody } from './FileInfoWindowBody'
import { fileInfoSectionsOf } from './sections'
import { useFileInfo } from './useFileInfo'

/** ADS's `openFileInfoWindow`. */
const SIZE: WindowSize = { width: 460, height: 560, minWidth: 380, minHeight: 320 }

/**
 * Everything the editor knows about ONE file, in a window of its own — ADS's file information,
 * with its references both ways (what uses it, what it uses) and the Size Map's total. One block,
 * scrolled, its runs told apart by the rule `PropertySection` draws.
 *
 * Out of the panel-wide fold order: in ADS this is another page, and here its sections would tell
 * the Details' fold button there is something left to fold, then be folded by it.
 */
export function FileInfoWindow({ path, onClose }: { path: string; onClose: () => void }) {
  const { t } = useTranslation()
  // The files walked through from the one the window opened on, as the Reference Viewer's history.
  const [trail, setTrail] = useState<readonly string[]>([path])
  const shown = trail.at(-1) ?? path
  const before = trail.at(-2)
  const { info, reading } = useFileInfo(shown)

  return (
    <ModalWindow
      title={t('fileInfo.title', { name: info?.name ?? basename(shown) })}
      size={SIZE}
      onClose={onClose}
    >
      <SectionFoldScope.Provider value={null}>
        {before !== undefined && (
          <div className="flex p-2">
            <Button
              {...HINT_BOTTOM(t('fileInfo.backHint'))}
              onClick={() => setTrail(walked => walked.slice(0, -1))}
            >
              {t('fileInfo.back', { name: basename(before) })}
            </Button>
          </div>
        )}
        {info ? (
          fileInfoSectionsOf(info).map(id => (
            <FileInfoWindowBody
              key={id}
              id={id}
              info={info}
              onFollow={next => setTrail(walked => [...walked, next])}
            />
          ))
        ) : (
          <WindowNote>{reading ? t('fileInfo.reading') : t('fileInfo.missing')}</WindowNote>
        )}
      </SectionFoldScope.Provider>
    </ModalWindow>
  )
}
