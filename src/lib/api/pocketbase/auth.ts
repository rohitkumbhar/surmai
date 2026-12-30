import { pb, pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';
import { clearSavedData } from '@src/lib/offline/savedData.ts';
import { turnOffPush } from '@src/lib/pushDevice.ts';

import type { User } from '@src/types/auth.ts';
import type { ClientResponseError } from 'pocketbase';

// signs an administrator, already signed in as one, in to the user account with that email
export const signInAsUser = async (email: string) => {
  const result = await pbAdmin.send('/impersonate', {
    method: 'POST',
    body: { email: email },
  });
  pb.authStore.save(result.token, result.record);
  return result.record;
};

export const requestEmailVerification = (email: string) => {
  return pb.collection('users').requestVerification(email);
};

export const signInAsAdministrator = async ({ email, password }: { email: string; password: string }) => {
  await pbAdmin.collection('_superusers').authWithPassword(email, password);
  return signInAsUser(email);
};

export const authWithUsernameAndPassword = async (credentials: { email: string; password: string }) => {
  return signInAsAdministrator(credentials).catch(async () => {
    const result = await pb.collection('users').authWithPassword(credentials.email, credentials.password);
    return result.record;
  });
};

export const currentUser = async () => {
  return new Promise<User>((resolve, reject) => {
    // An expired token still identifies the user, so that saved trips can be
    // read without a server. The server rejects it once it can be reached.
    if (pb.authStore.token && pb.authStore.record) {
      resolve(pb.authStore.record as User);
    } else {
      reject('No logged in user');
    }
  });
};

export const logoutCurrentUser = async () => {
  // Whoever signs in next must not get this user's notifications. The server
  // may be out of reach, which must not keep anyone from signing out.
  const outOfTime = new Promise((resolve) => setTimeout(resolve, 3000));
  await Promise.race([turnOffPush().catch(() => {}), outOfTime]);
  // Saved trips must not outlive the session
  await clearSavedData();
  pb.authStore.clear();
  pbAdmin.authStore.clear();
};

/** Forgets a session the server refused. Saved trips stay for the next sign-in. */
export const endSession = () => {
  pbAdmin.authStore.clear();
  pb.authStore.clear();
};

/**
 * Calls back when the user this page was used by is signed out, or someone else
 * is signed in, here or in another tab. What the page has loaded is theirs.
 */
export const onUserGone = (callback: (next?: string) => void) => {
  let current = pb.authStore.record?.id;
  return pb.authStore.onChange((_token, record) => {
    const previous = current;
    current = record?.id;
    if (previous && previous !== current) callback(current);
  });
};

/** True when the server answered and refused the session. */
export const isSessionRejected = (error: unknown) => {
  const status = (error as ClientResponseError | undefined)?.status;
  return status === 401 || status === 403 || status === 404;
};

export const createUserWithPassword = async ({
  invitationCode,
  email,
  name,
  password,
  passwordConfirm,
}: {
  invitationCode: string | null;
  email: string;
  name: string;
  password: string;
  passwordConfirm: string;
}) => {
  const data = {
    email: email,
    emailVisibility: true,
    password: password,
    passwordConfirm: passwordConfirm,
    name: name,
  };

  if (invitationCode) {
    return new Promise<User>((resolve, reject) => {
      pb.send(`/api/surmai/create-user`, {
        method: 'POST',
        body: {
          ...data,
          invitationCode,
        },
      })
        .then((record) => {
          resolve(record as unknown as User);
        })
        .catch((err: ClientResponseError) => {
          const messages = [err.message];
          Object.entries(err.data || {}).forEach(([, val]) => {
            if (val.message) {
              messages.push(val.message);
            }
          });
          reject(messages.join('.'));
        });
    });
  } else {
    return new Promise<User>((resolve, reject) => {
      pb.collection('users')
        .create(data)
        .then((record) => {
          resolve(record as unknown as User);
        })
        .catch((err: ClientResponseError) => {
          const messages = [err.message];
          Object.entries(err.data || {}).forEach(([, val]) => {
            if (val.message) {
              messages.push(val.message);
            }
          });
          reject(messages.join('.'));
        });
    });
  }
};

export const isAdmin = () => {
  return pbAdmin.authStore.isSuperuser && pbAdmin.authStore.isValid;
};

export const getUserByEmail = (email: string) => {
  return pb.collection('users').getFirstListItem(`email="${email}"`);
};

export const listAllUsers = (page: number): Promise<{ items: User[]; totalItems: number; totalPages: number }> => {
  return pbAdmin.collection<User>('users').getList(page, 25, { sort: 'name' });
};

export const authRefresh = () => {
  return pb.collection('users').authRefresh();
};

export const adminAuthRefresh = () => {
  return pbAdmin.collection('_superusers').authRefresh();
};

export const updateUserAvatar = (userId: string, file: File | Blob) => {
  const formData = new FormData();
  formData.append('avatar', file);
  return pb.collection('users').update(userId, formData);
};

export const listAuthMethods = () => {
  return pb.collection('users').listAuthMethods();
};

export const startOAuthFlow = (name: string) => {
  return pb.collection('users').authWithOAuth2({
    provider: name,
    createData: {
      emailVisibility: true,
    },
  });
};

export const sendResetPasswordRequest = (email: string) => {
  return pb.collection('users').requestPasswordReset(email);
};

export const watchUserChanges = (callback: (user: User) => void) => {
  if (!pb.authStore.record?.id) {
    return;
  }

  const subscription = pb.collection('users').subscribe(
    pb.authStore.record.id,
    function (e) {
      callback(e.record as User);
    },
    {
      /* other options like expand, custom headers, etc. */
    }
  );
  subscription?.catch?.((error) => console.log('Could not watch for user changes', error));
};
