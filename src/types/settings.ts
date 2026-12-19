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
};
