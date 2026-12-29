import type { VersionInfo } from '@src/app/versionInfo.ts';

export type SmtpSettings = {
  enabled?: boolean;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  tls?: boolean;
  localName?: string;
  authMethod?: 'PLAIN' | 'LOGIN';
  senderName?: string;
  senderAddress?: string;
  applicationUrl?: string;
};

export type MapTilesSettings = {
  url: string;
  attribution: string;
  /** An administrator saved this, rather than it being the default a new server starts with */
  chosen?: boolean;
};

export type SiteSettings = {
  demoMode: boolean;
  emailEnabled: boolean;
  signupsEnabled: boolean;
  emailVerificationRequired?: boolean;
  offline: boolean;
  version: VersionInfo;
  mapTiles?: MapTilesSettings;
  placesExplorerEnabled?: boolean;
  /** Categories the explorer does not offer here */
  placesExplorerHidden?: string[] | null;
  /** Notifications can be turned on for phones and computers */
  pushNotificationsEnabled?: boolean;
  /** Albums of an Immich server can be added to trips */
  photosEnabled?: boolean;
  /** People can connect their AirTrail account */
  airtrailEnabled?: boolean;
};
