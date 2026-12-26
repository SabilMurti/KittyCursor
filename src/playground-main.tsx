import React from 'react';
import ReactDOM from 'react-dom/client';
import { PlaygroundApp } from './components/PlaygroundApp';
import './styles.css';
import './playground.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <PlaygroundApp />
  </React.StrictMode>
);
