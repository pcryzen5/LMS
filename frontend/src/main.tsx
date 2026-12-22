import { RealtimeProvider } from '@neon/realtime-react';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './index.css';
import { realtimeClient } from './services/neonRealtime';

const appTree = realtimeClient ? (
  <RealtimeProvider client={realtimeClient}>
    <App />
  </RealtimeProvider>
) : (
  <App />
);

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>{appTree}</React.StrictMode>
);
