import { Alert, LoadingOverlay, Stack } from '@mantine/core';
import { IconAlertTriangle } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';

import { OAuth2SettingsForm } from '@src/components/settings/OAuth2SettingsForm.tsx';
import { RequireVerifiedEmail } from '@src/components/settings/RequireVerifiedEmail.tsx';
import { SignupSettings } from '@src/components/settings/SignupSettings.tsx';
import { getUsersMetadata } from '@src/lib/api';

const useUserModel = () => useQuery({ queryKey: ['getUsersMetadata'], queryFn: () => getUsersMetadata() });

const Loading = ({ visible }: { visible: boolean }) => (
  <div style={{ width: '100%', position: 'relative' }}>
    <LoadingOverlay
      visible={visible}
      zIndex={1000}
      overlayProps={{ radius: 'sm', blur: 2 }}
      loaderProps={{ type: 'bars' }}
    />
  </div>
);

export const SignInSection = () => {
  const { isPending, data: userModel, refetch } = useUserModel();

  return (
    <Stack>
      <Loading visible={isPending} />
      <SignupSettings userModel={userModel} refetch={refetch} />
      <RequireVerifiedEmail userModel={userModel} refetch={refetch} />
    </Stack>
  );
};

export const OidcSection = () => {
  const { t } = useTranslation();
  const { isPending, data: userModel, refetch } = useUserModel();

  return (
    <Stack>
      <Loading visible={isPending} />
      {userModel?.oauth2?.enabled && !userModel.passwordAuth?.enabled && (
        <Alert color="orange" variant="light" icon={<IconAlertTriangle size={18} />}>
          {t('oidc_is_only_way', 'Password login is off. If you turn this off too, only administrators can sign in.')}
        </Alert>
      )}
      {userModel && <OAuth2SettingsForm oauthConfig={userModel.oauth2} refetch={refetch} />}
    </Stack>
  );
};
