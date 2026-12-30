import { signInAsUser } from '@src/lib/api/pocketbase/auth.ts';
import { pb, pbAdmin } from '@src/lib/api/pocketbase/pocketbase.ts';

import type { OAuthSettingsFormType, UserModel, WhoCanSignUp } from '@src/types/auth.ts';
import type { SmtpSettings } from '@src/types/settings.ts';

export const getSmtpSettings = async (): Promise<SmtpSettings | undefined> => {
  const settings = await pbAdmin.settings.getAll();
  return {
    senderName: settings.meta.senderName,
    senderAddress: settings.meta.senderAddress,
    applicationUrl: settings.meta.appURL,
    ...settings.smtp,
  } as SmtpSettings;
};

export const updateSmtpSettings = async (settings: SmtpSettings) => {
  const { senderName, senderAddress, applicationUrl, ...smtpSettings } = settings;

  const payload = {
    meta: {
      senderName: senderName,
      senderAddress: senderAddress,
      appURL: applicationUrl,
    },
    smtp: { ...smtpSettings },
  };
  const settings_2 = await pbAdmin.settings.update(payload);
  return settings_2.smtp as SmtpSettings;
};

export const sendTestEmail = () => {
  const email = pbAdmin.authStore.record?.email;
  return pbAdmin.settings.testEmail('_superusers', email, 'verification');
};

export const getUsersMetadata = (): Promise<UserModel> => {
  return pbAdmin.collections.getOne('users');
};

export const updateUser = (userId: string, data: object) => {
  return pb.collection('users').update(userId, data);
};

export const updateUserAdminAction = (userId: string, data: object) => {
  return pbAdmin.collection('users').update(userId, data);
};

export const deleteUserAdminAction = (userId: string) => {
  return pbAdmin.collection('users').delete(userId);
};

export const updateAdminUser = (data: object) => {
  if (pbAdmin?.authStore?.record?.id) {
    return pbAdmin.collection('_superusers').update(pbAdmin.authStore.record.id, data);
  } else {
    throw Error('Not an admin');
  }
};

const signupRules = {
  administrators: null,
  sso: '@request.context = "oauth2"',
  public: '@request.context != "oauth2"',
  everyone: '',
};

export const whoCanSignUp = ({ createRule = null, oauth2 }: UserModel): WhoCanSignUp => {
  // Without SSO, letting in everyone leaves only the form
  if (createRule === '' && !(oauth2?.enabled && oauth2.providers?.length)) {
    return 'public';
  }
  const known = Object.entries(signupRules).find(([, rule]) => rule === createRule);
  return known ? (known[0] as WhoCanSignUp) : 'custom';
};

export const setWhoCanSignUp = (who: keyof typeof signupRules) => {
  return pbAdmin.collections.update('users', { createRule: signupRules[who] });
};

export const setEmailVerificationRequired = async (required: boolean) => {
  await pbAdmin.send('/api/surmai/settings/email-verification', { method: 'POST', body: { required } });

  // changing who may sign in ends every user session, including the administrator's
  const email = pb.authStore.record?.email;
  if (email) {
    await signInAsUser(email);
  }
};

export const disablePasswordAuth = () => {
  return pbAdmin.collections.update('users', {
    passwordAuth: { enabled: false },
  });
};

export const enablePasswordAuth = () => {
  return pbAdmin.collections.update('users', {
    passwordAuth: { enabled: true },
  });
};

export const disableOAuth2Provider = () => {
  return pbAdmin.collections.update('users', {
    oauth2: {
      enabled: false,
    },
  });
};

export const setOAuth2Provider = (provider: OAuthSettingsFormType) => {
  if (provider.enabled) {
    return pbAdmin.collections.update('users', {
      oauth2: {
        enabled: provider.enabled,
        providers: [
          {
            name: provider.name,
            displayName: provider.displayName,
            clientId: provider.clientId,
            clientSecret: provider.clientSecret,
            authURL: provider.authURL,
            tokenURL: provider.tokenURL,
            userInfoURL: provider.userInfoURL,
          },
        ],
      },
    });
  } else {
    return pbAdmin.collections.update('users', {
      oauth2: {
        enabled: provider.enabled,
      },
    });
  }
};

export const sendUserAccountInvitation = (email: string, message: string) => {
  return pbAdmin.send('/api/surmai/settings/invite-user', {
    method: 'POST',
    body: { email: email, message: message },
  });
};

export const getSettingsForKey = <T>(key: string): Promise<T> => {
  return pbAdmin
    .collection('surmai_settings')
    .getOne(key)
    .then((settings) => {
      return settings.value;
    })
    .catch(() => {
      return Promise.resolve();
    });
};

export const setSettingsForKey = (key: string, value: any) => {
  return pbAdmin.collection('surmai_settings').update(key, {
    value,
  });
};
