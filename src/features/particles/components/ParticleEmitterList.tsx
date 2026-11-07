import { mdiContentDuplicate, mdiPlus, mdiTrashCanOutline } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { QuietNote } from '@/components/QuietNote'
import { rowSkin } from '@/components/styles'
import { ToolButton } from '@/components/ToolButton'
import { VisibilityToggle } from '@/components/VisibilityToggle'
import { act } from '@/core/actions/registry'
import { cn } from '@/helpers/cn'
import { TIP_BOTTOM } from '@/helpers/tooltip'
import type { ParticleSystem } from '@/model/particleSystem'
import { selectEmitter } from '../particleEditor'

type ParticleEmitterListProps = {
  path: string
  system: ParticleSystem
  selected: string | null
}

/**
 * The system's emitters, as a list: each one picked to show its stack,
 * its eye turning it off, and the head's buttons adding a plain one, copying or removing the one
 * picked.
 */
export function ParticleEmitterList({ path, system, selected }: ParticleEmitterListProps) {
  const { t } = useTranslation()
  const run = (name: string, input: Record<string, unknown>) => act(name, { path, ...input }, 'ui')
  const tool = (icon: string, label: string, hint: string, onClick: () => void) => (
    <ToolButton
      icon={icon}
      label={t(label)}
      description={t(hint)}
      tooltip={TIP_BOTTOM}
      variant="header"
      onClick={onClick}
    />
  )
  return (
    <PropertySection
      title={t('particles.emitters.title')}
      description={t('particles.emitters.description')}
      scId="particles.emitters"
      actions={
        <>
          {tool(mdiPlus, 'particles.emitters.add', 'particles.emitters.addHint', () =>
            run('particleSystem.addEmitter', {}),
          )}
          {selected !== null && (
            <>
              {tool(
                mdiContentDuplicate,
                'particles.emitters.duplicate',
                'particles.emitters.duplicateHint',
                () => run('particleSystem.addEmitter', { copyOf: selected }),
              )}
              {tool(
                mdiTrashCanOutline,
                'particles.emitters.remove',
                'particles.emitters.removeHint',
                () => run('particleSystem.removeEmitter', { emitter: selected }),
              )}
            </>
          )}
        </>
      }
    >
      {system.emitters.length === 0 && <QuietNote>{t('particles.emitters.empty')}</QuietNote>}
      <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
        {system.emitters.map(emitter => (
          <li key={emitter.id} className="flex items-center gap-1">
            <button
              type="button"
              aria-pressed={emitter.id === selected}
              data-selected={emitter.id === selected || undefined}
              className={cn(
                rowSkin(emitter.id === selected),
                'text-text min-w-0 flex-1 truncate px-2 py-1 text-left text-xs',
                !emitter.enabled && 'text-muted line-through',
              )}
              onClick={() => selectEmitter(path, emitter.id)}
            >
              {emitter.name}
            </button>
            <VisibilityToggle
              visible={emitter.enabled}
              label={t('particles.emitters.toggle', { name: emitter.name })}
              description={t('particles.emitters.toggleHint')}
              onToggle={() =>
                run('particleSystem.setEmitter', {
                  emitter: emitter.id,
                  patch: { enabled: !emitter.enabled },
                })
              }
            />
          </li>
        ))}
      </ul>
    </PropertySection>
  )
}
