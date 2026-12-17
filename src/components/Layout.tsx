import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { AnimatePresence, LazyMotion, MotionConfig, domAnimation, m } from 'framer-motion';
import { Menu, X, ChevronDown } from 'lucide-react';
import { NAV_LINKS, SITE_CONFIG, TOOLS_LIST } from '../config/site';
import { CookieBanner } from './CookieBanner';
import { ErrorBoundary } from './ErrorBoundary';
import { ToolIcon } from './ToolIcon';
import { trackPageView } from '../utils/analytics';

type SocialKey = keyof typeof SITE_CONFIG.socialLinks;

const SOCIAL_LABELS: Record<SocialKey, string> = {
  instagram: 'AJN PDF on Instagram',
  youtube: 'AJN PDF on YouTube',
  facebook: 'AJN PDF on Facebook',
  linkedin: 'AJN PDF on LinkedIn',
};

function SocialIcon({ network }: { network: SocialKey }) {
  if (network === 'instagram') {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
        <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
        <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
      </svg>
    );
  }
  if (network === 'youtube') {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
        <path d="M22.54 6.42a2.78 2.78 0 0 0-1.94-2C18.88 4 12 4 12 4s-6.88 0-8.6.46a2.78 2.78 0 0 0-1.94 2A29 29 0 0 0 1 11.75a29 29 0 0 0 .46 5.33A2.78 2.78 0 0 0 3.4 19c1.72.46 8.6.46 8.6.46s6.88 0 8.6-.46a2.78 2.78 0 0 0 1.94-2 29 29 0 0 0 .46-5.25 29 29 0 0 0-.46-5.33z" />
        <polygon points="9.75 15.02 15.5 11.75 9.75 8.48 9.75 15.02" />
      </svg>
    );
  }
  if (network === 'facebook') {
    return (
      <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
        <path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2" aria-hidden="true">
      <path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-2-2 2 2 0 0 0-2 2v7h-4v-7a6 6 0 0 1 6-6z" />
      <rect x="2" y="9" width="4" height="12" />
      <circle cx="4" cy="4" r="2" />
    </svg>
  );
}

