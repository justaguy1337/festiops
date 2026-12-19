import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';

// Each page loads its own stylesheet; links between them are full page loads so the two never mix.
const Page = location.pathname.replace(/\/+$/, '') === '/demo'
  ? lazy(() => import('./dashboard/App'))
  : lazy(() => import('./landing/Landing'));

createRoot(document.getElementById('root')!).render(
  <StrictMode><Suspense fallback={null}><Page /></Suspense></StrictMode>,
);
