import { useTranslation } from 'react-i18next'
import { withItemAt } from '@shared/collections'
import { PICTURES, type AssetType } from '@shared/domain/asset'
import { projectFileValue, projectPathOfValue } from '@/services/provider/assetInputs'
import { AssetField } from '../AssetField/AssetField'
import { fieldHandle } from '../scHandle'
import type { FieldRow } from './DynamicFormControl'

/** What a mesh field takes from the project: its 3D models. */
const MODELS: readonly AssetType[] = ['model']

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
 * A file of the project, on the editor's one asset field: the project's pictures — or its 3D
 * models for a mesh — in the list, the picker window, a drop from the Content Browser.
 *
 * 🛑 The value held is `project:<path>`, never the bare path: the generation service sends the
 * file up when the request leaves, and a path the API never heard of would be paid for and
 * answered as though no reference had been given.
 *
 * A field that takes several is a field per file and one empty field to add the next; emptied, a
 * view leaves the list.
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
  const accepts = field.kind === 'mesh' ? MODELS : PICTURES

  if (!field.repeated) {
    const held = typeof value === 'string' && value !== '' ? pathOf(value) : null
    return (
      <AssetField
        label={label}
        hint={hint}
        scId={scId}
        accepts={accepts}
        value={held}
        onChange={path => set(path === null ? '' : projectFileValue(path))}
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
        <AssetField
          // By place, not by file: picking into the empty field must not remount it.
          key={index}
          // The field's name on its first one; the next ones count on from it.
          label={index === 0 ? label : t('generation.fileSlot', { name, index: index + 1 })}
          hint={hint}
          scId={`${scId}.${index}`}
          accepts={accepts}
          value={view === null ? null : pathOf(view)}
          onChange={path => put(index, path)}
        />
      ))}
    </div>
  )
}
