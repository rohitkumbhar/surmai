import { Avatar, Modal, Text, UnstyledButton } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { notifications } from '@mantine/notifications';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { t } from 'i18next';

import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { TravellerProfileForm } from '@src/components/traveller/TravellerProfileForm.tsx';
import { TravellerProfileModal } from '@src/components/traveller/TravellerProfileModal.tsx';
import classes from '@src/components/trip/basic/Chip.module.css';
import { updateTravellerProfile, uploadTravellerAttachments } from '@src/lib/api/index.ts';

import type { NewTravellerProfile, TravellerProfile } from '@src/types/trips.ts';

const getInitials = (name: string) => {
  return name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
};

export const TravellerCard = ({ profile }: { profile: TravellerProfile }) => {
  const [viewOpened, { open: openView, close: closeView }] = useDisclosure(false);
  const [editOpened, { open: openEdit, close: closeEdit }] = useDisclosure(false);
  const queryClient = useQueryClient();
  const { user: currentUser } = useCurrentUser();

  const canEdit = profile.ownerId === currentUser?.id || profile.managers?.some((m) => m.id === currentUser?.id);

  const updateMutation = useMutation({
    mutationFn: async ({ data, files }: { data: Partial<NewTravellerProfile>; files: File[] }) => {
      await updateTravellerProfile(profile.id, data);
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

      <Modal opened={editOpened} onClose={closeEdit} title={t('edit_profile', 'Edit Profile')}>
        <TravellerProfileForm
          initialValues={profile}
          onSubmit={(data, files) => updateMutation.mutate({ data, files })}
          onCancel={closeEdit}
          isOwner={profile.ownerId === currentUser?.id}
        />
      </Modal>
    </>
  );
};
