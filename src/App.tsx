import type { RouteRecord } from 'vite-react-ssg';
import { Layout } from './components/Layout';
import { BLOG_POSTS } from './data/blogPosts';
import { TOOLS_LIST, type ToolId } from './config/site';
import { SIZE_PAGES } from './data/sizePages';

import HomePage from './pages/HomePage';
import NotFoundPage from './pages/NotFoundPage';

/*
 * Every page except the home page loads as its own chunk, so visitors only
 * download the code for the tool they opened. Pre-rendering and hydration both
 * resolve these before rendering, so the HTML stays complete for search engines.
 */
type PageModule = Record<string, unknown>;
const page = (loader: () => Promise<PageModule>, exportName = 'default', props?: Record<string, unknown>) => ({
  lazy: async () => {
    const mod = await loader();
    const Component = mod[exportName] as React.ComponentType<Record<string, unknown>>;
    return { Component: props ? () => <Component {...props} /> : Component };
  },
});

const TOOL_PAGES: Record<ToolId, ReturnType<typeof page>> = {
  edit: page(() => import('./pages/EditPdfPage'), 'EditPdfPage'),
  sign: page(() => import('./pages/EditorToolPage'), 'SignPdfPage'),
  merge: page(() => import('./pages/MergePdfPage')),
  split: page(() => import('./pages/SplitPdfPage')),
  compress: page(() => import('./pages/CompressPdfPage')),
  organize: page(() => import('./pages/PageGridToolPage'), 'OrganizePdfPage'),
  rotate: page(() => import('./pages/PageGridToolPage'), 'RotatePdfPage'),
  watermark: page(() => import('./pages/WatermarkPdfPage')),
  'page-numbers': page(() => import('./pages/AddPageNumbersPage')),
  'jpg-to-pdf': page(() => import('./pages/JpgToPdfPage')),
  'pdf-to-jpg': page(() => import('./pages/PdfToJpgPage')),
  'text-to-pdf': page(() => import('./pages/TextToPdfPage')),
  'resize-image': page(() => import('./pages/ResizeImagePage')),
  'fill-form': page(() => import('./pages/FillFormPage')),
  scan: page(() => import('./pages/ScanToPdfPage')),
  protect: page(() => import('./pages/SecurityToolPage'), 'ProtectPdfPage'),
  unlock: page(() => import('./pages/SecurityToolPage'), 'UnlockPdfPage'),
  ocr: page(() => import('./pages/OcrPdfPage')),
  repair: page(() => import('./pages/RepairPdfPage')),
  crop: page(() => import('./pages/CropPdfPage')),
  compare: page(() => import('./pages/ComparePdfPage')),
};

export const STATIC_PRERENDER_ROUTES: string[] = [
  '/',
  '/tools',
  ...TOOLS_LIST.map((tool) => tool.path),
  ...SIZE_PAGES.map((p) => p.path),
  '/blog',
  ...BLOG_POSTS.map((post) => `/blog/${post.slug}`),
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms-of-service',
  '/disclaimer',
  '/cookie-policy',
  '/editorial-policy',
  '/sitemap',
];

export const routes: RouteRecord[] = [
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'tools', ...page(() => import('./pages/ToolsPage')) },
      ...TOOLS_LIST.map((tool) => ({ path: tool.path.slice(1), ...TOOL_PAGES[tool.id] })),
      ...SIZE_PAGES.map((p) => ({
        path: p.path.slice(1),
        ...(p.kind === 'compress'
          ? page(() => import('./pages/CompressPdfPage'), 'default', { sizePreset: { kb: p.kb, path: p.path, content: p.content } })
          : page(() => import('./pages/ResizeImagePage'), 'default', { preset: { kb: p.kb, path: p.path, content: p.content } })),
      })),
      { path: 'blog', ...page(() => import('./pages/BlogListPage')) },
      {
        path: 'blog/:slug',
        ...page(() => import('./pages/BlogPostPage')),
        getStaticPaths: () => BLOG_POSTS.map((post) => `blog/${post.slug}`),
      },
      { path: 'about', ...page(() => import('./pages/AboutPage')) },
      { path: 'contact', ...page(() => import('./pages/ContactPage')) },
      { path: 'privacy-policy', ...page(() => import('./pages/PrivacyPolicyPage')) },
      { path: 'terms-of-service', ...page(() => import('./pages/TermsPage')) },
      { path: 'disclaimer', ...page(() => import('./pages/DisclaimerPage')) },
      { path: 'cookie-policy', ...page(() => import('./pages/CookiePolicyPage')) },
      { path: 'editorial-policy', ...page(() => import('./pages/EditorialPolicyPage')) },
      { path: 'sitemap', ...page(() => import('./pages/HtmlSitemapPage')) },
      { path: '404', element: <NotFoundPage /> },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];
