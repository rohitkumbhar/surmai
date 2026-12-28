import { beforeEach, describe, expect, it, vi } from 'vitest';

// The test environment has no storage, and the clients look for it when they are made
vi.hoisted(() => {
  const stored = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => void stored.set(key, value),
    removeItem: (key: string) => void stored.delete(key),
  });
});

const { endSession, onUserGone } = await import('@src/lib/api/pocketbase/auth');
const { pb, pbAdmin } = await import('@src/lib/api/pocketbase/pocketbase');

const signIn = (id: string, token = `token-${id}`) =>
  pb.authStore.save(token, { id, collectionName: 'users' } as never);

/** What another tab does to the session of this one. */
const fromAnotherTab = (value: string | null) => {
  if (value === null) localStorage.removeItem('pb_user');
  else localStorage.setItem('pb_user', value);
  window.dispatchEvent(new StorageEvent('storage', { key: 'pb_user' }));
};

beforeEach(() => {
  pb.authStore.clear();
  pbAdmin.authStore.clear();
});

describe('endSession', () => {
  it('forgets the administrator as well', () => {
    signIn('alice');
    pbAdmin.authStore.save('admin-token', { id: 'admin', collectionName: '_superusers' } as never);

    endSession();

    expect(pb.authStore.token).toBe('');
    expect(pbAdmin.authStore.token).toBe('');
  });
});

describe('onUserGone', () => {
  it('leaves a page alone while the same user stays', () => {
    const gone = vi.fn();
    const stop = onUserGone(gone);

    signIn('alice');
    signIn('alice', 'a-renewed-token');

    expect(gone).not.toHaveBeenCalled();
    stop();
  });

  it('says when the session ends, after the administrator is forgotten', () => {
    signIn('alice');
    pbAdmin.authStore.save('admin-token', { id: 'admin' } as never);
    const adminTokens: string[] = [];
    const gone = vi.fn(() => void adminTokens.push(pbAdmin.authStore.token));
    const stop = onUserGone(gone);

    endSession();

    expect(gone).toHaveBeenCalledExactlyOnceWith(undefined);
    expect(adminTokens).toEqual(['']);
    stop();
  });

  it('notices another tab signing out, or signing someone else in', () => {
    signIn('alice');
    const gone = vi.fn();
    const stop = onUserGone(gone);

    fromAnotherTab(JSON.stringify({ token: 'b', record: { id: 'bob' } }));
    expect(gone).toHaveBeenLastCalledWith('bob');
    fromAnotherTab(null);
    expect(gone).toHaveBeenLastCalledWith(undefined);
    expect(gone).toHaveBeenCalledTimes(2);
    stop();
  });
});
