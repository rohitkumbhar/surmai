import { Avatar, Button, Group, Stack, Text } from '@mantine/core';
import { openContextModal } from '@mantine/modals';
import { IconUserHexagon } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useCurrentUser } from '@src/auth/useCurrentUser.ts';
import { getAttachmentUrl, updateUserAvatar } from '@src/lib/api';

export const UserAvatarForm = () => {
  const { user, reloadUser } = useCurrentUser();
  const { t } = useTranslation();
  const { isMobile } = useSurmaiContext();

  return (
    <Group gap="md" wrap="nowrap">
      <Avatar
        name={user?.name}
        color={'initials'}
        src={user?.avatar && getAttachmentUrl(user, user.avatar)}
        size={64}
        radius="md"
        alt=""
      />
      <Stack gap={0} style={{ flex: 1, minWidth: 0 }}>
        <Text fw={650} truncate>
          {user?.name}
        </Text>
        <Text size="sm" c="dimmed" truncate>
          {user?.email}
        </Text>
      </Stack>

      {user && (
        <Button
          variant="default"
          size="sm"
          leftSection={<IconUserHexagon size={16} />}
          onClick={() => {
            openContextModal({
              modal: 'uploadImageForm',
              title: t('user_change_avatar', 'Update User Avatar'),
              radius: 'md',
              withCloseButton: false,
              size: 'auto',
              fullScreen: isMobile,
              innerProps: {
                aspectRatio: 400 / 400,
                saveUploadedImage: (uploadedImage: File | Blob) => {
                  updateUserAvatar(user.id, uploadedImage).then(() => {
                    if (reloadUser) {
                      reloadUser(true);
                    }
                  });
                },
              },
            });
          }}
        >
          {t('change_avatar', 'Change Avatar')}
        </Button>
      )}
    </Group>
  );
};
