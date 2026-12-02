import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppProvider } from './store';
import Layout from './components/Layout';
import Auth from './pages/Auth';
import Feed from './pages/Feed';
import Shorts from './pages/Shorts';
import Videos from './pages/Videos';
import Watch from './pages/Watch';
import Profile from './pages/Profile';
import Channels from './pages/Channels';
import Chats from './pages/Chats';
import Search from './pages/Search';
import Notifications from './pages/Notifications';
import Studio from './pages/Studio';
import Rewards from './pages/Rewards';
import Ads from './pages/Ads';
import Settings from './pages/Settings';
import OwnerPanel from './pages/OwnerPanel';

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/auth" element={<Auth />} />
          <Route element={<Layout />}>
            <Route path="/" element={<Feed />} />
            <Route path="/shorts" element={<Shorts />} />
            <Route path="/videos" element={<Videos />} />
            <Route path="/news" element={<Navigate to="/?tab=news" replace />} />
            <Route path="/watch/:id" element={<Watch />} />
            <Route path="/u/:username" element={<Profile />} />
            <Route path="/channels" element={<Channels />} />
            <Route path="/channels/:id" element={<Channels />} />
            <Route path="/chats" element={<Chats />} />
            <Route path="/search" element={<Search />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/studio" element={<Studio />} />
            <Route path="/rewards" element={<Rewards />} />
            <Route path="/ads" element={<Ads />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/owner" element={<OwnerPanel />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
