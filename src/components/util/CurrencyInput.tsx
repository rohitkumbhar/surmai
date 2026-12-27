import { NumberInput, rem, Select } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { currencyCodes } from '@src/components/util/currencyCodes.ts';

export const CurrencyInput = ({
  currencyCodeKey,
  costKey,
  costProps,
  currencyCodeProps,
  label,
  description,
}: {
  currencyCodeKey: string;
  costKey: string;
  costProps: any;
  currencyCodeProps: any;
  label: string;
  description: string;
  maxWidth?: number;
}) => {
  const { t } = useTranslation();
  const select = (
    <Select
      key={currencyCodeKey}
      aria-label={t('amount_currency', 'Currency')}
      {...currencyCodeProps}
      data={currencyCodes}
      searchable
      rightSectionWidth={28}
      withCheckIcon={false}
      styles={{
        input: {
          fontWeight: 500,
          // borderTop: 'none',
          // borderBottom: 'none',
          marginBottom: '5px',

          borderTopLeftRadius: 0,
          borderBottomLeftRadius: 0,
          width: rem(92),
          marginRight: rem(-2),
        },
      }}
    />
  );

  return (
    <NumberInput
      type="number"
      placeholder=""
      label={label}
      description={description}
      rightSection={select}
      rightSectionWidth={92}
      key={costKey}
      allowNegative={false}
      allowDecimal={true}
      allowLeadingZeros={false}
      decimalScale={2}
      // maw={rem(maxWidth)}
      {...costProps}
    />
  );
};
