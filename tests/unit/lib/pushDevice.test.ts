import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = {
  getPushState: vi.fn(),
  registerPushDevice: vi.fn(
    async (subscription: { endpoint: string }, { label, muted }: { label: string; muted: string[] }) => ({
      endpoint: subscription.endpoint,
      label,
      muted,
    })
  ),
  removePushDevice: vi.fn(async () => {}),
};
vi.mock('@src/lib/api/pocketbase/push.ts', () => api);

const { keepPush, pushSupport, PushDeniedError, turnOffPush, turnOnPush } = await import('@src/lib/pushDevice.ts');

const KEY = 'AQID'; // the bytes 1, 2, 3
const keyBytes = new Uint8Array([1, 2, 3]).buffer;

type FakeSubscription = {
  endpoint: string;
  options: { applicationServerKey: ArrayBuffer };
  unsubscribe: () => Promise<boolean>;
};
let subscription: FakeSubscription | null;
let made = 0;
const subscribe = (key = keyBytes): FakeSubscription => {
  const created: FakeSubscription = {
    endpoint: `https://push.example/${++made}`,
    options: { applicationServerKey: key },
    unsubscribe: async () => {
      if (subscription === created) subscription = null;
      return true;
    },
  };
  subscription = created;
  return created;
};

const setBrowser = ({ agent = 'Firefox on Linux', touch = 0, secure = true, push = true } = {}) => {
  vi.stubGlobal('isSecureContext', secure);
  const registration = {
    pushManager: { getSubscription: async () => subscription, subscribe: vi.fn(async () => subscribe()) },
  };
  vi.stubGlobal('navigator', {
    userAgent: agent,
    maxTouchPoints: touch,
    serviceWorker: { getRegistration: async () => registration },
  });
  vi.stubGlobal('Notification', { permission: 'granted', requestPermission: vi.fn(async () => 'granted') });
  if (push) vi.stubGlobal('PushManager', class {});
};

const state = (devices: string[] = [], enabled = true) => ({
  enabled,
  publicKey: enabled ? KEY : '',
  devices: devices.map((endpoint) => ({ endpoint, label: '', muted: [] })),
});

beforeEach(() => {
  const kept = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => kept.set(key, value),
    removeItem: (key: string) => kept.delete(key),
  });
  subscription = null;
  vi.clearAllMocks();
  setBrowser();
});
afterEach(() => vi.unstubAllGlobals());

describe('pushSupport', () => {
  it('tells what is in the way', () => {
    expect(pushSupport()).toBe('ready');
    setBrowser({ secure: false });
    expect(pushSupport()).toBe('insecure');
    vi.unstubAllGlobals();
    setBrowser({ agent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)', push: false });
    expect(pushSupport()).toBe('install');
    setBrowser({ agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', touch: 5, push: false });
    expect(pushSupport()).toBe('install');
    setBrowser({ agent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X)', push: false });
    expect(pushSupport()).toBe('unsupported');
  });
});

describe('turning notifications on and off', () => {
  it('registers this device, and removes it again', async () => {
    const device = await turnOnPush('ada', KEY);
    expect(device).toEqual({ endpoint: subscription!.endpoint, label: 'Firefox, Linux', muted: [] });

    const { endpoint } = subscription!;
    await turnOffPush();
    expect(api.removePushDevice).toHaveBeenCalledWith(endpoint);
    expect(subscription).toBeNull();
  });

  it('does nothing when the person says no', async () => {
    vi.mocked(Notification.requestPermission).mockResolvedValue('denied');
    await expect(turnOnPush('ada', KEY)).rejects.toBeInstanceOf(PushDeniedError);
    expect(subscription).toBeNull();
    expect(api.registerPushDevice).not.toHaveBeenCalled();
  });

  it('ends the subscription here even when the server cannot be told', async () => {
    await turnOnPush('ada', KEY);
    api.removePushDevice.mockRejectedValueOnce(new Error('offline'));
    await turnOffPush();
    expect(subscription).toBeNull();
  });

  it('replaces a subscription made for another server key', async () => {
    const old = subscribe(new Uint8Array([9]).buffer);
    await turnOnPush('ada', KEY);
    expect(subscription!.endpoint).not.toBe(old.endpoint);
  });
});

describe('keepPush', () => {
  it('asks the server nothing on a device without notifications', async () => {
    await keepPush('ada');
    expect(api.getPushState).not.toHaveBeenCalled();
  });

  it('ends what someone else turned on in this browser', async () => {
    await turnOnPush('ada', KEY);
    api.registerPushDevice.mockClear();
    await keepPush('bea');
    expect(subscription).toBeNull();
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    // and does not turn them on for Ada behind her back later
    await keepPush('ada');
    expect(subscription).toBeNull();
  });

  it('leaves a device alone that the server knows', async () => {
    await turnOnPush('ada', KEY);
    api.registerPushDevice.mockClear();
    api.getPushState.mockResolvedValue(state([subscription!.endpoint]));
    await keepPush('ada');
    expect(api.registerPushDevice).not.toHaveBeenCalled();
  });

  it('registers it again after the server forgot it, or the browser did, with the same choices', async () => {
    await turnOnPush('ada', KEY, ['imports']);
    api.getPushState.mockResolvedValue(state());
    await keepPush('ada');
    expect(api.registerPushDevice).toHaveBeenLastCalledWith(
      subscription,
      expect.objectContaining({ muted: ['imports'] })
    );

    subscription = null;
    api.registerPushDevice.mockClear();
    await keepPush('ada');
    expect(subscription).not.toBeNull();
    expect(api.registerPushDevice).toHaveBeenCalledTimes(1);
  });

  it('waits while the administrator has them turned off', async () => {
    await turnOnPush('ada', KEY);
    api.registerPushDevice.mockClear();
    api.getPushState.mockResolvedValue(state([], false));
    await keepPush('ada');
    expect(api.registerPushDevice).not.toHaveBeenCalled();
    expect(subscription).not.toBeNull();
  });
});
