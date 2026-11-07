import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { Row } from '@/components/Row'
import { ToolButton } from '@/components/ToolButton'
import { FilePicture } from '@/features/content/FilePicture'
import { TIP_LEFT } from '@/helpers/tooltip'
import {
  isWithdrawable,
  type GenerationInput,
  type WithdrawableInput,
} from '@/generation/generationInputs'

export type GeneratorSourcesProps = {
  inputs: readonly GenerationInput[]
  /** Takes one input back off, where it was picked. */
  onWithdraw: (input: WithdrawableInput) => void
}

/**
 * What the context is about to hand the model, drawn — ported from AI Desktop Studio. The panel
 * takes it on its own, so what it took must be readable before the button is pressed: a source
 * nobody can see is a resource spent without being asked for.
 */
export function GeneratorSources({ inputs, onWithdraw }: GeneratorSourcesProps) {
  const { t } = useTranslation()
  if (inputs.length === 0) return null

  return (
    <PropertySection title={t('generation.sources')} scId="generation.sources">
      {inputs.map(input => (
        <Row
          key={`${input.path}:${input.origin}`}
          media={<FilePicture path={input.path} />}
          title={input.label}
          subtitle={t(`generation.sourceFrom_${input.origin}`)}
          actions={
            !isWithdrawable(input) ? undefined : (
              <ToolButton
                icon={mdiClose}
                variant="row"
                acts
                label={t('generation.dropSource')}
                description={t('generation.dropSourceHint')}
                tooltip={TIP_LEFT}
                onClick={() => onWithdraw(input)}
              />
            )
          }
        />
      ))}
    </PropertySection>
  )
}
