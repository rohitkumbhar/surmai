import { Button, Container, Group, Text, Title } from '@mantine/core';
import { useTranslation } from 'react-i18next';

import classes from '@src/components/error/ServerError.module.css';

export function ServerError() {
  const { t } = useTranslation();
  return (
    <div className={classes.root}>
      <Container>
        <div className={classes.label}>500</div>
        <Title className={classes.title}>{t('server_error_title', 'Something bad just happened...')}</Title>
        <Text size="md" ta="center" className={classes.description}>
          {t('server_error_description', "An error has been logged to the browser's console.")}
        </Text>
        <Group justify="center">
          <Button variant="white" size="md" onClick={() => window.location.reload()}>
            {t('server_error_refresh', 'Refresh the page')}
          </Button>
        </Group>
      </Container>
    </div>
  );
}
