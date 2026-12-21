import { Button, Group, Input, Stack, Text } from '@mantine/core';
import { Dropzone, IMAGE_MIME_TYPE, PDF_MIME_TYPE } from '@mantine/dropzone';
import { modals } from '@mantine/modals';
import { IconUpload } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';

import { useNeedsServer } from '@src/components/offline/useNeedsServer.ts';

export const AttachmentsUploadField = ({ files, setFiles }: { files: File[]; setFiles: (files: File[]) => void }) => {
  const { t } = useTranslation();
  const { offline, reason } = useNeedsServer();
  return (
    <Stack gap={4}>
      <Input.Label>{t('attachments', 'Attachments')}</Input.Label>
      {offline && (
        <Text size={'xs'} c={'dimmed'}>
          {reason}
        </Text>
      )}
      <Group>
        {files.map((file) => (
          <Text key={file.name} size={'sm'}>
            {file.name}
          </Text>
        ))}
      </Group>

      <Dropzone
        onDrop={setFiles}
        disabled={offline}
        onReject={(rejectedFiles) => {
          modals.open({
            title: t('files_rejected', 'Rejected Files'),
            children: (
              <>
                {rejectedFiles.map((file, index) => (
                  <Text key={index} size={'sm'}>
                    {file.file.name}
                  </Text>
                ))}
                <Button fullWidth onClick={() => modals.closeAll()} mt="md">
                  {t('close', 'Close')}
                </Button>
              </>
            ),
          });
        }}
        maxSize={5 * 1024 ** 2}
        accept={[...IMAGE_MIME_TYPE, ...PDF_MIME_TYPE]}
        bd={'dashed 1px var(--mantine-color-default-border)'}
        p={0}
      >
        <Group justify="center" mih={38} gap={6} style={{ pointerEvents: 'none' }}>
          <IconUpload size={15} aria-hidden />
          <Text size={'sm'} c="dimmed">
            {t('drag_select_attachments', 'Drag attachments here or click to select files')}
          </Text>
        </Group>
      </Dropzone>
    </Stack>
  );
};
