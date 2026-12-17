import 'react-dom/client';
import { ViteReactSSG } from 'vite-react-ssg';
import { routes, STATIC_PRERENDER_ROUTES } from './App.tsx';
// Inter is self-hosted: no third-party font request, faster first paint.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import './index.css';
import { registerServiceWorker } from './utils/sharedFile';

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    const reloadKey = 'ajn_vite_preload_reload';
    if (!sessionStorage.getItem(reloadKey)) {
      sessionStorage.setItem(reloadKey, '1');
      window.location.reload();
    }
  });
  registerServiceWorker();
}

export const createRoot = ViteReactSSG({
  routes,
  basename: import.meta.env.BASE_URL,
});

export function includedRoutes(): string[] {
  return [...STATIC_PRERENDER_ROUTES, '/404'];
}
