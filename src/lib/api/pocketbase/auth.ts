import { pb, pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { User } from '@src/types/auth.ts';
import type { ClientResponseError } from 'pocketbase';

export const authWithUsernameAndPassword = async ({ email, password }: { email: string; password: string }) => {
  return pbAdmin
    .collection('_superusers')
    .authWithPassword(email, password)
    .then(async () => {
      const result = await pbAdmin.send('/impersonate', {
        method: 'POST',
        body: { email: email },
      });
      pb.authStore.save(result.token, result.record);
      return result.record;
    })
    .catch(async () => {
      const result = await pb.collection('users').authWithPassword(email, password);
      return result.record;
    });
};

export const currentUser = async () => {
  return new Promise<User>((resolve, reject) => {
    if (pb.authStore.isValid) {
      resolve(pb.authStore.record as User);
    } else {
      reject('No logged in user');
    }
  });
};

export const logoutCurrentUser = async () => {
  pb.authStore.clear();
  pbAdmin.authStore.clear();
  // Responses saved by the service worker would otherwise outlive the session
  await globalThis.caches?.delete('surmai-cache');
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

  pb.collection('users').subscribe(
    pb.authStore.record.id,
    function (e) {
      callback(e.record as User);
    },
    {
      /* other options like expand, custom headers, etc. */
    }
  );
};
