import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AdminApp } from './AdminApp';
import { purgeLegacyBrowserData } from '../services/mockStorageService';
import '../index.css';

// Borra datos sensibles que versiones anteriores dejaron en el navegador
purgeLegacyBrowserData();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AdminApp />
  </StrictMode>,
);
