import { Alert, Button, Loader, Modal, Text } from '@mantine/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { AccessChanges } from '@src/components/settings/AccessChanges.tsx';
import classes from '@src/components/settings/TravellerAdmin.module.css';
import { travellerMeta, useNames } from '@src/components/settings/travellerFacts.ts';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { deleteTravellerAdminAction, previewTravellerDeletion } from '@src/lib/api';
import { showDeleteNotification } from '@src/lib/notifications.tsx';

import type { AdminTraveller } from '@src/types/travellerAdmin.ts';

/** Says what deleting a traveler affects, and deletes it once that is confirmed. */
export const DeleteTravellerModal = ({
  profile,
  onClose,
  onDeleted,
}: {
  profile: AdminTraveller;
  onClose: () => void;
  onDeleted: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const names = useNames();

  const {
    data: plan,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['admin_travellers', 'deletion', profile.id],
    queryFn: () => previewTravellerDeletion(profile.id),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const deletion = useMutation({
    mutationFn: deleteTravellerAdminAction,
    onSuccess: () => {
      showDeleteNotification({
        title: t('traveller_deleted', 'Traveler deleted'),
        message: t('traveller_deleted_detail', '{{name}} has been deleted', { name: profile.legalName }),
      });
      onDeleted();
    },
    onError: () => refetch(),
  });

  const blocked = !!plan && plan.shares.length > 0;
  const problem = deletion.error || error;

  return (
    <Modal
      opened
      onClose={onClose}
      title={t('delete_traveller_title', 'Delete {{name}}?', { name: profile.legalName })}
      size="lg"
      fullScreen={isMobile}
    >
      <Text size="sm" c="dimmed" mb="xs">
        {travellerMeta(t, profile)}
      </Text>
      {problem && (
        <Alert color="red" mb="xs" role="alert">
          {problem.message}
        </Alert>
      )}
      {!plan && !error && <Loader size="sm" aria-label={t('loading', 'Loading')} />}

      {plan && blocked && (
        <Alert color="orange" title={t('delete_traveller_blocked', 'This traveler has a share in an expense')}>
          <Text size="sm">
            {t(
              'delete_traveller_blocked_detail',
              'Without the profile nobody could tell who owes what. If it is a duplicate, merge it into the other profile. Otherwise ask the trip’s owner to change how these are split:'
            )}
          </Text>
          <ul className={classes.points}>
            {plan.shares.map((expense) => (
              <li key={expense.id}>
                {expense.name} ({expense.trip})
              </li>
            ))}
          </ul>
        </Alert>
      )}

      {plan && !blocked && (
        <>
          <section className={classes.part}>
            <h3 className={classes.partTitle}>{t('delete_traveller_effects', 'What is deleted')}</h3>
            <ul className={classes.points}>
              <li>
                {t('delete_traveller_profile_effect', 'The profile, with its passports, other IDs and documents')} (
                {[
                  t('passport_count', '{{count}} passports', { count: plan.profile.passports.length }),
                  t('other_ids_count', '{{count}} other IDs', { count: plan.profile.additionalFields.length }),
                  t('documents_count', '{{count}} documents', { count: plan.profile.documents }),
                ].join(', ')}
                )
              </li>
              {plan.trips.length > 0 && (
                <li>
                  {t('delete_traveller_trips', 'They are taken off {{trips}}', { trips: names(plan.trips) })}
                  {plan.bookings > 0 &&
                    ` · ${t('traveller_bookings_count', '{{count}} bookings', { count: plan.bookings })}`}
                </li>
              )}
              {plan.trips.length === 0 && <li>{t('delete_traveller_no_trips', 'They are not on any trip')}</li>}
            </ul>
          </section>
          <AccessChanges changes={plan.access} />
          <Text size="sm" fw={600}>
            {t('cannot_be_undone', 'This cannot be undone.')}
          </Text>
        </>
      )}

      <FormActions>
        <Button variant="outline" onClick={onClose}>
          {t('cancel', 'Cancel')}
        </Button>
        {!blocked && (
          <Button
            color="red"
            disabled={!plan || isFetching}
            loading={deletion.isPending}
            onClick={() => plan && deletion.mutate(plan)}
          >
            {t('delete_traveller', 'Delete traveler')}
          </Button>
        )}
      </FormActions>
    </Modal>
  );
};
