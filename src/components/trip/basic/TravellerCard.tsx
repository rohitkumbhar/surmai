import { Avatar, Modal, Text, Tooltip, UnstyledButton, VisuallyHidden } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { t } from 'i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { TravellerProfileForm } from '@src/components/traveller/TravellerProfileForm.tsx';
import { TravellerProfileModal } from '@src/components/traveller/TravellerProfileModal.tsx';
import classes from '@src/components/trip/basic/Chip.module.css';
import { updateTravellerProfile, uploadTravellerAttachments } from '@src/lib/api/index.ts';
import { passportStatus, travelPassport } from '@src/lib/passports.ts';

import type { NewTravellerProfile, TravellerProfile } from '@src/types/trips.ts';

const getInitials = (name: string) => {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
};

export const TravellerCard = ({ profile, tripEnd }: { profile: TravellerProfile; tripEnd?: string }) => {
  const { isMobile } = useSurmaiContext();
  // the passport they would travel on, checked against the end of the trip
  const passport = travelPassport(profile.passports);
  const passportState = passport && tripEnd ? passportStatus(passport, dayjs(tripEnd)) : undefined;
  const passportWarning =
    passport && (passportState === 'expired' || passportState === 'expiring')
      ? t(passportState === 'expired' ? 'passport_expires_during_trip' : 'passport_expires_after_trip', {
          defaultValue:
            passportState === 'expired'
              ? 'Passport expires {{date}}, before this trip ends'
              : 'Passport expires {{date}}, within 6 months of this trip',
          date: dayjs(passport.expiryDate).format('ll'),
        })
      : undefined;
  const [viewOpened, { open: openView, close: closeView }] = useDisclosure(false);
  const [editOpened, { open: openEdit, close: closeEdit }] = useDisclosure(false);
  const queryClient = useQueryClient();
  const { user: currentUser } = useCurrentUser();

  const canEdit = profile.ownerId === currentUser?.id || profile.managers?.some((m) => m.id === currentUser?.id);

  const updateMutation = useMutation({
    mutationFn: async ({ data, files }: { data: Partial<NewTravellerProfile>; files: File[] }) => {
      await updateTravellerProfile(profile.id, data, profile);
      if (files.length > 0) {
        await uploadTravellerAttachments(profile.id, files);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['traveller_profiles'] });
      notifications.show({
        title: t('success', 'Success'),
        message: t('profile_updated', 'Traveler profile updated successfully'),
        color: 'green',
      });
      closeEdit();
    },
    onError: (error: Error) => {
      notifications.show({
        title: t('error', 'Error'),
        message: error.message,
        color: 'red',
      });
    },
  });

  return (
    <>
      <UnstyledButton className={classes.chip} onClick={openView}>
        <Avatar color="initials" name={profile.legalName} radius="xl" size={24}>
          {getInitials(profile.legalName)}
        </Avatar>
        <span className={classes.chipText}>
          <Text size="sm" fw={600} span>
            {profile.legalName}
          </Text>
        </span>
        {passportWarning && (
          <Tooltip label={passportWarning}>
            <span
              style={{
                display: 'inline-flex',
                color: `var(--mantine-color-${passportState === 'expired' ? 'red' : 'orange'}-7)`,
              }}
            >
              <IconAlertTriangle size={15} stroke={1.8} aria-hidden />
              <VisuallyHidden>{passportWarning}</VisuallyHidden>
            </span>
          </Tooltip>
        )}
      </UnstyledButton>

      <TravellerProfileModal
        profile={profile}
        opened={viewOpened}
        onClose={closeView}
        onEdit={
          canEdit
            ? () => {
                closeView();
                openEdit();
              }
            : undefined
        }
      />

      <Modal
        opened={editOpened}
        onClose={closeEdit}
        title={t('edit_traveller', 'Edit {{name}}', { name: profile.legalName })}
        size="lg"
        fullScreen={isMobile}
      >
        <TravellerProfileForm
          initialValues={profile}
          onSubmit={(data, files) => updateMutation.mutate({ data, files })}
          onCancel={closeEdit}
          saving={updateMutation.isPending}
          isOwner={profile.ownerId === currentUser?.id}
        />
      </Modal>
    </>
  );
};
