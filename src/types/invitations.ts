import type { Entity } from "@src/types/trips";

export type InvitationMetadata = {
  trip: {
    name: string;
    description?: string;
    startDate: string;
    endDate: string;
    /** Missing on invitations sent before trips had them */
    startDay?: string;
    endDay?: string;
  };
  sender: {
    name: string;
  };
};

export type Invitation = Entity & {
  message: string;
  from: string;
  metadata: InvitationMetadata;
  trip: string;
};
