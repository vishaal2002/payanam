import { Analytics } from '@vercel/analytics/react';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { registerOfflineShell } from './lib/offline';
import './lib/theme';
import './index.css';

registerOfflineShell();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Reduced motion, app-wide: transforms and layout flights jump to their end, opacity still fades. */}
    <MotionConfig reducedMotion="user">
      <App />
    </MotionConfig>
    {/* Vercel Web Analytics: cookieless page views. Trip URLs carry places and coordinates, so the query is dropped. */}
    <Analytics beforeSend={(event) => ({ ...event, url: event.url.split('?')[0]! })} />
  </StrictMode>,
);
