import { LoadableImage } from '@/components/LoadableImage'
import { UiIcon } from '@/components/UiIcon'
import { cn } from '@/helpers/cn'
import { KIND_ICON, KIND_INK } from '@/features/content/kindStyle'
import { useThumbnail } from '@/features/content/useThumbnail'

/** A palette row's picture of its model, the Content Browser's own; the mode's glyph meanwhile. */
export function FoliageThumbnail({ mesh }: { mesh: string }) {
  const url = useThumbnail(mesh)
  return (
    <LoadableImage
      url={url}
      draggable={false}
      className="size-full rounded-(--radius-sc-sm) object-cover"
      fallback={
        <UiIcon
          path={KIND_ICON.foliageType}
          size={14}
          className={cn(KIND_INK.foliageType, 'shrink-0')}
        />
      }
    />
  )
}
