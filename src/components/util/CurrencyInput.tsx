import { NumberInput, Select } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { currencyCodes } from '@src/components/util/currencyCodes.ts';
import classes from '@src/components/util/CurrencyInput.module.css';

import type { ReactNode } from 'react';

export const CurrencyInput = ({
  currencyCodeKey,
  costKey,
  costProps,
  currencyCodeProps,
  label,
  description,
  payer,
}: {
  currencyCodeKey: string;
  costKey: string;
  costProps: any;
  currencyCodeProps: any;
  label: string;
  description: string;
  maxWidth?: number;
  /** Who paid, asked for once there is an amount */
  payer?: ReactNode;
}) => {
  const { t } = useTranslation();
  const [typed, setTyped] = useState(costProps.defaultValue);
  const amount = 'value' in costProps ? costProps.value : typed;
  const select = (
    <Select
      key={currencyCodeKey}
      aria-label={t('amount_currency', 'Currency')}
      {...currencyCodeProps}
      data={currencyCodes}
      searchable
      rightSectionWidth={28}
      withCheckIcon={false}
      classNames={{ wrapper: classes.currencyWrapper, input: classes.currency }}
    />
  );

  return (
    <>
      <NumberInput
        type="number"
        placeholder=""
        label={label}
        description={description}
        rightSection={select}
        rightSectionWidth={92}
        classNames={{ wrapper: classes.field }}
        key={costKey}
        allowNegative={false}
        allowDecimal={true}
        allowLeadingZeros={false}
        decimalScale={2}
        {...costProps}
        onChange={(value) => {
          setTyped(value);
          costProps.onChange(value);
        }}
      />
      {Number(amount) > 0 && payer}
    </>
  );
};
