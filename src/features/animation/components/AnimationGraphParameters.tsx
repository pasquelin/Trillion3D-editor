// SPDX-License-Identifier: MIT
import { mdiCogOutline, mdiPencilOutline } from '@mdi/js'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { BUILT_IN_PARAMETERS, type AnimationParameter } from '@shared/domain/animationGraph'
import { PropertySection } from '@/components/PropertySection'
import { FIELD_HELP } from '@/components/styles'
import { Tag } from '@/components/Tag'
import { cn } from '@/helpers/cn'
import { roleInk } from '@/helpers/folderRoleStyle'

/**
 * The graph's Parameters section, read or edited: every name a condition may stand on, in one
 * run — what the game publishes on each step, then what this graph declares — and the sentence
 * that says which is which. The expert view adds its editing rows beneath (`children`).
 *
 * 🛑 The colour never says it alone — a cog for what the game holds, a pencil for what the author
 * wrote, and the sentence beside the list says the same in words. `rule-interface` refuses a
 * category told by colour only, and the ink is the SECTION's own (`roleInk`), not a colour picked
 * here: two greys in a row of nine tags is what made this list unreadable.
 */
export function AnimationGraphParameters({
  parameters,
  children,
}: {
  parameters: readonly AnimationParameter[]
  children?: ReactNode
}) {
  const { t } = useTranslation()

  return (
    <PropertySection
      title={t('game.animationGraph.parameters')}
      description={t('game.animationGraph.parametersDescription')}
      scId="animationGraph.parameters"
      plate
    >
      <div className="flex flex-wrap gap-1.5">
        {Object.keys(BUILT_IN_PARAMETERS).map(id => (
          <Tag key={id} icon={mdiCogOutline} ink={roleInk('animationGraph')}>
            {id}
          </Tag>
        ))}
        {parameters.map(parameter => (
          <Tag key={parameter.id} icon={mdiPencilOutline}>
            {parameter.id} · {t(`game.animationGraph.parameterKinds.${parameter.kind}`)}
          </Tag>
        ))}
      </div>
      <p className={cn(FIELD_HELP, 'm-0')}>{t('game.animationGraph.builtInDescription')}</p>
      {children}
    </PropertySection>
  )
}
