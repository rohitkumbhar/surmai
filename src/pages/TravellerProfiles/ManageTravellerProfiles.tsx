import { Container, Text } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { Header } from '@src/components/nav/Header.tsx';
import { TravellerProfileList } from '@src/components/traveller/TravellerProfileList.tsx';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';

const ManageTravellerProfiles = () => {
  const { t } = useTranslation();
  usePageTitle(t('manage_traveller_profiles', 'Traveler Profiles'));

  return (
    <Container size={'xl'} px={0} py={'sm'}>
      <Header>
        <Text size={'md'} fw={650}>
          {t('manage_traveller_profiles', 'Traveler Profiles')}
        </Text>
      </Header>
      <Text size="sm" c="dimmed" mb="sm">
        {t(
          'traveller_profiles_privacy',
          'Passports and ID numbers stay on this server. A profile is seen only by the person who made it, the people they let manage it, and the traveler.'
        )}
      </Text>
      <TravellerProfileList />
    </Container>
  );
};

export default ManageTravellerProfiles;
