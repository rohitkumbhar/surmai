import { IconBed, IconDoorExit, IconPlaneDeparture, IconTicket, IconTransfer } from '@tabler/icons-react';

import { typeIcons } from '@src/components/trip/transportation/typeIcons.ts';

import type { AgendaEvent } from '@src/lib/agenda.ts';

export const AgendaIcon = ({ event, size = 18 }: { event: AgendaEvent; size?: number }) => {
  if (event.kind === 'flight') return <IconPlaneDeparture size={size} stroke={1.6} />;
  if (event.kind === 'check_in') return <IconBed size={size} stroke={1.6} />;
  if (event.kind === 'check_out') return <IconDoorExit size={size} stroke={1.6} />;
  if (event.kind === 'activity') return <IconTicket size={size} stroke={1.6} />;
  const Icon = typeIcons[event.transportation?.type as keyof typeof typeIcons] || IconTransfer;
  return <Icon size={size} stroke={1.6} />;
};
