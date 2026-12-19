import type { RouteObject } from 'react-router';
import { AccountPage } from '../features/account/AccountPage.tsx';
import { LoginPage, RecoverPage, RegisterPage } from '../features/account/SignInPages.tsx';
import { BotGamePage } from '../features/bot-game/BotGamePage.tsx';
import { FriendsPage } from '../features/friends/FriendsPage.tsx';
import { LocalGamePage } from '../features/local-game/LocalGamePage.tsx';
import { MenuPage } from '../features/menu/MenuPage.tsx';
import { OnlineGamePage } from '../features/online/OnlineGamePage.tsx';
import { OnlinePage } from '../features/online/OnlinePage.tsx';
import { ProfilePage } from '../features/profile/ProfilePage.tsx';
import { ReplayPage } from '../features/profile/ReplayPage.tsx';
import { SettingsPage } from '../features/settings/SettingsPage.tsx';
import { LessonPage } from '../features/tutorial/LessonPage.tsx';
import { TutorialPage } from '../features/tutorial/TutorialPage.tsx';
import { ErrorPage, NotFoundPage } from './ErrorPages.tsx';
import { Layout } from './Layout.tsx';

/** Later phases add their pages here. */
export const routes: RouteObject[] = [
  {
    element: <Layout />,
    errorElement: <ErrorPage />,
    children: [
      { path: '/', element: <MenuPage /> },
      { path: '/play/bot', element: <BotGamePage /> },
      { path: '/play/local', element: <LocalGamePage /> },
      { path: '/play/online', element: <OnlinePage /> },
      { path: '/game/:id', element: <OnlineGamePage /> },
      { path: '/friends', element: <FriendsPage /> },
      { path: '/tutorial', element: <TutorialPage /> },
      { path: '/tutorial/:id', element: <LessonPage /> },
      { path: '/profile', element: <ProfilePage /> },
      { path: '/player/:name', element: <ProfilePage /> },
      { path: '/replay/:id', element: <ReplayPage /> },
      { path: '/settings', element: <SettingsPage /> },
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
      { path: '/recover', element: <RecoverPage /> },
      { path: '/account', element: <AccountPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
