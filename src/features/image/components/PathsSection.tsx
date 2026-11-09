import {
  mdiBrush,
  mdiFormatColorFill,
  mdiSelectionDrag,
  mdiShapeOutline,
  mdiTrashCanOutline,
  mdiVectorPolylinePlus,
} from '@mdi/js'
import { useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { FIELD_CONTROLS } from '@/components/fieldDisabled'
import { PropertyRow } from '@/components/PropertyRow'
import { PropertySection } from '@/components/PropertySection'
import { fieldHandle } from '@/components/scHandle'
import { SelectField } from '@/components/SelectField'
import { ToolButton } from '@/components/ToolButton'
import { act } from '@/core/actions/registry'
import { TextRow } from '@/features/details/fields'
import { HINT_LEFT, TIP_LEFT } from '@/helpers/tooltip'
import { activePathOf, toolOf, useCanvasViews } from '@/stores/canvasViews'
import { onPictureChange, refusalAt } from '../imageMenus'
import { pictureOperation, type PictureOperationId } from '../layerRules'
import { usePictureVectors, type PictureVectors } from './frontPicture'
import { PATH_WORDS, type PathWord } from './layerWords'

type PathOperation = Extract<
  PictureOperationId,
  'addPath' | 'pathToSelection' | 'fillPath' | 'strokePath' | 'pathToShape' | 'removePath'
>

/** The section's buttons: its words, its glyph, and the operation of the picture it runs. */
const OPERATIONS: readonly { key: PathWord; icon: string; operation: PathOperation }[] = [
  { key: 'add', icon: mdiVectorPolylinePlus, operation: 'addPath' },
  { key: 'selection', icon: mdiSelectionDrag, operation: 'pathToSelection' },
  { key: 'fill', icon: mdiFormatColorFill, operation: 'fillPath' },
  { key: 'stroke', icon: mdiBrush, operation: 'strokePath' },
  { key: 'shape', icon: mdiShapeOutline, operation: 'pathToShape' },
  { key: 'delete', icon: mdiTrashCanOutline, operation: 'removePath' },
]

/** A picture not read yet holds none: the section waits as Details does. */
const NOTHING: PictureVectors = { paths: [], slices: [] }

/** The list's entry for no active path: the pen's next press starts one. */
const NO_PATH = '-'

/** Why `operation` waits on the picture at `path`, followed as the picture changes. */
const useRefusal = (path: string, operation: PathOperation): string | null =>
  useSyncExternalStore(onPictureChange, () => refusalAt(path, operation))

/**
 * The picture's vector paths — Photoshop's Paths panel, as a section of Details while the pen or
 * the text on path tool is armed, or a path exists: which one is active (what the pen draws on
 * and the buttons act on), its name, and what a path is for — a new one, a selection of its
 * inside, a fill, a stroke of the brush (the options bar sets it), a shape layer, its deletion.
 * Each the `image.*` action an agent calls.
 */
export function PathsSection({ path }: { path: string }) {
  const { t } = useTranslation()
  const state = usePictureVectors(path) ?? NOTHING
  const armed = useCanvasViews(views => toolOf(views, path).armed)
  const active = useCanvasViews(views => activePathOf(views, path, state))
  const refusals: Record<PathOperation, string | null> = {
    addPath: useRefusal(path, 'addPath'),
    pathToSelection: useRefusal(path, 'pathToSelection'),
    fillPath: useRefusal(path, 'fillPath'),
    strokePath: useRefusal(path, 'strokePath'),
    pathToShape: useRefusal(path, 'pathToShape'),
    removePath: useRefusal(path, 'removePath'),
  }
  if (state.paths.length === 0 && armed !== 'pen' && armed !== 'textPath') return null
  const chosen = state.paths.find(one => one.id === active)

  return (
    <PropertySection title={t('imageDetails.paths')} scId="image.paths">
      <SelectField<string>
        label={t('imageDetails.activePath')}
        hint={HINT_LEFT(t('imageDetails.activePathHint'))}
        value={active ?? NO_PATH}
        options={[
          { value: NO_PATH, label: t('imageDetails.noPath') },
          ...state.paths.map(one => ({ value: one.id, label: one.name })),
        ]}
        scId="image.activePath"
        onChange={id => act('image.selectPath', { path, pathId: id === NO_PATH ? null : id }, 'ui')}
      />
      {chosen && (
        <TextRow
          label={t('imageDetails.pathName')}
          hint={t('imageDetails.pathNameHint')}
          value={chosen.name}
          scId="image.pathName"
          onChange={name => {
            if (name.trim()) act('image.setPath', { path, pathId: chosen.id, name }, 'ui')
          }}
        />
      )}
      <PropertyRow label={t('imageDetails.pathOperations')}>
        <div className={FIELD_CONTROLS}>
          {OPERATIONS.map(({ key, icon, operation }) => {
            const refusal = refusals[operation]
            const { action } = pictureOperation(operation)
            return (
              <ToolButton
                key={key}
                icon={icon}
                label={t(PATH_WORDS[key].label)}
                description={refusal ?? t(PATH_WORDS[key].hint)}
                tooltip={TIP_LEFT}
                acts
                disabled={refusal !== null}
                data-sc={fieldHandle(`image.path.${key}`)}
                onClick={() => act(action, { path }, 'ui')}
              />
            )
          })}
        </div>
      </PropertyRow>
    </PropertySection>
  )
}
