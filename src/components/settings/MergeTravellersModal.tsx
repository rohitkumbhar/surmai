import { Alert, Button, Loader, Modal, Radio, Stack, Text } from '@mantine/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { AccessChanges } from '@src/components/settings/AccessChanges.tsx';
import classes from '@src/components/settings/TravellerAdmin.module.css';
import { shortPassport, travellerMeta, useNames } from '@src/components/settings/travellerFacts.ts';
import { FormActions } from '@src/components/util/FormActions.tsx';
import { mergeTravellers, previewTravellerMerge } from '@src/lib/api';
import { profileToKeep } from '@src/lib/duplicateTravellers.ts';
import { showSaveSuccessNotification } from '@src/lib/notifications.tsx';

import type { AdminTraveller, TravellerMergePlan } from '@src/types/travellerAdmin.ts';

const MergePreview = ({ plan }: { plan: TravellerMergePlan }) => {
  const { t, i18n } = useTranslation();
  const names = useNames();
  const { keep, remove, result } = plan;
  const person = (user: { name: string; email: string }) => user.name || user.email;

  const dropped = remove.flatMap((profile) =>
    [profile.legalName !== keep.legalName && profile.legalName, profile.email].filter(Boolean)
  );

  const moved = [
    plan.bookings > 0 && t('traveller_bookings_count', '{{count}} bookings', { count: plan.bookings }),
    plan.expenses > 0 && t('traveller_expenses_count', '{{count}} expenses', { count: plan.expenses }),
  ].filter(Boolean);

  return (
    <>
      <section className={classes.part} aria-label={t('merge_result', 'The merged profile')}>
        <h3 className={classes.partTitle}>{t('merge_result', 'The merged profile')}</h3>
        <ul className={classes.points}>
          <li>
            {result.legalName} · {result.email}
          </li>
          <li>
            {result.owner
              ? t('traveller_owner', 'Owner: {{name}}', { name: person(result.owner) })
              : t('traveller_no_owner', 'No owner')}
            {result.managers.length > 0 &&
              ` · ${t('traveller_managers', 'Managers: {{names}}', { names: names(result.managers.map((user) => ({ id: user.id, name: person(user) }))) })}`}
          </li>
          <li>
            {result.passports.length > 0
              ? `${t('passports', 'Passports')}: ${result.passports.map((passport) => shortPassport(t, passport, i18n.language)).join(', ')}`
              : t('no_passport', 'No passport')}
          </li>
          {result.additionalFields.length > 0 && (
            <li>
              {t('other_ids', 'Other IDs')}:{' '}
              {result.additionalFields.map((field) => `${field.label || field.key} ${field.value}`).join(', ')}
            </li>
          )}
          {result.documents > 0 && <li>{t('documents_count', '{{count}} documents', { count: result.documents })}</li>}
        </ul>
      </section>

      <section className={classes.part}>
        <h3 className={classes.partTitle}>{t('merge_effects', 'What changes')}</h3>
        <ul className={classes.points}>
          {plan.trips.length > 0 ? (
            <li>
              {t('merge_moves', 'Trips, bookings and expenses move to the merged profile')}: {names(plan.trips)}
              {moved.length > 0 && ` (${moved.join(', ')})`}
            </li>
          ) : (
            <li>{t('merge_moves_nothing', 'The merged profiles are not on any trip')}</li>
          )}
          {plan.combinedShares > 0 && (
            <li>
              {t(
                'merge_combined_shares',
                'Expenses split between these profiles: {{count}}. Their shares are added together, so the totals stay the same.',
                { count: plan.combinedShares }
              )}
            </li>
          )}
          <li>
            {t(
              'merge_dropped',
              'Not kept: {{values}}. Choose the other profile above to keep its name and email instead.',
              {
                values: dropped.join(', '),
              }
            )}
          </li>
          {plan.missingDocuments.length > 0 && (
            <li>
              {t('merge_missing_documents', 'Documents already missing from the server: {{files}}', {
                files: plan.missingDocuments.join(', '),
              })}
            </li>
          )}
        </ul>
      </section>

      <AccessChanges changes={plan.access} />
    </>
  );
};

/** Asks which of the profiles to keep, shows what merging the others into it does, and merges them. */
export const MergeTravellersModal = ({
  profiles,
  onClose,
  onMerged,
}: {
  profiles: AdminTraveller[];
  onClose: () => void;
  onMerged: () => void;
}) => {
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();
  const [keep, setKeep] = useState(() => profileToKeep(profiles).id);
  const remove = profiles.filter((profile) => profile.id !== keep).map((profile) => profile.id);

  const {
    data: plan,
    error,
    isFetching,
    refetch,
  } = useQuery({
    queryKey: ['admin_travellers', 'merge', keep, ...remove],
    queryFn: () => previewTravellerMerge(keep, remove),
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const merge = useMutation({
    mutationFn: mergeTravellers,
    onSuccess: (done) => {
      showSaveSuccessNotification({
        title: t('travellers_merged', 'Travelers merged'),
        message: t('travellers_merged_detail', 'Everything is now under {{name}}', { name: done.result.legalName }),
      });
      onMerged();
    },
    // Such as when a trip changed meanwhile: show what merging does now
    onError: () => refetch(),
  });

  const problem = merge.error || error;

  return (
    <Modal
      opened
      onClose={onClose}
      title={t('merge_travellers_title', 'Merge {{count}} travelers into one', { count: profiles.length })}
      size="lg"
      fullScreen={isMobile}
    >
      <Radio.Group
        label={t('merge_keep', 'Which profile do you want to keep?')}
        description={t('merge_keep_desc', 'Its name and email stay. What it is missing is filled in from the others.')}
        value={keep}
        onChange={(value) => {
          merge.reset();
          setKeep(value);
        }}
        mb="xs"
      >
        <Stack gap={6} mt="xs">
          {profiles.map((profile) => (
            <div key={profile.id} className={classes.choice} data-checked={profile.id === keep || undefined}>
              <Radio
                value={profile.id}
                disabled={merge.isPending}
                label={profile.legalName}
                description={`${travellerMeta(t, profile)} · ${t('traveller_trips_count', '{{count}} trips', { count: profile.trips })}`}
              />
            </div>
          ))}
        </Stack>
      </Radio.Group>

      {problem && (
        <Alert color="red" mb="xs" role="alert">
          {problem.message}
        </Alert>
      )}
      {!plan && !error && <Loader size="sm" aria-label={t('loading', 'Loading')} />}
      {plan && (
        <>
          <MergePreview plan={plan} />
          <Text size="sm" fw={600}>
            {t('cannot_be_undone', 'This cannot be undone.')}
          </Text>
        </>
      )}

      <FormActions>
        <Button variant="outline" onClick={onClose}>
          {t('cancel', 'Cancel')}
        </Button>
        <Button
          color="red"
          disabled={!plan || isFetching}
          loading={merge.isPending}
          onClick={() => plan && merge.mutate(plan)}
        >
          {t('merge_travellers', 'Merge travelers')}
        </Button>
      </FormActions>
    </Modal>
  );
};
