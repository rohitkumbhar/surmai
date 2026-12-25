import { Anchor } from '@mantine/core';
import { openContextModal } from '@mantine/modals';
import { IconFile } from '@tabler/icons-react';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import classes from '@src/components/traveller/Traveller.module.css';
import { getAttachmentUrl } from '@src/lib/api/index.ts';

import type { TravellerProfile } from '@src/types/trips.ts';

/** The files of a profile, such as copies of passports, each opened in the viewer the trips use. */
export const TravellerFiles = ({ profile }: { profile: TravellerProfile }) => {
  const { isMobile } = useSurmaiContext();

  const open = (file: string) =>
    openContextModal({
      modal: 'attachmentViewer',
      title: file,
      radius: 'md',
      withCloseButton: true,
      fullScreen: isMobile,
      size: 'auto',
      innerProps: { fileName: file, attachmentUrl: getAttachmentUrl(profile, file) },
    });

  return (
    <div className={classes.files}>
      {(profile.attachments || []).map((file) => (
        <Anchor key={file} component="button" type="button" size="sm" ta="left" onClick={() => open(file)}>
          <IconFile size={14} style={{ verticalAlign: '-2px', marginRight: 3 }} />
          {file}
        </Anchor>
      ))}
    </div>
  );
};
