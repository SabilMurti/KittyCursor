import React from 'react';
import ReactDOM from 'react-dom/client';
import { DesktopCatOverlay } from './components/DesktopCatOverlay';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <DesktopCatOverlay />
  </React.StrictMode>
);
