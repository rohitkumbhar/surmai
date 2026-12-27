import { Button, Center, Loader, Stack, Stepper, Text } from '@mantine/core';
import { lazy, Suspense, useState } from 'react';
import { useTranslation } from 'react-i18next';

import { ImageDropZone } from '@src/components/upload/ImageDropZone.tsx';
import { getCroppedImg } from '@src/lib/image.ts';

import type { ContextModalProps } from '@mantine/modals';
import type { CroppedImage } from '@src/types/trips.ts';

// The cropper is only needed once an image has been picked
const CropModal = lazy(() =>
  import('@src/components/upload/CropModal.tsx').then((module) => ({ default: module.CropModal }))
);

export const UploadImageForm = ({
  context,
  id,
  innerProps,
}: ContextModalProps<{
  aspectRatio: number;
  saveUploadedImage: (image: File | Blob) => void;
}>) => {
  const [uploadedFile, setUploadedFile] = useState<File | undefined>();
  const [croppedAreaPixels, setCroppedAreaPixels] = useState<CroppedImage | null>(null);
  const { t } = useTranslation();
  const { aspectRatio, saveUploadedImage } = innerProps;
  const [active, setActive] = useState(0);
  const nextStep = () => setActive((current) => (current < 2 ? current + 1 : current));

  const completeUpload = () => {
    if (uploadedFile && croppedAreaPixels) {
      getCroppedImg(URL.createObjectURL(uploadedFile), croppedAreaPixels).then((file) => {
        saveUploadedImage(file as File);
        context.closeModal(id);
      });
    }
  };

  const onCropComplete = (_croppedArea: CroppedImage, croppedAreaPixels: CroppedImage) => {
    setCroppedAreaPixels(croppedAreaPixels);
  };

  return (
    <Stack>
      <Stepper active={active} onStepClick={setActive} allowNextStepsSelect={false}>
        <Stepper.Step label={t('upload_image', 'Upload Image')}>
          <ImageDropZone
            setUploadedFile={(file) => {
              setUploadedFile(file);
              nextStep();
            }}
          />
        </Stepper.Step>
        <Stepper.Step label={t('crop_image', 'Crop Image')}>
          <Text size={'sm'}>{t('scroll_to_zoom', 'Scroll to zoom')}</Text>
          {uploadedFile && (
            <Suspense fallback={<Loader type="dots" />}>
              <CropModal file={uploadedFile} onCropComplete={onCropComplete} aspectRatio={aspectRatio} />
            </Suspense>
          )}
          <Center>
            <Button w={'fit-content'} mt={'sm'} mb={'sm'} onClick={completeUpload}>
              {t('done', 'Done')}
            </Button>
          </Center>
        </Stepper.Step>
        <Stepper.Completed>Completed, click back button to get to previous step</Stepper.Completed>
      </Stepper>
    </Stack>
  );
};