export function Layout({ children }: { children?: React.ReactNode }) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toolsDropdownOpen, setToolsDropdownOpen] = useState(false);
  const [hasMounted, setHasMounted] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const location = useLocation();

  useEffect(() => {
    setHasMounted(true);
  }, []);

  useEffect(() => {
    setMobileMenuOpen(false);
    setToolsDropdownOpen(false);
    if (typeof window !== 'undefined') {
      window.scrollTo(0, 0);
      trackPageView(location.pathname);
    }
  }, [location.pathname]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setToolsDropdownOpen(false);
      }
    };
    if (toolsDropdownOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [toolsDropdownOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileMenuOpen(false);
        setToolsDropdownOpen(false);
      }
    };
    if (mobileMenuOpen || toolsDropdownOpen) {
      window.addEventListener('keydown', onKeyDown);
    }
    return () => {
      document.body.style.overflow = '';
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileMenuOpen, toolsDropdownOpen]);

  const activeSocialEntries = (
    Object.entries(SITE_CONFIG.socialLinks) as [keyof typeof SITE_CONFIG.socialLinks, string][]
  ).filter(([, url]) => url.trim() !== '');

  return (
    <ErrorBoundary>
      <LazyMotion features={domAnimation}>
      <MotionConfig reducedMotion="user">
        <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
          {/* Sticky Header */}
          <header className="sticky top-0 z-40 bg-white/95 backdrop-blur border-b border-gray-200">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
              <Link
                to="/"
                className="inline-flex items-center gap-2.5 font-bold text-lg tracking-tight text-gray-900 whitespace-nowrap shrink-0 rounded-lg"
              >
                <span className="w-8 h-8 rounded-xl bg-brand text-white flex items-center justify-center shrink-0">
                  <svg viewBox="0 0 24 24" className="w-4 h-4 fill-none stroke-current" strokeWidth="2.2">
                    <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                    <polyline points="14 2 14 8 20 8" />
                  </svg>
                </span>
                <span>{SITE_CONFIG.name}</span>
              </Link>

              <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-0.5 xl:gap-1">
                <NavLink
                  to="/"
                  end
                  className={({ isActive }) =>
                    `px-2.5 xl:px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isActive ? 'bg-brand-tint text-brand-hover' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                    }`
                  }
                >
                  Home
                </NavLink>

                {/* Tools Dropdown */}
                <div className="relative" ref={dropdownRef}>
                  <button
                    type="button"
                    onClick={() => setToolsDropdownOpen((prev) => !prev)}
                    aria-expanded={toolsDropdownOpen}
                    aria-haspopup="true"
                    className="px-2.5 xl:px-3 py-2 rounded-xl text-sm font-medium text-gray-600 hover:text-gray-900 hover:bg-gray-100 inline-flex items-center gap-1.5 transition-colors"
                  >
                    <span>Tools</span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${toolsDropdownOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>

                  <AnimatePresence>
                    {toolsDropdownOpen && (
                      <m.div
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 8, scale: 0.98 }}
                        transition={{ duration: 0.15, ease: 'easeOut' }}
                        className="absolute left-0 mt-2 w-[min(40rem,90vw)] max-h-[75vh] overflow-y-auto rounded-2xl bg-white shadow-lg border border-gray-200 p-2 z-50 focus:outline-none"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-0.5">
                        {TOOLS_LIST.map((tool) => (
                          <Link
                            key={tool.id}
                            to={tool.path}
                            onClick={() => setToolsDropdownOpen(false)}
                            className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-gray-700 hover:bg-brand-tint hover:text-brand-hover transition-colors"
                          >
                            <span className="w-8 h-8 rounded-xl bg-brand-tint text-brand-hover flex items-center justify-center shrink-0">
                              <ToolIcon id={tool.id} className="w-4 h-4" />
                            </span>
                            <div>
                              <p className="font-semibold text-gray-900">{tool.name}</p>
                              <p className="text-xs text-gray-500 truncate max-w-[200px]">{tool.description}</p>
                            </div>
                          </Link>
                        ))}
                        </div>
                        <Link
                          to="/tools"
                          onClick={() => setToolsDropdownOpen(false)}
                          className="mt-1 flex items-center justify-center gap-1.5 min-h-[44px] rounded-xl bg-gray-50 text-sm font-semibold text-brand hover:bg-brand-tint transition-colors"
                        >
                          View all {TOOLS_LIST.length} tools
                        </Link>
                      </m.div>
                    )}
                  </AnimatePresence>
                </div>

                {NAV_LINKS.filter((l) => l.path !== '/').map((link) => (
                  <NavLink
                    key={link.path}
                    to={link.path}
                    className={({ isActive }) =>
                      `px-2.5 xl:px-3 py-2 rounded-xl text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                        isActive ? 'bg-brand-tint text-brand-hover' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'
                      }`
                    }
                  >
                    {link.label}
                  </NavLink>
                ))}
              </nav>

              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Open navigation menu"
                aria-expanded={mobileMenuOpen}
                className="lg:hidden min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-gray-700 hover:bg-gray-100 transition-colors"
              >
                <Menu className="w-6 h-6" aria-hidden="true" />
              </button>
            </div>
          </header>

          {/* Mobile Slide-In Drawer */}
          <AnimatePresence>
            {mobileMenuOpen && (
              <div className="fixed inset-0 z-50 lg:hidden">
                <m.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.2 }}
                  className="fixed inset-0 bg-gray-900/40"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-hidden="true"
                />
                <m.nav
                  aria-label="Mobile navigation"
                  initial={{ x: '100%' }}
                  animate={{ x: 0 }}
                  exit={{ x: '100%' }}
                  transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                  className="fixed top-0 right-0 bottom-0 w-80 max-w-[86vw] bg-white shadow-xl border-l border-gray-200 p-5 flex flex-col justify-between"
                >
                  <div className="flex flex-col min-h-0">
                    <div className="flex items-center justify-between pb-4 border-b border-gray-200 shrink-0">
                      <span className="font-bold text-base text-gray-900">{SITE_CONFIG.name}</span>
                      <button
                        type="button"
                        onClick={() => setMobileMenuOpen(false)}
                        aria-label="Close navigation menu"
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100"
                      >
                        <X className="w-5 h-5" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="py-3 flex flex-col gap-1 overflow-y-auto">
                      <NavLink
                        to="/"
                        end
                        className={({ isActive }) =>
                          `min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center transition-colors ${
                            isActive ? 'bg-brand-tint text-brand-hover font-semibold' : 'text-gray-700 hover:bg-gray-100'
                          }`
                        }
                      >
                        Home
                      </NavLink>

                      <div className="py-1">
                        <p className="px-3.5 py-1 text-xs font-bold text-gray-400 uppercase tracking-wider">Tools</p>
                        <div className="pl-2 space-y-0.5 mt-1">
                          {TOOLS_LIST.map((tool) => (
                            <NavLink
                              key={tool.id}
                              to={tool.path}
                              onClick={() => setMobileMenuOpen(false)}
                              className={({ isActive }) =>
                                `min-h-[40px] px-3 py-2 rounded-xl text-sm font-medium flex items-center gap-2.5 transition-colors ${
                                  isActive ? 'bg-brand-tint text-brand-hover font-semibold' : 'text-gray-600 hover:bg-gray-100'
                                }`
                              }
                            >
                              <ToolIcon id={tool.id} className="w-4 h-4 text-brand" />
                              <span>{tool.name}</span>
                            </NavLink>
                          ))}
                          <NavLink
                            to="/tools"
                            onClick={() => setMobileMenuOpen(false)}
                            className="min-h-[40px] px-3 py-2 rounded-xl text-sm font-semibold flex items-center text-brand hover:bg-brand-tint"
                          >
                            View all tools
                          </NavLink>
                        </div>
                      </div>

                      {NAV_LINKS.filter((l) => l.path !== '/').map((link) => (
                        <NavLink
                          key={link.path}
                          to={link.path}
                          className={({ isActive }) =>
                            `min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center transition-colors ${
                              isActive
                                ? 'bg-brand-tint text-brand-hover font-semibold'
                                : 'text-gray-700 hover:bg-gray-100'
                            }`
                          }
                        >
                          {link.label}
                        </NavLink>
                      ))}
                      <NavLink
                        to="/sitemap"
                        className={({ isActive }) =>
                          `min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center transition-colors ${
                            isActive
                              ? 'bg-brand-tint text-brand-hover font-semibold'
                              : 'text-gray-700 hover:bg-gray-100'
                          }`
                        }
                      >
                        Sitemap
                      </NavLink>
                    </div>
                  </div>

                  <div className="pt-4 border-t border-gray-200 shrink-0">
                    <p className="text-xs text-gray-500 mb-2">
                      100% browser-based · Files never leave your device
                    </p>
                    {activeSocialEntries.length > 0 && (
                      <div className="flex items-center gap-2">
                        {activeSocialEntries.map(([key, url]) => (
                          <a
                            key={key}
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            aria-label={SOCIAL_LABELS[key]}
                            className="w-9 h-9 rounded-xl border border-gray-200 bg-gray-50 text-gray-600 hover:text-brand hover:border-brand-tint-border hover:bg-brand-tint inline-flex items-center justify-center transition-colors"
                          >
                            <SocialIcon network={key} />
                          </a>
                        ))}
                      </div>
                    )}
                  </div>
                </m.nav>
              </div>
            )}
          </AnimatePresence>

          {/* Main Content with Subtle Page Transition (initial=false during SSR so HTML is never opacity:0) */}
          <main className="flex-1">
            <m.div
              key={location.pathname}
              initial={hasMounted ? { opacity: 0, y: 12 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            >
              {children ?? <Outlet />}
            </m.div>
          </main>

          {/* Footer with 4 Columns */}
          <footer className="bg-white border-t border-gray-200 mt-16 pb-14">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
                <div>
                  <Link
                    to="/"
                    className="inline-flex items-center gap-2 font-bold text-lg text-gray-900 mb-3 rounded-lg"
                  >
                    <span className="w-7 h-7 rounded-lg bg-brand text-white flex items-center justify-center">
                      <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4 fill-none stroke-current"
                        strokeWidth="2.2"
                      >
                        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
                        <polyline points="14 2 14 8 20 8" />
                      </svg>
                    </span>
                    {SITE_CONFIG.name}
                  </Link>
                  <p className="text-sm text-gray-600 leading-relaxed mb-4">
                    Free, privacy-first PDF utilities that run directly in your browser. Your
                    documents never leave your device.
                  </p>
                  {!SITE_CONFIG.useGoogleCmp && (
                    <button
                      type="button"
                      onClick={() => {
                        if (typeof window !== 'undefined') {
                          window.dispatchEvent(new CustomEvent('ajn-open-cookie-settings'));
                        }
                      }}
                      className="text-xs font-medium text-brand hover:text-brand-hover underline underline-offset-2 rounded"
                    >
                      Cookie settings
                    </button>
                  )}

                  {activeSocialEntries.length > 0 && (
                    <div className="mt-4 flex flex-wrap items-center gap-2.5">
                      {activeSocialEntries.map(([key, url]) => (
                        <a
                          key={key}
                          href={url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={SOCIAL_LABELS[key]}
                          className="w-9 h-9 rounded-xl border border-gray-200 bg-gray-50 text-gray-600 hover:text-brand hover:border-brand-tint-border hover:bg-brand-tint inline-flex items-center justify-center transition-colors"
                        >
                          <SocialIcon network={key} />
                        </a>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-gray-900 mb-3">Tools</h2>
                  <ul className="space-y-2.5 text-sm">
                    {TOOLS_LIST.map((tool) => (
                      <li key={tool.id}>
                        <Link
                          to={tool.path}
                          className="text-gray-600 hover:text-brand transition-colors rounded"
                        >
                          {tool.name}
                        </Link>
                      </li>
                    ))}
                    <li>
                      <Link to="/tools" className="font-semibold text-brand hover:underline rounded">
                        All tools
                      </Link>
                    </li>
                  </ul>
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-gray-900 mb-3">Company</h2>
                  <ul className="space-y-2.5 text-sm">
                    <li>
                      <Link
                        to="/about"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        About
                      </Link>
                    </li>
                    <li>
                      <Link
                        to="/contact"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        Contact
                      </Link>
                    </li>
                    <li>
                      <Link
                        to="/blog"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        Blog
                      </Link>
                    </li>
                  </ul>
                </div>

                <div>
                  <h2 className="text-sm font-semibold text-gray-900 mb-3">Legal</h2>
                  <ul className="space-y-2.5 text-sm">
                    <li>
                      <Link
                        to="/privacy-policy"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        Privacy Policy
                      </Link>
                    </li>
                    <li>
                      <Link
                        to="/terms-of-service"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        Terms of Service
                      </Link>
                    </li>
                    <li>
                      <Link
                        to="/disclaimer"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        Disclaimer
                      </Link>
                    </li>
                    <li>
                      <Link
                        to="/cookie-policy"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        Cookie Policy
                      </Link>
                    </li>
                    <li>
                      <Link
                        to="/editorial-policy"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        Editorial Policy
                      </Link>
                    </li>
                    <li>
                      <Link
                        to="/sitemap"
                        className="text-gray-600 hover:text-brand transition-colors rounded"
                      >
                        Sitemap
                      </Link>
                    </li>
                  </ul>
                </div>
              </div>

              <div className="mt-10 pt-6 border-t border-gray-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-sm text-gray-500">
                <p>&copy; 2026 {SITE_CONFIG.name}. All rights reserved.</p>
                <p>100% client-side processing · No file uploads</p>
              </div>
            </div>
          </footer>

          <CookieBanner />
        </div>
      </MotionConfig>
      </LazyMotion>
    </ErrorBoundary>
  );
}
