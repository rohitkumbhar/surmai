/**
 * Notifications on this device. The browser holds the subscription, the server
 * a copy of it, and this device remembers who turned them on, so that nobody
 * who signs in here later gets, or misses, someone else's.
 */
import { getPushState, registerPushDevice, removePushDevice } from '@src/lib/api/pocketbase/push.ts';

import type { PushDevice, PushGroup, PushState } from '@src/lib/api/pocketbase/push.ts';

const KEY = 'surmai-push';

type Choice = { userId: string; muted: PushGroup[] };

const savedChoice = (): Choice | undefined => {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null') as Choice | null;
    return saved?.userId ? { userId: saved.userId, muted: saved.muted || [] } : undefined;
  } catch {
    return undefined; // storage is blocked
  }
};

const saveChoice = (choice: Choice | undefined) => {
  try {
    if (choice) localStorage.setItem(KEY, JSON.stringify(choice));
    else localStorage.removeItem(KEY);
  } catch {
    // Storage is blocked: they have to be turned on again next time
  }
};

/**
 * ready: they can be turned on. insecure: the browser wants HTTPS. install: an
 * iPhone or iPad only allows them for an app on the Home Screen.
 */
export type PushSupport = 'ready' | 'insecure' | 'install' | 'unsupported';

const isAppleMobile = () =>
  /iP(hone|ad|od)/.test(navigator.userAgent) ||
  // An iPad says it is a Mac, but no Mac has a touch screen
  (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

export const pushSupport = (): PushSupport => {
  if (!globalThis.isSecureContext) return 'insecure';
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) return 'ready';
  return isAppleMobile() ? 'install' : 'unsupported';
};

const pushManager = async () => {
  if (pushSupport() !== 'ready') return undefined;
  return (await navigator.serviceWorker.getRegistration())?.pushManager;
};

export const currentSubscription = async () => (await (await pushManager())?.getSubscription()) || undefined;

const toBase64Url = (buffer: ArrayBuffer | null) =>
  btoa(String.fromCharCode(...new Uint8Array(buffer || new ArrayBuffer(0))))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

/** The browser and system, for the person to recognize the device by. */
const deviceLabel = () => {
  const agent = navigator.userAgent;
  const pick = (names: [RegExp, string][]) => names.find(([pattern]) => pattern.test(agent))?.[1];
  const browser = pick([
    [/Edg/, 'Edge'],
    [/SamsungBrowser/, 'Samsung Internet'],
    [/Firefox|FxiOS/, 'Firefox'],
    [/Chrome|CriOS/, 'Chrome'],
    [/Safari/, 'Safari'],
  ]);
  const system = pick([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Macintosh/, 'Mac'],
    [/Linux/, 'Linux'],
  ]);
  return [browser, system].filter(Boolean).join(', ');
};

export class PushDeniedError extends Error {}
export class PushUnavailableError extends Error {}

const subscribe = async (publicKey: string) => {
  const manager = await pushManager();
  if (!manager) throw new PushUnavailableError();
  const existing = await manager.getSubscription();
  // One made for another key, such as before the server was set up anew, gets nothing
  if (existing && toBase64Url(existing.options.applicationServerKey) === publicKey) return existing;
  await existing?.unsubscribe();
  return manager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
};

const register = async (userId: string, publicKey: string, muted: PushGroup[]): Promise<PushDevice> => {
  const device = await registerPushDevice(await subscribe(publicKey), { label: deviceLabel(), muted });
  saveChoice({ userId, muted });
  return device;
};

/** Asks for permission, so it has to come from a click. */
export const turnOnPush = async (userId: string, publicKey: string, muted: PushGroup[] = []) => {
  if ((await Notification.requestPermission()) !== 'granted') throw new PushDeniedError();
  return register(userId, publicKey, muted);
};

export const changePush = (userId: string, publicKey: string, muted: PushGroup[]) => register(userId, publicKey, muted);

/** Turns them off here. The server is told while it still knows who is asking. */
export const turnOffPush = async () => {
  saveChoice(undefined);
  const subscription = await currentSubscription();
  if (!subscription) return;
  // Without the server, the browser's push service tells it with the next message
  await removePushDevice(subscription.endpoint).catch((error) => console.log('Could not remove this device', error));
  await subscription.unsubscribe();
};

/**
 * Keeps the browser and the server in step, when the app starts: a changed
 * password makes the server forget its devices, and a browser may drop a
 * subscription. Someone else's is ended.
 */
export const keepPush = async (userId: string, loadState: () => Promise<PushState> = getPushState) => {
  const choice = savedChoice();
  const subscription = await currentSubscription();
  if (!choice && !subscription) return;
  if (choice?.userId !== userId) {
    saveChoice(undefined);
    await subscription?.unsubscribe();
    return;
  }
  const state = await loadState();
  if (!state.enabled || Notification.permission !== 'granted') return;
  const known = subscription && state.devices.some((device) => device.endpoint === subscription.endpoint);
  if (!known || toBase64Url(subscription.options.applicationServerKey) !== state.publicKey) {
    await register(userId, state.publicKey, choice.muted);
  }
};
