import { Navigate } from 'react-router-dom';

import { NotFound } from '@src/components/error/NotFound.tsx';
import { ServerError } from '@src/components/error/ServerError.tsx';

import type { FallbackProps } from 'react-error-boundary';

/** Shown in place of a page that failed, until the next navigation (see App). */
export function Error({ error }: FallbackProps) {
  // @ts-expect-error it exists on ClientResponseError
  const status = error?.status ?? -1;

  if (status === 404) {
    return <NotFound />;
  }
  if (status === 401) {
    return <Navigate to="/login" replace />;
  }
  return <ServerError />;
}
