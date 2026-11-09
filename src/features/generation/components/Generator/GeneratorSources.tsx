import { mdiClose } from '@mdi/js'
import { useTranslation } from 'react-i18next'
import { PropertySection } from '@/components/PropertySection'
import { Row } from '@/components/Row'
import { ToolButton } from '@/components/ToolButton'
import { FilePicture } from '@/features/content/FilePicture'
import { useFrontPath } from '@/features/shell/documents'
import { TIP_LEFT } from '@/helpers/tooltip'
import {
  isWithdrawable,
  type GenerationInput,
  type WithdrawableInput,
} from '@/generation/generationInputs'
import { GeneratorPicture } from './GeneratorPicture'

/** Where each source was taken from, written out: a key built from the origin is one no search finds. */
const FROM: Record<GenerationInput['origin'], string> = {
  explorer: 'generation.sourceFrom_explorer',
  picture: 'generation.sourceFrom_picture',
  result: 'generation.sourceFrom_result',
}

export type GeneratorSourcesProps = {
  inputs: readonly GenerationInput[]
  /** Takes one input back off, where it was picked. */
  onWithdraw: (input: WithdrawableInput) => void
}

/**
 * What the context is about to hand the model, drawn — ported from AI Desktop Studio. The panel
 * takes it on its own, so what it took must be readable before the button is pressed: a source
 * nobody can see is a resource spent without being asked for. With a picture in front, the first
 * row chooses what of it is handed over.
 */
export function GeneratorSources({ inputs, onWithdraw }: GeneratorSourcesProps) {
  const { t } = useTranslation()
  const picture = useFrontPath('image')
  if (inputs.length === 0 && picture === null) return null

  return (
    <PropertySection title={t('generation.sources')} scId="generation.sources">
      {picture !== null && <GeneratorPicture path={picture} />}
      {inputs.map(input => (
        <Row
          key={`${input.path}:${input.origin}`}
          media={<FilePicture path={input.path} />}
          title={input.label}
          subtitle={input.role === 'mask' ? t('generation.sourceMask') : t(FROM[input.origin])}
          actions={
            !isWithdrawable(input) ? undefined : (
              <ToolButton
                icon={mdiClose}
                variant="row"
                acts
                label={t('generation.dropSource')}
                description={t(
                  input.origin === 'picture'
                    ? 'generation.dropPictureHint'
                    : 'generation.dropSourceHint',
                )}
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
