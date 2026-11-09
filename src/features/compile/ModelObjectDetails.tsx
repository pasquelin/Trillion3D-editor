import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { WindowNote } from '@/components/WindowNote'
import { act } from '@/core/actions/registry'
import { hlodRefusedWords } from './HlodLayers'
import {
  assignOf,
  layersOf,
  objectRulesOf,
  objectSettingsOf,
  type ObjectPatch,
  type Options,
} from './hlodModel'
import { streamingWaits } from './loadingDistances'
import { ModelLayerField, ObjectPartitionFields } from './ObjectPartitionFields'
import { objectKeyOf, type ModelObject } from './sourceObjects'

type ModelObjectDetailsProps = {
  model: string
  node: ModelObject
  effective: Options
}

/**
 * One object of a model: its fields, each change `compile.setObjectSettings`, or a word when it is
 * a group, which holds no mesh of its own.
 */
export function ModelObjectDetails({ model, node, effective }: ModelObjectDetailsProps) {
  const { t } = useTranslation()
  const { objectSettings, hlod } = effective
  const key = useMemo(() => objectKeyOf(node), [node])
  // Each rule's pattern compiled once per change of the rules, not at each step of a drag.
  const inherited = useMemo(
    () => objectRulesOf(objectSettings).inherited(node, key),
    [objectSettings, node, key],
  )
  const assigned = useMemo(() => assignOf({ hlod }, node, key), [hlod, node, key])
  if (!node.mesh) return <WindowNote>{t('compile.inspector.group')}</WindowNote>
  const own = objectSettingsOf(effective, key)
  // A form the compiler refuses builds no HLOD, nor does a model with no cell or no layer.
  const hlodWaits =
    hlodRefusedWords(t, hlod) ??
    streamingWaits(t, effective) ??
    (layersOf(effective).length ? null : t('compile.inspector.noHlodForObject'))
  const set = (patch: ObjectPatch) => act('compile.setObjectSettings', { model, ...key, ...patch })
  return (
    <>
      {'index' in key && (
        <WindowNote>{t('compile.inspector.byIndex', { index: key.index })}</WindowNote>
      )}
      {(inherited.unsure || assigned.unsure) && (
        <WindowNote>{t('compile.inspector.ruleUnsure')}</WindowNote>
      )}
      <ObjectPartitionFields
        effective={effective}
        own={own}
        besides={inherited}
        id="compile.object"
        layer={
          <ModelLayerField
            effective={effective}
            own={own}
            shown={assigned.shown}
            besides={assigned.besides}
            waits={hlodWaits}
            id="compile.object"
            set={set}
          />
        }
        hlodWaits={hlodWaits}
        set={set}
      />
    </>
  )
}
