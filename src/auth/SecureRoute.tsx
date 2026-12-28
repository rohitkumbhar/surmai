import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { useSurmaiContext } from '@src/app/useSurmaiContext.ts';
import { AuthContext } from '@src/auth/AuthContext';
import { authRefresh, currentUser, endSession, isSessionRejected, watchUserChanges } from '@src/lib/api';
import { checkServer } from '@src/lib/offline/connectivity.ts';

import type { User } from '@src/types/auth.ts';

export const SecureRoute = ({ children }: { children: React.ReactNode }) => {
  const [user, setCurrentUser] = useState<User>();
  const navigate = useNavigate();
  const location = useLocation();
  const { offline } = useSurmaiContext();
  const [renderCount, setRenderCount] = useState<number>(0);

  useEffect(() => {
    //Auth Refresh is a POST call and not cached by the service worker, so we need to
    // check if we are offline
    if (!offline && location.pathname !== '/login' && location.pathname !== '/register') {
      authRefresh().catch((error) => {
        // An unreachable server says nothing about the session
        if (isSessionRejected(error)) {
          // Opens the sign-in page, see onUserGone in main.tsx
          endSession();
        } else {
          // The only request that notices a dead server once the session has expired
          void checkServer();
        }
      });
    }
  }, [location, offline]);

  useEffect(() => {
    currentUser()
      .then((resolvedUser) => {
        setCurrentUser(resolvedUser);
        watchUserChanges((changedUser) => {
          setCurrentUser(changedUser);
        });
      })
      .catch(() => {
        navigate('/login');
      });
  }, [navigate]);

  const reloadUser = (authRefreshRequired: boolean = true) => {
    if (authRefreshRequired) {
      authRefresh()
        .then((result) => {
          setCurrentUser(result.record as User);
          setRenderCount(renderCount + 1);
        })
        .catch((error) => {
          if (isSessionRejected(error)) {
            endSession();
          }
        });
    } else {
      setRenderCount(renderCount + 1);
    }
  };

  const value = {
    user,
    reloadUser,
    renderCount,
  };
  return user ? <AuthContext.Provider value={value}>{children}</AuthContext.Provider> : null;
};
