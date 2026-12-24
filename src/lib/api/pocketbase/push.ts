import { pb } from '@src/lib/api/pocketbase/pocketbase.ts';

/** What a person can turn off for a device; the server knows which notifications are in each. */
export const PUSH_GROUPS = ['flights', 'invitations', 'imports', 'announcements'] as const;
export type PushGroup = (typeof PUSH_GROUPS)[number];

export type PushDevice = { endpoint: string; label: string; muted: PushGroup[] };
export type PushState = {
  enabled: boolean;
  publicKey: string;
  /** Whether this server tells people about changes to their flights */
  flights?: boolean;
  devices: PushDevice[];
};

export const getPushState = (): Promise<PushState> => pb.send('/api/surmai/push', { method: 'GET' });

export const registerPushDevice = (
  subscription: PushSubscription,
  { label, muted }: { label: string; muted: PushGroup[] }
): Promise<PushDevice> => {
  const { endpoint, keys } = subscription.toJSON();
  return pb.send('/api/surmai/push/devices', { method: 'POST', body: { endpoint, keys, label, muted } });
};

export const removePushDevice = (endpoint: string): Promise<void> =>
  pb.send('/api/surmai/push/devices/remove', { method: 'POST', body: { endpoint } });

export const testPushDevice = (endpoint: string): Promise<void> =>
  pb.send('/api/surmai/push/test', { method: 'POST', body: { endpoint } });
