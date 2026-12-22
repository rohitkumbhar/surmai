import { Input, SegmentedControl } from '@mantine/core';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { savedTextSize, saveTextSize } from '@src/lib/textSize.ts';

import type { TextSize } from '@src/lib/textSize.ts';

/** Applied at once and kept on the device, so it stands apart from the form that is saved to the account. */
export const TextSizeSetting = () => {
  const { t } = useTranslation();
  const [size, setSize] = useState<TextSize>(savedTextSize);
  const id = useId();

  return (
    <Input.Wrapper
      mt="md"
      labelElement="div"
      label={t('text_size', 'Text size')}
      labelProps={{ id: `${id}-label` }}
      description={t('text_size_desc', 'Applies right away, on this device only')}
      descriptionProps={{ id: `${id}-description` }}
    >
      <SegmentedControl
        mt={6}
        display="flex"
        maw="25rem"
        styles={{ label: { paddingInline: 4 } }}
        aria-labelledby={`${id}-label`}
        aria-describedby={`${id}-description`}
        value={size}
        onChange={(value) => {
          setSize(value as TextSize);
          saveTextSize(value as TextSize);
        }}
        data={[
          { value: 'standard', label: t('text_size_standard', 'Standard') },
          { value: 'large', label: t('text_size_large', 'Large') },
          { value: 'larger', label: t('text_size_larger', 'Larger') },
        ]}
      />
    </Input.Wrapper>
  );
};
