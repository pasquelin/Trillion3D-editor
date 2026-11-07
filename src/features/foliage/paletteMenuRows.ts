import { mdiDeleteOutline, mdiSelectAll } from '@mdi/js'
import type { TFunction } from 'i18next'
import type { MenuRowSpec } from '@/components/menuRows'
import { act } from '@/core/actions/registry'
import { HINT_RIGHT } from '@/helpers/tooltip'
import type { FoliageType } from '@/model/foliage'
import { instanceCount } from '@/model/foliageInstances'

/**
 * What can be done to a palette type, as rows (Select Instances, Remove from Palette). Read by the
 * right-click menu and by the row's own button, as AI Desktop Studio's style rows are, so the
 * keyboard reaches the same rows.
 */
export function paletteMenuRows(t: TFunction, type: FoliageType): MenuRowSpec[] {
  const count = instanceCount(type.instances)
  return [
    {
      key: 'select',
      label: t('foliage.selectInstances'),
      icon: mdiSelectAll,
      disabled: count === 0,
      tip: HINT_RIGHT(
        t(count === 0 ? 'foliage.selectInstancesNone' : 'foliage.selectInstancesHint'),
      ),
      onSelect: close => {
        act('foliage.select', { mode: 'all', types: [type.id] })
        close()
      },
    },
    {
      key: 'remove',
      label: t('foliage.removeType'),
      icon: mdiDeleteOutline,
      tip: HINT_RIGHT(t('foliage.removeTypeHint')),
      onSelect: close => {
        act('foliage.removeType', { id: type.id })
        close()
      },
    },
  ]
}
