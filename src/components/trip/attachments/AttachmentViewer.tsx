import { Button, Container, Group, Loader, Space } from '@mantine/core';
import { IconDownload } from '@tabler/icons-react';
import { lazy, Suspense } from 'react';

import { ImageViewer } from '@src/components/trip/attachments/ImageViewer.tsx';

import type { ContextModalProps } from '@mantine/modals';

// PDF.js and the HTML sanitiser are large, and only needed once a document is opened
const PDFViewer = lazy(() =>
  import('@src/components/trip/attachments/PDFViewer.tsx').then((module) => ({ default: module.PDFViewer }))
);
const HtmlViewer = lazy(() =>
  import('@src/components/trip/attachments/HtmlViewer.tsx').then((module) => ({ default: module.HtmlViewer }))
);

export const AttachmentViewer = ({
  innerProps,
}: ContextModalProps<{
  fileName: string;
  attachmentUrl: string;
}>) => {
  const { fileName, attachmentUrl } = innerProps;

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
          w={'auto'}
          download={fileName}
          rightSection={<IconDownload size={14} />}
        >
          Download
        </Button>
      </Group>
      <Space h="md" />
      <Group>
        <Suspense fallback={<Loader type="dots" />}>
          {isPdf && <PDFViewer documentUrl={attachmentUrl} />}
          {isImage && <ImageViewer imageUrl={attachmentUrl} imageName={fileName} />}
          {isHtml && <HtmlViewer url={attachmentUrl} />}
          {!(isPdf || isImage || isHtml) && <div> Unable to render this file</div>}
        </Suspense>
      </Group>
    </Container>
  );
};
