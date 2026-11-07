import { mdiTuneVariant } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/EmptyState'
import { PANEL_SCROLL } from '@/components/panelStyles'
import { cn } from '@/helpers/cn'
import { particleDocuments } from '../particleDocuments'
import { useSelectedEmitter } from '../particleEditor'
import { ParticleEmitterList } from './ParticleEmitterList'
import { ParticleEmitterStack } from './ParticleEmitterStack'
import { ParticleParameters } from './ParticleParameters'

/**
 * The Details panel on a particle system: its emitters, the picked one's stack right under the list
 * that picks it, then the user parameters of the whole system, every change an action an agent could
 * run as well.
 */
export function ParticleDetails({ path }: { path: string }) {
  const { t } = useTranslation()
  const system = particleDocuments.useEntries(state => state.entries[path]?.value)
  const emitter = useSelectedEmitter(path, system?.emitters ?? [])
  if (!system) return <EmptyState icon={mdiTuneVariant} message={t('particles.document.loading')} />
  return (
    <div className={cn(PANEL_SCROLL, 'overflow-x-hidden')}>
      <ParticleEmitterList path={path} system={system} selected={emitter?.id ?? null} />
      {emitter && <ParticleEmitterStack path={path} system={system} emitter={emitter} />}
      <ParticleParameters path={path} system={system} />
    </div>
  )
}
