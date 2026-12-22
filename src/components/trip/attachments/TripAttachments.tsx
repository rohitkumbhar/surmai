import { ActionIcon, Button, FileButton, Group, Text, TextInput, Tooltip, UnstyledButton } from '@mantine/core';
import { openConfirmModal, openContextModal } from '@mantine/modals';
import {
  IconFile,
  IconFileTypeHtml,
  IconFileTypePdf,
  IconPencil,
  IconPhoto,
  IconTrash,
  IconUpload,
} from '@tabler/icons-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { useNeedsServer } from '@src/components/offline/useNeedsServer.ts';
import classes from '@src/components/trip/attachments/TripAttachments.module.css';
import { attachmentFileName, deleteAttachment, getAttachmentUrl, renameAttachment, uploadAttachments } from '@src/lib/api';
import { showDeleteNotification, showErrorNotification } from '@src/lib/notifications.tsx';

import type { Attachment, Trip } from '@src/types/trips.ts';

const fileIcon = (name: string) => {
  const lower = name.toLowerCase();
  if (lower.endsWith('.pdf')) return <IconFileTypePdf size={17} stroke={1.6} />;
  if (/\.(png|jpe?g|gif|webp|bmp)$/.test(lower)) return <IconPhoto size={17} stroke={1.6} />;
  if (lower.endsWith('.html')) return <IconFileTypeHtml size={17} stroke={1.6} />;
  return <IconFile size={17} stroke={1.6} />;
};

/** One file: its name opens it, and it can be renamed in place or deleted. */
const AttachmentRow = ({
  attachment,
  canChange,
  onOpen,
  onDelete,
  onRenamed,
}: {
  attachment: Attachment;
  canChange: boolean;
  onOpen: () => void;
  onDelete: (event: React.MouseEvent) => void;
  onRenamed: () => void;
}) => {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(attachment.name);
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const next = name.trim();
    if (!next || next === attachment.name) {
      setName(attachment.name);
      setEditing(false);
      return;
    }
    setSaving(true);
    try {
      await renameAttachment(attachment.id, next);
      setEditing(false);
      onRenamed();
    } catch (error) {
      showErrorNotification({
        error,
        title: t('attachments', 'Attachments'),
        message: t('attachment_rename_failed', 'Could not rename the file'),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <li className={classes.row}>
      <span className={classes.icon} aria-hidden>
        {fileIcon(attachmentFileName(attachment))}
      </span>
      {editing ? (
        <TextInput
          className={classes.name}
          size="sm"
          autoFocus
          aria-label={t('attachment_file_name', 'File name')}
          value={name}
          disabled={saving}
          onChange={(event) => setName(event.currentTarget.value)}
          onBlur={save}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              save();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              setName(attachment.name);
              setEditing(false);
            }
          }}
        />
      ) : (
        <UnstyledButton className={classes.name} onClick={onOpen}>
          <Text size="sm" fw={600} truncate>
            {attachment.name}
          </Text>
        </UnstyledButton>
      )}
      <span className={classes.actions}>
        {canChange && !editing && (
          <Tooltip label={t('rename', 'Rename')} openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t('rename', 'Rename')}
              onClick={() => setEditing(true)}
            >
              <IconPencil size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        )}
        {canChange && (
          <Tooltip label={t('delete_attachment', 'Delete Attachment')} openDelay={400}>
            <ActionIcon
              variant="subtle"
              color="gray"
              aria-label={t('delete_attachment', 'Delete Attachment')}
              onClick={onDelete}
            >
              <IconTrash size={17} stroke={1.6} />
            </ActionIcon>
          </Tooltip>
        )}
      </span>
    </li>
  );
};

export const TripAttachments = ({
  trip,
  tripAttachments,
  refetchTrip,
}: {
  trip: Trip;
  tripAttachments?: Attachment[];
  refetchTrip: () => void;
}) => {
  const { t } = useTranslation();
  const { offline, reason } = useNeedsServer();
  const { isMobile } = useSurmaiContext();

  const openAttachmentViewer = (attachment: Attachment) => {
    const url = getAttachmentUrl(attachment, attachment.file);
    openContextModal({
      modal: 'attachmentViewer',
      title: attachment.name,
      radius: 'md',
      withCloseButton: true,
      fullScreen: isMobile,
      size: 'auto',
      innerProps: {
        fileName: attachmentFileName(attachment),
        attachmentUrl: url,
      },
    });
  };

  const handleDelete = (attachment: Attachment, event: React.MouseEvent) => {
    event.stopPropagation();
    openConfirmModal({
      title: t('delete_attachment', 'Delete Attachment'),
      confirmProps: { color: 'red' },
      children: (
        <Text size="sm">
          {t('attachment_deletion_confirmation', 'Deleting "{{attachmentName}}". This action cannot be undone.', {
            attachmentName: attachment.name,
          })}
        </Text>
      ),
      labels: {
        confirm: t('delete', 'Delete'),
        cancel: t('cancel', 'Cancel'),
      },
      onCancel: () => {},
      onConfirm: () => {
        deleteAttachment(attachment.id).then(() => {
          refetchTrip();
          showDeleteNotification({
            title: t('attachments', 'Attachments'),
            message: t('attachment_deleted', 'Attachment {{name}} has been deleted', {
              name: attachment.name,
            }),
          });
        });
      },
    });
  };

  return (
    <>
      <Group justify={'space-between'} align={'center'} mt="sm">
        <Text size={'sm'} c={'dimmed'}>
          {t('all_attachments_desc', 'All attachments from Transportations, Lodgings, Activities and Expenses')}
        </Text>
        {trip.canUpdate && (
          <FileButton
            disabled={offline}
            onChange={(files: File[]) => {
              uploadAttachments(trip.id, files)
                .then(() => {
                  refetchTrip();
                })
                .catch((err) => {
                  showErrorNotification({
                    error: err,
                    title: t('attachment_upload_failed', 'Failed to upload attachments'),
                    message: t('attachment_upload_failed_desc', 'Try again with fewer files or smaller files'),
                  });
                });
            }}
            accept="application/pdf,image/png,image/jpeg,image/gif,image/webp,text/html"
            form={'files'}
            name={'files'}
            multiple
          >
            {(props) => {
              return (
                <Button {...props} leftSection={<IconUpload height={20} />} title={reason}>
                  {t('upload', 'Upload')}
                </Button>
              );
            }}
          </FileButton>
        )}
      </Group>
      {(!tripAttachments || tripAttachments.length === 0) && (
        <div className={classes.list}>
          <Text size="sm" c="dimmed" p="md">
            {t('no_attachments', 'No attachments yet')}
          </Text>
        </div>
      )}
      {tripAttachments && tripAttachments.length > 0 && (
        <ul className={classes.list}>
          {tripAttachments.map((attachment: Attachment) => (
            <AttachmentRow
              key={attachment.id}
              attachment={attachment}
              canChange={!!trip.canUpdate && !offline}
              onOpen={() => openAttachmentViewer(attachment)}
              onDelete={(event) => handleDelete(attachment, event)}
              onRenamed={refetchTrip}
            />
          ))}
        </ul>
      )}
    </>
  );
};
