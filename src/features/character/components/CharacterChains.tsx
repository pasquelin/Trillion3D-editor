import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { SelectField } from '@/components/SelectField'
import { act } from '@/core/actions/registry'
import { HINT_LEFT } from '@/helpers/tooltip'
import { CHAIN_NAMES, chainPath, chainsOf } from '@/runtime/animation/retargetChains'
import type { RetargetMappingSide } from '../retargetMappingSide'

/** What « none » is spelled as in a select, which holds strings: no chain can be named so. */
const NONE = '-'
/** The chain of the character's own name: the mapping says nothing of it. */
const SAME = ''

type Found = { name: string; start: string; end: string; count: number }

/** A side's chains whose bones are found, with how many bones each spans. */
function foundChains(side: RetargetMappingSide): Found[] {
  return Object.entries(chainsOf(side.bones, side.profile)).flatMap(([name, chain]) => {
    const path = chain && chainPath(side.bones, chain)
    return chain && path ? [{ name, start: chain.start, end: chain.end, count: path.length }] : []
  })
}

/**
 * The chain mapping, where AI Desktop Studio pairs bone to bone only: each chain
 * of the character — spine, neck, arms, legs, fingers, as its roles spell them — and the chain of
 * the motion it reads, at the same fraction of its length, so chains of other bone counts still
 * bend alike. « None » leaves a chain in its reference pose. Each choice is `character.mapChain`.
 */
export function CharacterChains({
  path,
  source,
  target,
}: {
  path: string
  source: RetargetMappingSide
  target: RetargetMappingSide
}) {
  const { t } = useTranslation()
  const theirs = foundChains(source)
  const ours = foundChains(target)
  if (ours.length === 0) return null
  const spelled = (chain: Found) =>
    t('character.retarget.chainBones', { start: chain.start, end: chain.end, count: chain.count })
  const name = (chain: string) =>
    CHAIN_NAMES.includes(chain) ? t(`character.retarget.chainNames.${chain}`) : chain
  return (
    <PropertySection
      title={t('character.retarget.chains')}
      description={t('character.retarget.chainsHint')}
      scId="retarget.chains"
      defaultOpen={false}
    >
      {ours.map(chain => {
        const mapped = target.profile.chainSources?.[chain.name]
        const same = theirs.find(one => one.name === chain.name)
        return (
          <SelectField<string>
            key={chain.name}
            label={name(chain.name)}
            hint={HINT_LEFT(t('character.retarget.chainSourceHint', { bones: spelled(chain) }))}
            scId={`retarget.chain.${chain.name}`}
            value={mapped === null ? NONE : (mapped ?? SAME)}
            options={[
              {
                value: SAME,
                label: same
                  ? t('character.retarget.chainSame', {
                      name: name(chain.name),
                      bones: spelled(same),
                    })
                  : t('character.retarget.chainMissing', { name: name(chain.name) }),
              },
              ...theirs
                .filter(one => one.name !== chain.name)
                .map(one => ({ value: one.name, label: `${name(one.name)} — ${spelled(one)}` })),
              { value: NONE, label: t('character.retarget.chainNone') },
            ]}
            onChange={next =>
              act(
                'character.mapChain',
                {
                  model: path,
                  chain: chain.name,
                  ...(next === SAME ? {} : { source: next === NONE ? null : next }),
                },
                'ui',
              )
            }
          />
        )
      })}
    </PropertySection>
  )
}
