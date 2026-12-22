import { Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/settings/TravellerAdmin.module.css';
import { useNames } from '@src/components/settings/travellerFacts.ts';

import type { AccessChange } from '@src/types/travellerAdmin.ts';

/**
 * Who can see more, or less, afterwards. Passports and trips are private to a
 * few people each, so an administrator confirms this by name.
 */
export const AccessChanges = ({ changes }: { changes: AccessChange[] }) => {
  const { t } = useTranslation();
  const list = useNames();

  return (
    <section className={classes.part}>
      <h3 className={classes.partTitle}>{t('traveller_access_title', 'Who can see what changes')}</h3>
      {changes.length === 0 && (
        <Text size="sm" c="dimmed">
          {t('traveller_access_none', 'Nobody gains or loses access to a profile or a trip.')}
        </Text>
      )}
      {changes.map(({ user, ...change }) => (
        <div key={user.id} className={classes.person}>
          <b>{user.name || user.email}</b>{' '}
          {user.name && user.name !== user.email && (
            <Text span size="xs" c="dimmed">
              {user.email}
            </Text>
          )}
          <ul className={classes.points}>
            {change.seesProfiles.length > 0 && (
              <li>
                {t('traveller_access_sees', 'Will see the passports, IDs and documents from {{names}}', {
                  names: list(change.seesProfiles),
                })}
              </li>
            )}
            {change.becomesOwner && <li>{t('traveller_access_owner', 'Becomes the owner of the profile')}</li>}
            {change.becomesManager && (
              <li>{t('traveller_access_manager', 'Becomes a manager, who can edit the profile')}</li>
            )}
            {change.gainsTrips.length > 0 && (
              <li>
                {t('traveller_access_gains_trips', 'Will be able to view {{trips}}', {
                  trips: list(change.gainsTrips),
                })}
              </li>
            )}
            {change.losesProfile && <li>{t('traveller_access_loses_profile', 'Will no longer see this traveler')}</li>}
            {change.losesTrips.length > 0 && (
              <li>
                {t('traveller_access_loses_trips', 'Will no longer be able to view {{trips}}', {
                  trips: list(change.losesTrips),
                })}
              </li>
            )}
          </ul>
        </div>
      ))}
    </section>
  );
};
