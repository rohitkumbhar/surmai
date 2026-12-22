import { Modal } from '@mantine/core';
import { useDisclosure } from '@mantine/hooks';
import { IconBed, IconBedFlat, IconBuildingEstate, IconHome, IconTent } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { GenericLodgingData } from '@src/components/trip/lodging/GenericLodgingData.tsx';
import { GenericLodgingForm } from '@src/components/trip/lodging/GenericLodgingForm.tsx';
import { AddTypeButtons, SectionEmpty, SectionItem, SectionRows } from '@src/components/trip/Section.tsx';
import { listLodgings } from '@src/lib/api';
import { duplicateOf } from '@src/lib/duplicate.ts';
import { atTime, useAddFromLink } from '@src/lib/hooks/useAddFromLink.ts';
import { LodgingType } from '@src/types/trips.ts';

import type { Attachment, Expense, Lodging, TravellerProfile, Trip } from '@src/types/trips.ts';

export const LodgingPanel = ({
  trip,
  tripAttachments,
  expenseMap,
  tripTravellers = [],
  refetchTrip,
}: {
  trip: Trip;
  tripAttachments?: Attachment[];
  expenseMap: Map<string, Expense>;
  tripTravellers?: TravellerProfile[];
  refetchTrip: () => void;
}) => {
  const { t } = useTranslation();
  const tripId = trip.id;
  const { isPending, isError, data, error, refetch } = useQuery<Lodging[]>({
    queryKey: ['listLodgings', tripId],
    queryFn: () => listLodgings(tripId || ''),
  });

  const { isMobile } = useSurmaiContext();
  const [formOpened, { open: openForm, close: closeForm }] = useDisclosure(false);
  const [newLodgingType, setNewLodgingType] = useState<string>('hotel');
  // What a new stay starts from: a copy of another, or the nights from a link
  const [prefill, setPrefill] = useState<Lodging | undefined>(undefined);

  const refetchData = () => {
    return refetch().then(() => refetchTrip());
  };

  if (isError && !data) {
    throw new Error(error.message);
  }

  const addEntry = (type: string, from?: Lodging) => {
    setPrefill(from);
    setNewLodgingType(type);
    openForm();
  };

  useAddFromLink('lodging', !isPending, !!trip.canUpdate, ({ type, from, to }) =>
    addEntry(type || LodgingType.HOTEL, {
      startDate: atTime(from, '15:00'),
      endDate: atTime(to, '11:00'),
    } as Lodging)
  );

  const addTypes = [
    {
      type: LodgingType.HOTEL,
      label: t('lodging_hotel', 'Hotel'),
      icon: <IconBuildingEstate size={15} stroke={1.6} />,
    },
    {
      type: LodgingType.RENTAL,
      label: t('lodging_vacation_rental', 'Rental'),
      icon: <IconBedFlat size={15} stroke={1.6} />,
    },
    { type: LodgingType.HOME, label: t('lodging_home', 'Home'), icon: <IconHome size={15} stroke={1.6} /> },
    {
      type: LodgingType.CAMP_SITE,
      label: t('lodging_camp_site', 'Camp Site'),
      icon: <IconTent size={15} stroke={1.6} />,
    },
  ];

  return (
    <SectionItem
      value="lodging"
      icon={<IconBed size={18} stroke={1.6} />}
      title={t('lodging_section_name', 'Lodging')}
      count={data?.length}
      loading={isPending}
      actions={
        trip.canUpdate && (
          <AddTypeButtons items={addTypes} testId="add-lodging-button" onAdd={(type) => addEntry(type)} />
        )
      }
    >
      <Modal
        opened={formOpened}
        fullScreen={isMobile}
        size="xl"
        title={t('lodging_add_' + newLodgingType, 'Add Lodging')}
        onClose={() => {
          closeForm();
        }}
      >
        <GenericLodgingForm
          type={newLodgingType}
          lodging={prefill}
          trip={trip}
          expenseMap={expenseMap}
          tripTravellers={tripTravellers}
          onSuccess={() => {
            refetchData();
            closeForm();
          }}
          onCancel={() => {
            closeForm();
          }}
        />
      </Modal>

      {data?.length === 0 && (
        <SectionEmpty>{t('lodging_none', 'Nowhere to stay yet. Add a hotel, a rental or a home above.')}</SectionEmpty>
      )}
      <SectionRows>
        {(data || []).map((lodging: Lodging) => (
          <div key={lodging.id} id={`trip-entry-${lodging.id}`}>
            <GenericLodgingData
              refetch={refetchData}
              trip={trip}
              lodging={lodging}
              tripAttachments={tripAttachments}
              expenseMap={expenseMap}
              tripTravellers={tripTravellers}
              onDuplicate={() => addEntry(lodging.type, duplicateOf(lodging))}
            />
          </div>
        ))}
      </SectionRows>
    </SectionItem>
  );
};
