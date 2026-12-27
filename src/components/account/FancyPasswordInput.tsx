import { PasswordInput, Popover, Progress } from '@mantine/core';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { PasswordRequirement } from '@src/components/account/PasswordRequirement.tsx';
import { getStrength, passwordRequirements } from '@src/components/account/passwordRequirements.ts';

import type { UseFormReturnType } from '@mantine/form';

export const FancyPasswordInput = ({
  fieldName,
  form,
  label,
  description,
}: {
  fieldName: string;
  form: UseFormReturnType<unknown>;
  label?: string;
  description?: string;
}) => {
  const { t } = useTranslation();
  const [popoverOpened, setPopoverOpened] = useState(false);
  const [currentPasswordValue, setCurrentPasswordValue] = useState('');

  const strength = getStrength(currentPasswordValue);
  const color = strength === 100 ? 'teal' : strength > 50 ? 'yellow' : 'red';

  const checks = passwordRequirements.map((requirement, index) => (
    <PasswordRequirement key={index} label={requirement.label(t)} meets={requirement.re.test(currentPasswordValue)} />
  ));

  form.watch(fieldName, ({ value }) => {
    setCurrentPasswordValue(value as string);
  });

  return (
    <Popover opened={popoverOpened} position="top-end" width="auto" transitionProps={{ transition: 'pop' }}>
      <Popover.Target>
        <div onFocusCapture={() => setPopoverOpened(true)} onBlurCapture={() => setPopoverOpened(false)}>
          <PasswordInput
            mt="md"
            label={label || t('password', 'Password')}
            description={description}
            withAsterisk
            key={form.key(fieldName)}
            {...form.getInputProps(fieldName)}
          />
        </div>
      </Popover.Target>
      <Popover.Dropdown>
        <Progress color={color} value={strength} size={5} mb="xs" />
        <PasswordRequirement
          label={t('password_includes_8_chars', 'Includes at least 8 characters')}
          meets={currentPasswordValue.length > 7}
        />
        {checks}
      </Popover.Dropdown>
    </Popover>
  );
};
