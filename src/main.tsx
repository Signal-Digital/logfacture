import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import './ui/styles.css';
import './ui/ds/ds.css';
import { Root } from './ui/Root';

// Fenêtre publique de présentation : simple afficheur, sans base de données ni tâches de fond.
const PublicWindow = React.lazy(async () => ({ default: (await import('./ui/pages/v2/present/PublicWindow')).PublicWindow }));
const isPublicWindow = location.hash.startsWith('#/presentation-publique');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isPublicWindow ? <React.Suspense fallback={null}><PublicWindow /></React.Suspense> : <Root />}
  </React.StrictMode>,
);
