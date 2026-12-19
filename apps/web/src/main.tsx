import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createHashRouter, RouterProvider } from 'react-router';
import { routes } from './app/routes.tsx';
import { watchSession } from './features/account/accountStore.ts';
import { watchFriends } from './features/friends/friendsStore.ts';
import { watchLobby } from './features/online/lobbyStore.ts';
import '@fontsource/young-serif/400.css';
import '@fontsource-variable/hanken-grotesk/wght.css';
import './styles/global.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root element');

watchSession();
watchLobby();
watchFriends();

createRoot(root).render(
  <StrictMode>
    <RouterProvider router={createHashRouter(routes)} />
  </StrictMode>,
);
