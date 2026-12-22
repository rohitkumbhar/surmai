import { Button, List, Modal, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { FormActions } from '@src/components/util/FormActions.tsx';

import type { TravellerShares } from '@src/types/trips.ts';

/** Says why a traveler was not deleted, and which expenses have to be split differently first. */
export const ProfileInUseModal = ({
  name,
  shares,
  onClose,
}: {
  name: string;
  shares: TravellerShares;
  onClose: () => void;
}) => {
  const { t } = useTranslation();
  return (
    <Modal opened onClose={onClose} title={t('profile_not_deleted', '{{name}} was not deleted', { name })}>
      <Text size="sm">
        {t(
          'profile_has_shares',
          'They have a share in an expense, and without the profile nobody could tell who owes what. Change how these are split first:'
        )}
      </Text>
      <List size="sm" my="xs">
        {shares.expenses.map((expense) => (
          <List.Item key={expense.id}>
            {expense.name} ({expense.trip})
          </List.Item>
        ))}
        {shares.hidden > 0 && (
          <List.Item>
            {t('profile_hidden_shares', '{{count}} expenses on trips you cannot see. Ask an administrator for help.', {
              count: shares.hidden,
            })}
          </List.Item>
        )}
      </List>
      <FormActions>
        <Button onClick={onClose}>{t('close', 'Close')}</Button>
      </FormActions>
    </Modal>
  );
};
