import { Button, Container, Group, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import classes from '@src/components/error/NotFound.module.css';

export const NotFound = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();

  return (
    <Container className={classes.root}>
      <div className={classes.label}>404</div>
      <Title className={classes.title}>{t('not_found_title', 'You have found a secret place.')}</Title>
      <Text c="dimmed" size="lg" ta="center" className={classes.description}>
        {t(
          'not_found_description',
          'Unfortunately, this is only a 404 page. You may have mistyped the address, or the page has been moved to another URL.'
        )}
      </Text>
      <Group justify="center">
        <Button
          variant="subtle"
          size="md"
          onClick={() => navigate('/', { replace: true })}
        >
          {t('not_found_home', 'Take me back to home page')}
        </Button>
      </Group>
    </Container>
  );
};
