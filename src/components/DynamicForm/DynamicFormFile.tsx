import { useContext } from 'react'
import { useTranslation } from 'react-i18next'
import { withItemAt } from '@shared/collections'
import { PICTURES, type AssetType } from '@shared/domain/asset'
import { useProjectPictures } from '@/hooks/useProjectPictures'
import { projectFileValue, projectPathOfValue } from '@/services/provider/assetInputs'
import { DropAimContext } from '../AssetDropTarget'
import { fileSlot, PICTURE_WORDS, type FileSlotWords } from '../LinkField/fileSlot'
import { LinkField, type LinkFieldProps } from '../LinkField/LinkField'
import { fieldHandle } from '../scHandle'
import type { FieldRow } from './DynamicFormControl'

/** What a mesh field takes from the project: its 3D models. */
const MODELS: readonly AssetType[] = ['model']

/**
 * A picture says what the Details panel's picture slot says, a 3D model is shown where it lies;
 * emptied, either says what the generation then goes without.
 */
const WORDS: Record<'picture' | 'model', FileSlotWords> = {
  // No blank picture made here: what a generation reads is a reference, never a page to paint.
  picture: { ...PICTURE_WORDS, clearHint: 'generation.clearFileHint', create: undefined },
  model: {
    none: 'generation.noModelFile',
    missing: 'generation.missingModelFile',
    clear: 'generation.clearModelFile',
    clearHint: 'generation.clearFileHint',
    browse: 'generation.browseModelFiles',
    browseHint: 'generation.browseModelFilesHint',
    open: 'fileInfo.reveal',
    openHint: 'fileInfo.revealHint',
    action: 'files.reveal',
  },
}

type DynamicFormFileProps = Pick<
  FieldRow,
  'field' | 'name' | 'label' | 'hint' | 'scId' | 'value' | 'set'
>

/** The project path a held value names, or the value itself — an id the cloud already holds. */
const pathOf = (value: string): string => projectPathOfValue(value) ?? value

/** Whatever a preset left in a list field, kept only where it is a list of values. */
const listed = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter(one => typeof one === 'string') : []

/**
 * A file of the project, as the Details panel's slots pick one: the project's pictures — or its
 * 3D models for a mesh — in the list, the picker window, a drop from the Content Browser.
 *
 * 🛑 The value held is `project:<path>`, never the bare path: the generation service sends the
 * file up when the request leaves, and a path the API never heard of would be paid for and
 * answered as though no reference had been given.
 *
 * A field that takes several is a slot per file and one empty slot to add the next.
 */
export function DynamicFormFile({
  field,
  name,
  label,
  hint,
  scId,
  value,
  set,
}: DynamicFormFileProps) {
  const { t } = useTranslation()
  const mesh = field.kind === 'mesh'
  const accepts = mesh ? MODELS : PICTURES
  const words = WORDS[mesh ? 'model' : 'picture']
  // A compiled model shows its render, a 3D file no page reads its glyph (`useThumbnail`).
  const options = useProjectPictures(accepts)
  const aimAt = useContext(DropAimContext)

  const slot = (
    held: string | null,
    pick: (path: string | null) => void,
    named: { label: string; scId: string },
  ): LinkFieldProps => ({
    ...fileSlot(t, words, { label: named.label, value: held, accepts, onChange: pick, aimAt }),
    ...named,
    hint,
    value: held,
    options,
    onChange: pick,
  })

  if (!field.repeated) {
    const held = typeof value === 'string' && value !== '' ? pathOf(value) : null
    return (
      <LinkField
        {...slot(held, path => set(path === null ? '' : projectFileValue(path)), { label, scId })}
      />
    )
  }

  const views = listed(value)
  const put = (index: number, path: string | null): void => {
    const next = path === null ? null : projectFileValue(path)
    // Two of the same view is not what the endpoint wants.
    if (next !== null && views.includes(next)) return
    set(next !== null && index === views.length ? [...views, next] : withItemAt(views, index, next))
  }
  return (
    // `contents`: spaced by the section's body, as every other line of the form is.
    <div data-sc={fieldHandle(scId)} className="contents">
      {[...views, null].map((view, index) => (
        <LinkField
          // By place, not by file: picking into the empty slot must not remount it.
          key={index}
          {...slot(
            view === null ? null : pathOf(view),
            path => put(index, path),
            // The field's name on its first slot; the next ones count on from it.
            {
              label: index === 0 ? label : t('generation.fileSlot', { name, index: index + 1 }),
              scId: `${scId}.${index}`,
            },
          )}
          // Emptied, a view leaves the list.
          clearLabel={t('generation.removeView')}
          clearHint={t('generation.removeViewHint')}
        />
      ))}
    </div>
  )
}
