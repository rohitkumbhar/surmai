import { ActionIcon, Button, Group, Stack, Text, Tooltip } from '@mantine/core';
import { IconZoomIn, IconZoomOut } from '@tabler/icons-react';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Document, Page, pdfjs } from 'react-pdf';

import styles from '@src/components/trip/attachments/PDFViewer.module.css';

pdfjs.GlobalWorkerOptions.workerSrc = pdfjsWorker;

const MIN_SCALE = 0.5;
const MAX_SCALE = 3;
const STEP = 0.25;

/**
 * A PDF, page after page, with zoom: the buttons, or + and - while the viewer
 * has focus. Zooming in on a QR code or a small print makes it readable.
 */
export const PDFViewer = ({ documentUrl }: { documentUrl: string }) => {
  const { t } = useTranslation();
  const [numPages, setNumPages] = useState<number>();
  const [scale, setScale] = useState(1);
  function onDocumentLoadSuccess({ numPages }: { numPages: number }): void {
    setNumPages(numPages);
  }

  const zoom = (delta: number) =>
    setScale((current) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, Math.round((current + delta) * 100) / 100)));

  return (
    <div
      className={styles.viewer}
      onKeyDown={(event) => {
        if (event.key === '+' || event.key === '=') {
          event.preventDefault();
          zoom(STEP);
        } else if (event.key === '-') {
          event.preventDefault();
          zoom(-STEP);
        } else if (event.key === '0') {
          event.preventDefault();
          setScale(1);
        }
      }}
    >
      <Group gap={4} className={styles.toolbar} role="toolbar" aria-label={t('pdf_zoom', 'Zoom')}>
        <Tooltip label={t('pdf_zoom_out', 'Zoom out')}>
          <ActionIcon
            variant="default"
            onClick={() => zoom(-STEP)}
            disabled={scale <= MIN_SCALE}
            aria-label={t('pdf_zoom_out', 'Zoom out')}
          >
            <IconZoomOut size={16} />
          </ActionIcon>
        </Tooltip>
        <Text size="sm" fw={600} w={48} ta="center" className="surmai-numbers" aria-live="polite">
          {Math.round(scale * 100)}%
        </Text>
        <Tooltip label={t('pdf_zoom_in', 'Zoom in')}>
          <ActionIcon
            variant="default"
            onClick={() => zoom(STEP)}
            disabled={scale >= MAX_SCALE}
            aria-label={t('pdf_zoom_in', 'Zoom in')}
          >
            <IconZoomIn size={16} />
          </ActionIcon>
        </Tooltip>
        <Button variant="subtle" size="compact-sm" onClick={() => setScale(1)} disabled={scale === 1}>
          {t('pdf_zoom_reset', 'Actual size')}
        </Button>
      </Group>
      <div className={styles.pages} tabIndex={0} aria-label={t('pdf_pages', 'Pages')}>
        <Document
          file={documentUrl}
          onLoadSuccess={onDocumentLoadSuccess}
          onLoadError={(error) => {
            console.log('load error', error);
          }}
        >
          <Stack gap={'xs'} align="flex-start">
            {Array.from(new Array(numPages), (_el, index) => (
              <Page
                scale={scale}
                renderTextLayer={false}
                renderAnnotationLayer={false}
                key={`page_${index + 1}`}
                pageNumber={index + 1}
              />
            ))}
          </Stack>
        </Document>
      </div>
    </div>
  );
};
