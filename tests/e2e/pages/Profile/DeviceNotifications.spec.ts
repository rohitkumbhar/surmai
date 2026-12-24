import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';

import { unique } from '@tests/e2e/fixtures/api';
import { expect, test } from '@tests/e2e/fixtures/test';

import type { APIRequestContext, Page } from '@playwright/test';

const pushService = `${process.env.MOCK_SERVICES_URL || 'http://127.0.0.1:8099'}/push`;

/**
 * A browser with a push service. Test browsers have none, so its part in the
 * page is replaced; the keys are real, and messages are decrypted with them.
 */
const usePushService = async (page: Page, id: string) => {
  const keys = createECDH('prime256v1');
  const publicKey = keys.generateKeys();
  const secret = randomBytes(16);

  await page.context().grantPermissions(['notifications']);
  await page.addInitScript(
    ({ endpoint, p256dh, auth }) => {
      type Kept = { key: string };
      const kept = () => JSON.parse(localStorage.getItem('fake-subscription') || 'null') as Kept | null;
      const subscription = (key: string) => ({
        endpoint,
        options: { applicationServerKey: Uint8Array.from(atob(key), (character) => character.charCodeAt(0)).buffer },
        toJSON: () => ({ endpoint, keys: { p256dh, auth } }),
        unsubscribe: async () => {
          localStorage.removeItem('fake-subscription');
          return true;
        },
      });
      PushManager.prototype.getSubscription = async () => {
        const saved = kept();
        return saved && (subscription(saved.key) as unknown as PushSubscription);
      };
      PushManager.prototype.subscribe = async (options) => {
        const key = String(options!.applicationServerKey).replace(/-/g, '+').replace(/_/g, '/');
        localStorage.setItem('fake-subscription', JSON.stringify({ key }));
        return subscription(key) as unknown as PushSubscription;
      };
    },
    { endpoint: `${pushService}/${id}`, p256dh: publicKey.toString('base64url'), auth: secret.toString('base64url') }
  );

  const decrypt = (message: string) => {
    const body = Buffer.from(message, 'base64');
    const [salt, server, sealed] = [body.subarray(0, 16), body.subarray(21, 86), body.subarray(86)];
    const info = Buffer.concat([Buffer.from('WebPush: info\0'), publicKey, server]);
    const input = Buffer.from(hkdfSync('sha256', keys.computeSecret(server), secret, info, 32));
    const derive = (name: string, length: number) =>
      Buffer.from(hkdfSync('sha256', input, salt, `Content-Encoding: ${name}\0`, length));
    const decipher = createDecipheriv('aes-128-gcm', derive('aes128gcm', 16), derive('nonce', 12));
    decipher.setAuthTag(sealed.subarray(-16));
    const plain = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
    return plain.subarray(0, -1).toString();
  };

  /** What the server has sent to this browser, without the announcements other tests make to everyone. */
  return async (request: APIRequestContext) => {
    const messages = (await (await request.get(`${pushService}/${id}`)).json()) as string[];
    return messages.map(decrypt).filter((message) => JSON.parse(message).kind !== 'announcement');
  };
};

const deviceSwitch = (page: Page) => page.getByRole('switch', { name: 'Notifications on this device' });

/** It flips once the browser and the server have agreed, not when it is clicked. */
const turn = async (page: Page, to: 'on' | 'off') => {
  // The switch is drawn by its label, over the input
  await deviceSwitch(page).click({ force: true });
  await expect(deviceSwitch(page)).toBeChecked({ checked: to === 'on' });
};

const openNotifications = async (page: Page) => {
  await page.goto('/profile#notifications');
  // The service worker, which shows notifications, starts with the first page
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect(deviceSwitch(page)).toBeEnabled();
};

