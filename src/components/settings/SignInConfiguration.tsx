import { LoadingOverlay, Stack } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';

import { OAuth2SettingsForm } from '@src/components/settings/OAuth2SettingsForm.tsx';
import { PasswordAuthLogin } from '@src/components/settings/PasswordAuthLogin.tsx';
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
      <PasswordAuthLogin userModel={userModel} refetch={refetch} />
    </Stack>
  );
};

export const SsoSection = () => {
  const { isPending, data: userModel, refetch } = useUserModel();

  return (
    <Stack>
      <Loading visible={isPending} />
      {userModel && <OAuth2SettingsForm oauthConfig={userModel.oauth2} refetch={refetch} />}
    </Stack>
  );
};
