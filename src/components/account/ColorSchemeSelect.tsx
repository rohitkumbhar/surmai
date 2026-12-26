import { Select } from '@mantine/core';
import { useTranslation } from 'react-i18next';

export function ColorSchemeSelect({ formKey, formProps }: { formKey: string; formProps: any }) {
  const { t } = useTranslation();
  const colors = [
    { value: 'blueGray', label: `🐋 ${t('color_whale', 'Whale')}` },
    { value: 'pnw', label: `🌲 ${t('color_pacific_northwest', 'Pacific Northwest')}` },
    { value: 'sahara', label: `☀️ ${t('color_sahara_desert', 'Sahara Desert')}` },
    { value: 'shrimp', label: `🦐 ${t('color_shrimp', 'Shrimp-ity Shrimp')}` },
    { value: 'caribbean', label: `🏝️ ${t('color_caribbean', 'Caribbean')}` },
    { value: 'potato', label: `🥔 ${t('color_potato', 'Potato')}` },
  ];

  return (
    <Select
      mt={'sm'}
      key={formKey}
      {...formProps}
      data={colors}
      label={t('select_primary_color', 'Select Primary Color')}
      description={t('color_scheme_description', 'Set the primary color based on your taste')}
      withCheckIcon={false}
    />
  );
}