test.describe('Notifications on this device', () => {
  test('sends an invitation to the phone, and its answer back', async ({
    page,
    context,
    request,
    user,
    createUser,
    createTrip,
    signIn,
    apiAs,
  }) => {
    const trip = await createTrip({ name: 'Lisbon in spring' });
    const guest = await createUser('guest');
    const received = await usePushService(page, unique());

    await signIn(page, guest);
    await openNotifications(page);
    await turn(page, 'on');
    await expect(page.getByRole('checkbox', { name: 'Invitations and answers to them' })).toBeChecked();

    await page.getByRole('button', { name: 'Send a test' }).click();
    await expect.poll(async () => (await received(request)).length).toBe(1);

    await apiAs(user).inviteCollaborator(trip.id, guest.email);
    await expect.poll(async () => (await received(request)).length).toBe(2);
    const [, invitation] = await received(request);
    expect(JSON.parse(invitation)).toMatchObject({
      kind: 'invitation',
      title: 'Test User invited you to a trip',
      body: 'Lisbon in spring',
      url: '/invitations',
    });

    // Hand it to the real service worker, as the push service would
    const devtools = await context.newCDPSession(page);
    const registration = new Promise<string>((resolve) =>
      devtools.on('ServiceWorker.workerRegistrationUpdated', ({ registrations }) => {
        const [found] = registrations.filter((each) => !each.isDeleted);
        if (found) resolve(found.registrationId);
      })
    );
    await devtools.send('ServiceWorker.enable');
    await devtools.send('ServiceWorker.deliverPushMessage', {
      origin: new URL(page.url()).origin,
      registrationId: await registration,
      data: invitation,
    });
    await expect
      .poll(() =>
        page.evaluate(async () => {
          const shown = await (await navigator.serviceWorker.ready).getNotifications();
          return shown.map(({ title, body, data }) => ({ title, body, page: new URL(data.url).pathname }));
        })
      )
      .toEqual([{ title: 'Test User invited you to a trip', body: 'Lisbon in spring', page: '/invitations' }]);

    // The app that is open hears about it as well, and has it in its list
    await page.getByRole('button', { name: /invited you to a trip/ }).click();
    await page.getByRole('link', { name: 'See invitations' }).click();
    await page.getByRole('button', { name: 'Accept' }).click();
    await expect(page.getByText('You do not have any pending invitations.')).toBeVisible();

    const { items } = await apiAs(user).listRecords('notifications', { filter: 'kind="invitation_accepted"' });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ subject: 'guest joined Lisbon in spring', link: `/trips/${trip.id}` });
  });

  test('only sends what the device asked for, and nothing once it is off or signed out', async ({
    page,
    request,
    user,
    createUser,
    createTrip,
    signIn,
    apiAs,
  }) => {
    const guest = await createUser('guest');
    const received = await usePushService(page, unique());
    const invite = async () => apiAs(user).inviteCollaborator((await createTrip()).id, guest.email);
    const devices = async () =>
      (
        (await (await request.get('/api/surmai/push', { headers: { Authorization: guest.token } })).json()) as {
          devices: { muted: string[] }[];
        }
      ).devices;

    await signIn(page, guest);
    await openNotifications(page);
    await turn(page, 'on');
    await page.getByRole('checkbox', { name: 'Invitations and answers to them' }).uncheck();
    await expect.poll(devices).toMatchObject([{ muted: ['invitations'] }]);
    await page.reload();
    await expect(page.getByRole('checkbox', { name: 'Invitations and answers to them' })).not.toBeChecked();
    await invite();

    await page.getByRole('checkbox', { name: 'Invitations and answers to them' }).check();
    await expect.poll(devices).toMatchObject([{ muted: [] }]);
    await invite();
    await expect.poll(async () => (await received(request)).length).toBe(1);

    await turn(page, 'off');
    await expect.poll(devices).toEqual([]);

    await turn(page, 'on');
    await expect.poll(async () => (await devices()).length).toBe(1);
    await page.getByRole('button', { name: 'Logout' }).click();
    await expect.poll(devices).toEqual([]);
    await invite();
    expect(await received(request)).toHaveLength(1);
  });
});
