import { Container } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import { TravellerProfileList } from '@src/components/traveller/TravellerProfileList.tsx';
import { usePageTitle } from '@src/lib/hooks/usePageTitle.ts';

const ManageTravellerProfiles = () => {
  const { t } = useTranslation();
  usePageTitle(t('manage_traveller_profiles', 'Traveler Profiles'));

  return (
    <Container size={'xl'} px={0} py={'sm'}>
      <TravellerProfileList />
    </Container>
  );
};

export default ManageTravellerProfiles;
