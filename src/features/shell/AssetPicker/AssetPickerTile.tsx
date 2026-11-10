import { mdiFileOutline } from '@mdi/js'
import { MediaTile } from '@/components/MediaTile'
import { EntryCard } from '@/features/content/EntryCard'
import { fileInk, KIND_ICON } from '@/features/content/kindStyle'
import { isClearThumbnail } from '@/features/content/thumbnails'
import { useThumbnail } from '@/features/content/useThumbnail'
import { useSeenParent } from '@/hooks/useSeenParent'
import { isCompiledManifest } from '@/model/compiledModel'
import { assetKindOf } from '@/model/project'

const NOTHING: readonly string[] = []
const ignore = (): void => {}

/**
 * One file of the picker, its picture ADS's `posterUrl`: the picture standing for the file
 * (`useThumbnail`), the Content Browser's own, drawn by the same renderers into the same cache. A
 * picture is ADS's tile; anything else is the browser's tile, its kind's inked shape until the
 * thumbnail comes and when it fails. A `.mtlx` handed to `<img>` as a picture showed « no image ».
 *
 * Asked for once the tile has been on screen, as `FilePicture` asks: the grid draws the tiles in
 * sight, and two hundred asked at once kept the renderers drawing long after the picker closed.
 */
export function AssetPickerTile({ path, name }: { path: string; name: string }) {
  const kind = assetKindOf(path)
  const [marker, seen] = useSeenParent()
  const picture = useThumbnail(seen ? path : '')
  // Inside the choice's own box, which is what is watched: the tile is all it holds.
  const watched = <span ref={marker} hidden />

  if (kind === 'texture')
    return (
      <>
        {watched}
        <MediaTile url={picture} caption={name} />
      </>
    )

  // A compiled model is one asset with the models' glyph, a file a sheet of its kind's ink: what
  // the browser's `useEntryPresentation` gives either.
  const model = isCompiledManifest(path)
  return (
    <>
      {watched}
      <EntryCard
        name={name}
        icon={model ? KIND_ICON.model : mdiFileOutline}
        ink={fileInk(kind)}
        preview={picture}
        clear={isClearThumbnail(path)}
        kind={model ? 'model' : 'file'}
        open={false}
        // A choice, not a file of the browser: nothing is picked up here, nothing dropped in.
        dragIds={NOTHING}
        pickable={false}
        accepts={false}
        onDropInto={ignore}
        onPickUp={ignore}
        onRelease={ignore}
      />
    </>
  )
}
