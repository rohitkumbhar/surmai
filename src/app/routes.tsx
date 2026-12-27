/* This file is the route table rather than a component module, so the fast
   refresh rule about exporting only components does not apply. */
/* eslint-disable react-refresh/only-export-components */
import { lazy } from 'react';
import { createBrowserRouter } from 'react-router-dom';

import App from '@src/App.tsx';
import { SecureRoute } from '@src/auth/SecureRoute.tsx';
import { NotFound } from '@src/components/error/NotFound.tsx';
import { SignIn } from '@src/pages/SignIn/SignIn.tsx';
import { SignUp } from '@src/pages/SignUp/SignUp.tsx';
import { MyTrips } from '@src/pages/trips/MyTrips.tsx';
import { TripsContainer } from '@src/pages/trips/TripsContainer.tsx';

// Only the home page is in the first download: the others load when opened,
// and the service worker keeps them all for when there is no connection.
const ViewTrip = lazy(() => import('@src/pages/trips/ViewTrip.tsx').then((module) => ({ default: module.ViewTrip })));
const CreateNewTrip = lazy(() =>
  import('@src/pages/trips/CreateNewTrip.tsx').then((module) => ({ default: module.CreateNewTrip }))
);
const UserProfile = lazy(() =>
  import('@src/pages/UserProfile/UserProfile.tsx').then((module) => ({ default: module.UserProfile }))
);
const Settings = lazy(() => import('@src/pages/Settings/Settings.tsx'));
const AssistantTest = lazy(() => import('@src/pages/AssistantTest/AssistantTest.tsx'));
const ManageTravellerProfiles = lazy(() => import('@src/pages/TravellerProfiles/ManageTravellerProfiles.tsx'));
const TravelBoard = lazy(() => import('@src/pages/TravelBoard/TravelBoard.tsx'));
const Invitations = lazy(() => import('@src/pages/Invitations/Invitations.tsx'));

export const buildRouter = () => {
  return createBrowserRouter([
    {
      path: '/',
      element: (
        <SecureRoute>
          <App />
        </SecureRoute>
      ),
      children: [
        {
          path: '/',
          element: <MyTrips />,
        },
        {
          path: '/travel-board',
          element: <TravelBoard />,
        },
        {
          path: '/profile',
          element: <UserProfile />,
        },
        {
          path: '/travellers',
          element: <ManageTravellerProfiles />,
        },
        {
          path: '/invitations',
          element: <Invitations />,
        },
        {
          path: '/settings',
          element: <Settings />,
        },
        {
          path: '/settings/assistant-test',
          element: <AssistantTest />,
        },
        {
          path: '/trips',
          element: <TripsContainer />,
          children: [
            { path: '', element: <MyTrips /> },
            { path: '/trips/create', element: <CreateNewTrip /> },
            { path: ':tripId', element: <ViewTrip /> },
          ],
        },
        { path: '*', element: <NotFound /> },
      ],
    },
    {
      path: '/login',
      element: <SignIn />,
    },
    {
      path: '/register',
      element: <SignUp />,
    },
  ]);
};
