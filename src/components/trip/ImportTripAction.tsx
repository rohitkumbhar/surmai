import { Button, FileButton } from '@mantine/core';
import { IconFileImport } from '@tabler/icons-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';

import { importTripData } from '@src/lib/api';
import { showErrorNotification } from '@src/lib/notifications.tsx';

export const ImportTripAction = () => {
  const [tripDataFile, setTripDataFile] = useState<File | null>(null);
  const [importing, setImporting] = useState<boolean>(false);
  const navigate = useNavigate();
  const { t } = useTranslation();

  useEffect(() => {
    if (tripDataFile) {
      setImporting(true);
      importTripData(tripDataFile)
        .then((res) => {
          navigate(`/trips/${res.tripId}`);
        })
        .catch((err) => {
          showErrorNotification({
            error: err,
            title: t('import_failed', 'Import failed'),
            message:
              err?.status === 413
                ? t('import_too_large', '{{name}} is too large to import', { name: tripDataFile.name })
                : t('import_failed_details', 'Unable to import {{name}}', { name: tripDataFile.name }),
          });
        })
        .finally(() => {
          setImporting(false);
        });
    }
  }, [tripDataFile, t, navigate]);

  return (
    <FileButton
      onChange={setTripDataFile}
      accept="application/json,application/zip"
      form={'tripData'}
      name={'tripData'}
    >
      {(props) => {
        return (
          <Button {...props} loading={importing} variant={'default'} leftSection={<IconFileImport size={16} />}>
            {t('import_trip', 'Import Trip')}
          </Button>
        );
      }}
    </FileButton>
  );
};
