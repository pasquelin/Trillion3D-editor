import { LoadableImage } from '@/components/LoadableImage'
import { MEDIA_FRAME } from '@/components/styles'
import { UiIcon } from '@/components/UiIcon'
import { cn } from '@/helpers/cn'
import { useSeenParent } from '@/hooks/useSeenParent'
import { assetKindOf } from '@/model/project'
import { basename } from '@/vfs/types'
import { fileInk, KIND_ICON } from './kindStyle'
import { isClearThumbnail } from './thumbnails'
import { useThumbnail } from './useThumbnail'

/**
 * The picture of a project file in a list, filling the box its row keeps for one: the Content
 * Browser's own (`useThumbnail`, the rule, the renderers and the cache `AssetPickerTile` reads),
 * an image the page decodes itself, and its kind's glyph while that comes, when it fails, or for a
 * kind that has none. A menu of two hundred files asks for the pictures of the rows that have
 * been on screen, not for all of them: the renderers draw two at a time, and a menu closed
 * after a second would have left the rest drawing for nothing.
 */
export function FilePicture({ path }: { path: string }) {
  const kind = assetKindOf(path)
  const [marker, seen] = useSeenParent()
  const url = useThumbnail(seen ? path : '')
  return (
    <>
      <span ref={marker} hidden />
      <LoadableImage
        url={url}
        draggable={false}
        // A clear picture is its subject alone, kept whole; the others fill the box.
        className={cn(
          MEDIA_FRAME,
          'size-full',
          isClearThumbnail(path) ? 'object-contain' : 'object-cover',
        )}
        fallback={<UiIcon path={KIND_ICON[kind]} size={14} className={fileInk(kind)} />}
      />
    </>
  )
}

/** A project file as a choice of a `SelectField`: its name, its picture, its whole path to read. */
export const fileChoice = (path: string, label = basename(path)) => ({
  value: path,
  label,
  picture: <FilePicture path={path} />,
  tip: path,
})
