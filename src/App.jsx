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
import Messages from './pages/Messages';
import Search from './pages/Search';
import Notifications from './pages/Notifications';
import Studio from './pages/Studio';
import Rewards from './pages/Rewards';
import Ads from './pages/Ads';
import Settings from './pages/Settings';
import NetworkControl from './pages/NetworkControl';
import OwnerPanel from './pages/OwnerPanel';
import OwnerCenter from './pages/OwnerCenter';
import Rules from './pages/Rules';
import Streams from './pages/Streams';
import Stream from './pages/Stream';
import StreamApply from './pages/StreamApply';
import StreamWatch from './pages/StreamWatch';
import StreamStudio from './pages/StreamStudio';
import MyStreams from './pages/MyStreams';
import Reports from './pages/Reports';
import History from './pages/History';
import AnnouncementBanner from './components/AnnouncementBanner';
import './theme-color.css';

export default function App() {
  return (
    <AppProvider>
      <BrowserRouter>
        <AnnouncementBanner />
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
            <Route path="/messages" element={<Messages />} />
            <Route path="/search" element={<Search />} />
            <Route path="/notifications" element={<Notifications />} />
            <Route path="/studio" element={<Studio />} />
            <Route path="/rewards" element={<Rewards />} />
            <Route path="/ads" element={<Ads />} />
            <Route path="/settings" element={<Settings />} />
            <Route path="/network" element={<NetworkControl />} />
            <Route path="/owner" element={<OwnerPanel />} />
            <Route path="/owner-center" element={<OwnerCenter />} />
            <Route path="/rules" element={<Rules />} />
            <Route path="/stream" element={<Stream />} />
            <Route path="/streams" element={<Streams />} />
            <Route path="/streams/apply" element={<StreamApply />} />
            <Route path="/streams/:id" element={<StreamWatch />} />
            <Route path="/streams/:id/studio" element={<StreamStudio />} />
            <Route path="/my-streams" element={<MyStreams />} />
            <Route path="/reports" element={<Reports />} />
            <Route path="/history" element={<History />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AppProvider>
  );
}
