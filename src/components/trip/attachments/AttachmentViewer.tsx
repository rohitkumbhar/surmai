import { Button, Container, Group, Loader, Space } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { lazy, Suspense, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ImageViewer } from '@src/components/trip/attachments/ImageViewer.tsx';
import { openableFileUrl } from '@src/lib/api';

import type { ContextModalProps } from '@mantine/modals';
import type { MouseEvent } from 'react';

// PDF.js and the HTML sanitiser are large, and only needed once a document is opened
const PDFViewer = lazy(() =>
  import('@src/components/trip/attachments/PDFViewer.tsx').then((module) => ({ default: module.PDFViewer }))
);
const HtmlViewer = lazy(() =>
  import('@src/components/trip/attachments/HtmlViewer.tsx').then((module) => ({ default: module.HtmlViewer }))
);

const downloadFile = async (url: string, fileName: string) => {
  const address = new URL(await openableFileUrl(url));
  address.searchParams.set('download', '1');
  const link = document.createElement('a');
  link.href = address.href;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
};

export const AttachmentViewer = ({
  innerProps,
}: ContextModalProps<{
  fileName: string;
  attachmentUrl: string;
}>) => {
  const { t } = useTranslation();
  const { fileName, attachmentUrl } = innerProps;
  const [documentUrl, setDocumentUrl] = useState<string>();

  useEffect(() => {
    let active = true;
    openableFileUrl(attachmentUrl).then((url) => active && setDocumentUrl(url));
    return () => {
      active = false;
    };
  }, [attachmentUrl]);

  const extension = fileName.split('.').pop()?.toLowerCase();
  const isPdf = extension === 'pdf';
  const isImage = extension && ['jpg', 'jpeg', 'png', 'webp', 'bmp'].includes(extension);
  const isHtml = extension && ['html', 'htm'].includes(extension);
  return (
    <Container>
      <Group>
        <Button
          component={'a'}
          href={`${attachmentUrl}?download=1`}
          onClick={(event: MouseEvent) => {
            // By now the token the document was opened with may have run out
            event.preventDefault();
            downloadFile(attachmentUrl, fileName);
          }}
          w={'auto'}
          download={fileName}
          rightSection={<IconDownload size={14} />}
        >
          {t('download', 'Download')}
        </Button>
      </Group>
      <Space h="md" />
      <Group>
        <Suspense fallback={<Loader type="dots" />}>
          {!documentUrl && <Loader type="dots" />}
          {documentUrl && isPdf && <PDFViewer documentUrl={documentUrl} />}
          {documentUrl && isImage && <ImageViewer imageUrl={documentUrl} imageName={fileName} />}
          {documentUrl && isHtml && <HtmlViewer url={documentUrl} name={fileName} />}
          {!(isPdf || isImage || isHtml) && <div>{t('attachment_not_viewable', 'Unable to render this file')}</div>}
        </Suspense>
      </Group>
    </Container>
  );
};
