import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';
import { withLocalDates } from '@src/lib/api/pocketbase/trips.ts';

import type { Invitation, PendingInvitation } from '@src/types/invitations.ts';

export const sendCollaborationInvitation = (email: string, message: string, tripId: string): Promise<Invitation> => {
  return pb.collection('invitations').create({
    recipientEmail: email.toLowerCase(),
    message,
    trip: tripId,
  });
};

/** The invitations to a trip nobody has answered yet, for the people who plan it. */
export const listTripInvitations = (tripId: string): Promise<PendingInvitation[]> => {
  return pb.send(`/api/surmai/trip/${tripId}/invitations`, { method: 'GET' });
};

export const cancelTripInvitation = (tripId: string, invitationId: string): Promise<void> => {
  return pb.send(`/api/surmai/trip/${tripId}/invitations/${invitationId}`, { method: 'DELETE' });
};

export const listInvitations = (): Promise<Invitation[]> => {
  return pb
    .collection('invitations')
    .getList(1, 50, {
      filter: `status="open"`,
      sort: '-created',
    })
    .then((result) =>
      (result.items as unknown as Invitation[]).map((invitation) => ({
        ...invitation,
        metadata: { ...invitation.metadata, trip: withLocalDates(invitation.metadata?.trip) },
      }))
    );
};

export const invitationAction = ({ invitationId, accept }: { invitationId: string; accept: boolean }) => {
  return pb.collection('invitations').update(invitationId, {
    status: accept ? 'accepted' : 'rejected',
  });
};
