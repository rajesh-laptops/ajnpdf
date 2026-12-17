import tailwindcss from '@tailwindcss/vite';
import { SIZE_PAGES } from './src/data/sizePages.ts';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import type {} from 'vite-react-ssg';
import { BLOG_POSTS } from './src/data/blogPosts.ts';
import { TOOLS_LIST } from './src/config/site.ts';

const ROOT_DIR = import.meta.dirname;

type ManifestChunk = { file: string; imports?: string[]; dynamicImports?: string[]; isEntry?: boolean };
let manifestCache: Record<string, ManifestChunk> | null = null;

/**
 * vite-react-ssg preloads every chunk reachable through dynamic imports, so a
 * tool page would preload the PDF engine, OCR, fonts and Office editors before
 * the visitor has done anything. Keep only what the page needs to render: the
 * route's chunks and their static imports. Heavy engines still load on demand.
 */
function pruneModulePreloads(html: string): string {
  if (!manifestCache) {
    const file = path.resolve(ROOT_DIR, 'dist/.vite/manifest.json');
    if (!fs.existsSync(file)) return html;
    manifestCache = JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, ManifestChunk>;
  }
  const manifest = manifestCache;
  const keyByFile = new Map(Object.entries(manifest).map(([key, chunk]) => [chunk.file, key]));
  const linkRegex = /<link rel="modulepreload"[^>]*href="\/([^"]+)"[^>]*>\s*/g;
  const preloaded = [...html.matchAll(linkRegex)].map((match) => keyByFile.get(match[1])).filter((key): key is string => Boolean(key));
  // Editor fonts are fetched only when a font is actually used, never up front.
  html = html.replace(/<link rel="preload" as="font"[^>]*>\s*/g, '');
  if (!preloaded.length) return html;
  const preloadedSet = new Set(preloaded);
  const dynamicTargets = new Set<string>();
  for (const key of preloadedSet) for (const target of manifest[key]?.dynamicImports ?? []) dynamicTargets.add(target);
  const allowed = new Set<string>();
  const visit = (key: string) => {
    if (allowed.has(key)) return;
    allowed.add(key);
    for (const next of manifest[key]?.imports ?? []) visit(next);
  };
  for (const key of preloaded) if (!dynamicTargets.has(key)) visit(key);
  return html.replace(linkRegex, (whole, file: string) => {
    const key = keyByFile.get(file);
    return !key || allowed.has(key) ? whole : '';
  });
}

const PRERENDER_ROUTES = [
  '/',
  '/tools',
  ...TOOLS_LIST.map((tool) => tool.path),
  ...SIZE_PAGES.map((page) => page.path),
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
  '/404',
];

export default defineConfig(() => {
  return {
    // Tailwind runs as a Vite plugin; an empty inline PostCSS config stops Vite
    // from picking up a stray postcss.config.* in a parent folder.
    css: { postcss: { plugins: [] } },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(ROOT_DIR, 'dist');
          const srcAssets = path.resolve(ROOT_DIR, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    ssgOptions: {
      script: 'defer',
      dirStyle: 'nested',
      beastiesOptions: false,
      includedRoutes() {
        return PRERENDER_ROUTES;
      },
      onBeforePageRender(_route, indexHTML) {
        // Strip default static title, description, and OG/Twitter tags from the template
        // before Helmet injects the route-specific tags so there are zero duplicate tags in <head>.
        return indexHTML
          .replace(/<title>[\s\S]*?<\/title>\s*/i, '')
          .replace(/<meta\s+name="description"[\s\S]*?\/>\s*/i, '')
          .replace(/<meta\s+property="og:[^"]+"[\s\S]*?\/>\s*/gi, '')
          .replace(/<meta\s+name="twitter:[^"]+"[\s\S]*?\/>\s*/gi, '');
      },
      onPageRendered(_route, html) {
        // React 19 renderToString hoists <title>, <meta>, <link>, and <script async>
        // to the start of #root. Move them into <head> so crawlers and AdSense see them in <head>.
        const rootStartRegex =
          /(<div id="root"[^>]*>)((?:<title>[\s\S]*?<\/title>|<meta\b[^>]*>|<link\b[^>]*>|<script\b[^>]*\basync\b[^>]*>[\s\S]*?<\/script>)+)/i;
        html = pruneModulePreloads(html);
        const match = html.match(rootStartRegex);
        if (!match) {
          return html;
        }
        const hoistedTags = match[2];
        return html
          .replace(rootStartRegex, '$1')
          .replace('</head>', `    ${hoistedTags}\n  </head>`);
      },
      onFinished(outDir) {
        const rootDir = path.isAbsolute(outDir) ? outDir : path.resolve(ROOT_DIR, outDir);
        const nested404 = path.join(rootDir, '404', 'index.html');
        const flat404 = path.join(rootDir, '404.html');
        if (fs.existsSync(nested404)) {
          fs.copyFileSync(nested404, flat404);
        }
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(ROOT_DIR, '.'),
      },
    },
    optimizeDeps: {
      include: [
        'react',
        'react-dom',
        'react-dom/client',
        'react/jsx-runtime',
        'react/jsx-dev-runtime',
        'react-router-dom',
        'react-helmet-async',
        'vite-react-ssg',
        'lucide-react',
        'framer-motion',
        'file-saver',
        'jszip',
        'pdf-lib',
        'pdfjs-dist',
      ],
    },
    server: {
      allowedHosts: true,
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
