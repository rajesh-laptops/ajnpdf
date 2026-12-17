import { Link } from 'react-router-dom';
import { m } from 'framer-motion';
import { Lock, AlertTriangle, X, ArrowRight, Check } from 'lucide-react';
import { SITE_CONFIG, TOOLS_LIST, toCanonicalUrl } from '../config/site';
import type { ToolContentData } from '../data/toolsData';
import { SeoHead } from './SeoHead';
import { Breadcrumbs } from './Breadcrumbs';
import { TrustStrip } from './TrustStrip';
import { FaqAccordion } from './FaqAccordion';
import { AdSlot } from './AdSlot';
import { ToolIcon } from './ToolIcon';

interface ToolShellProps {
  tool: ToolContentData;
  path: string;
  error: { message: string; name?: string; details?: string; code?: string } | string | null;
  onClearError: () => void;
  children: React.ReactNode;
}

export function ToolShell({ tool, path, error, onClearError, children }: ToolShellProps) {
  const relatedTools = TOOLS_LIST.filter((t) => t.id !== tool.id);

  const softwareSchema = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: `${SITE_CONFIG.name} – ${tool.h1}`,
    applicationCategory: 'UtilitiesApplication',
    operatingSystem: 'All',
    url: toCanonicalUrl(path),
    description: tool.seoDescription,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
    },
  };

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: tool.faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: tool.h1, path },
  ];

  const errorObj = typeof error === 'string' ? { message: error } : error;

  return (
    <>
      <SeoHead
        title={tool.seoTitle}
        description={tool.seoDescription}
        path={path}
        breadcrumbs={breadcrumbs}
        jsonLd={[softwareSchema, faqSchema]}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 pb-12">
        <Breadcrumbs items={breadcrumbs} />

        {/* Page Title */}
        <div className="mb-6">
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-gray-900">
            {tool.h1}
          </h1>
          <p className="mt-2 text-base sm:text-lg text-gray-600 max-w-2xl">{tool.subtitle}</p>
          <p className="mt-1.5 text-xs text-gray-500">Last updated: {SITE_CONFIG.lastUpdated}</p>
        </div>

        {/* Main Interactive Tool Card */}
        <section
          aria-label={`${tool.h1} workspace`}
          className="bg-white rounded-2xl shadow-sm border border-gray-200 p-5 sm:p-8"
        >
          {errorObj && (
            <div
              role="alert"
              className="mb-6 rounded-xl bg-error-bg border border-error-border px-4 py-3.5 text-sm text-error-text"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                  <div>
                    <p className="font-semibold">Something went wrong</p>
                    <p className="mt-0.5">{errorObj.message}</p>
                    {(errorObj.name || errorObj.details) && (
                      <details className="mt-2 text-xs font-mono opacity-90 cursor-pointer">
                        <summary className="font-semibold hover:underline">Technical details</summary>
                        <p className="mt-1 bg-white/80 p-2 rounded border border-error-border/70 text-gray-800 break-all">
                          {errorObj.name ? `${errorObj.name}: ` : ''}
                          {(errorObj.details || '').slice(0, 200)}
                        </p>
                      </details>
                    )}
                    {(errorObj.code === 'LIBRARY_LOAD' || (errorObj.name && errorObj.name.includes('LIBRARY_LOAD'))) && (
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={() => location.reload()}
                          className="px-3 py-1.5 rounded-lg bg-red-600 text-white font-medium text-xs hover:bg-red-700 transition-colors"
                        >
                          Refresh page
                        </button>
                      </div>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearError}
                  aria-label="Dismiss error"
                  className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-error-text hover:bg-error-border/30 shrink-0"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          {children}
        </section>

        {/* Privacy Note Directly Under the Tool */}
        <p className="mt-3.5 flex items-center justify-center gap-2 text-xs sm:text-sm text-gray-500 text-center">
          <Lock className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
          <span>Your files are processed in your browser and are never uploaded.</span>
        </p>

        {/* Trust Strip */}
        <div className="mt-6">
          <TrustStrip />
        </div>

        {/* 1. What is [tool] and when do you need it */}
        <section aria-labelledby="what-is-heading" className="mt-12">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8">
            <h2 id="what-is-heading" className="text-2xl font-bold text-gray-900 mb-4">
              {tool.whatIsHeading}
            </h2>
            <div className="space-y-4 text-gray-600 text-base leading-relaxed">
              {tool.whatIsParagraphs.map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}
            </div>
          </div>
        </section>

        {/* 2. How to [do task] in 4 steps */}
        <section aria-labelledby="how-to-heading" className="mt-12">
          <h2 id="how-to-heading" className="text-2xl font-bold text-gray-900 mb-5">
            {tool.howToHeading}
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {tool.steps.map((step, idx) => (
              <div
                key={step.title}
                className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6"
              >
                <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-brand-tint text-brand-hover font-semibold text-sm tabular-nums mb-3">
                  {idx + 1}
                </span>
                <h3 className="text-base font-semibold text-gray-900 mb-1.5">{step.title}</h3>
                <p className="text-sm text-gray-600 leading-relaxed">{step.description}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 3. Why use AJN PDF */}
        <section aria-labelledby="why-use-heading" className="mt-12">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8">
            <h2 id="why-use-heading" className="text-2xl font-bold text-gray-900 mb-4">
              {tool.whyUseHeading}
            </h2>
            <div className="space-y-4 text-gray-600 text-base leading-relaxed">
              {tool.whyUseParagraphs.map((paragraph, idx) => (
                <p key={idx}>{paragraph}</p>
              ))}
            </div>
          </div>
        </section>

        {/* AdSlot strictly between editorial sections (200px+ away from workspace buttons) */}
        <AdSlot id={`tool-${tool.id}-mid`} placement="between-sections" />

        {/* 4. Tips for reliable results */}
        <section aria-labelledby="tips-heading" className="mt-12">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8">
            <h2 id="tips-heading" className="text-2xl font-bold text-gray-900 mb-4">
              {tool.tipsHeading}
            </h2>
            <ul className="space-y-3">
              {tool.tips.map((tip, idx) => (
                <li key={idx} className="flex items-start gap-3 text-gray-600 text-base leading-relaxed">
                  <span className="w-6 h-6 rounded-lg bg-brand-tint text-brand-hover flex items-center justify-center shrink-0 mt-0.5">
                    <Check className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <span>{tip}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* 5. Limitations */}
        <section aria-labelledby="limitations-heading" className="mt-12">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8">
            <h2 id="limitations-heading" className="text-2xl font-bold text-gray-900 mb-4">
              {tool.limitationsHeading}
            </h2>
            <ul className="list-disc pl-5 space-y-2.5 text-gray-600 text-base leading-relaxed">
              {tool.limitations.map((item, idx) => (
                <li key={idx}>{item}</li>
              ))}
            </ul>
          </div>
        </section>

        {/* 6. Common problems and fixes */}
        <section aria-labelledby="problems-heading" className="mt-12">
          <h2 id="problems-heading" className="text-2xl font-bold text-gray-900 mb-5">
            {tool.problemsHeading}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {tool.problems.map((item) => (
              <div
                key={item.problem}
                className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6"
              >
                <h3 className="text-base font-semibold text-gray-900 mb-2">{item.problem}</h3>
                <p className="text-sm text-gray-600 leading-relaxed">{item.fix}</p>
              </div>
            ))}
          </div>
        </section>

        {/* 7. Privacy and local file handling */}
        <section aria-labelledby="privacy-handling-heading" className="mt-12">
          <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-8">
            <h2
              id="privacy-handling-heading"
              className="text-2xl font-bold text-gray-900 mb-3 flex items-center gap-2.5"
            >
              <Lock className="w-5 h-5 text-emerald-600 shrink-0" aria-hidden="true" />
              <span>Privacy and local file handling</span>
            </h2>
            <p className="text-gray-600 text-base leading-relaxed">
              {tool.h1} runs 100% locally inside your web browser tab using client-side JavaScript.
              When you select a document or image, your browser reads the bytes directly into
              temporary tab memory without uploading your file to any remote server. Closing or
              refreshing the tab immediately releases that memory. Read our{' '}
              <Link to="/privacy-policy" className="text-brand font-medium hover:underline">
                Privacy Policy
              </Link>{' '}
              or learn who maintains {SITE_CONFIG.name} on our{' '}
              <Link to="/about" className="text-brand font-medium hover:underline">
                About page
              </Link>
              .
            </p>
          </div>
        </section>

        {/* 8. Frequently asked questions */}
        <section aria-labelledby="faq-heading" className="mt-12">
          <h2 id="faq-heading" className="text-2xl font-bold text-gray-900 mb-5">
            Frequently asked questions
          </h2>
          <FaqAccordion faqs={tool.faqs} />
        </section>

        {/* AdSlot below editorial content */}
        <AdSlot id={`tool-${tool.id}-bottom`} placement="tool-below-content" />

        {/* Related Tools Row */}
        <section aria-labelledby="related-tools-heading" className="mt-12">
          <h2 id="related-tools-heading" className="text-2xl font-bold text-gray-900 mb-5">
            Related PDF tools
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {relatedTools.map((rel) => (
              <m.div
                key={rel.id}
                whileHover={{ y: -4 }}
                transition={{ duration: 0.18, ease: 'easeOut' }}
              >
                <Link
                  to={rel.path}
                  className="h-full bg-white rounded-2xl border border-gray-200 shadow-sm hover:shadow-md hover:border-brand-tint-border transition-all p-5 flex flex-col justify-between group"
                >
                  <div>
                    <div className="w-10 h-10 rounded-xl bg-brand-tint text-brand-hover flex items-center justify-center mb-3">
                      <ToolIcon id={rel.id} className="w-5 h-5" />
                    </div>
                    <h3 className="text-base font-semibold text-gray-900 mb-1">{rel.name}</h3>
                    <p className="text-sm text-gray-600 leading-relaxed">{rel.description}</p>
                  </div>
                  <span className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-brand group-hover:translate-x-0.5 transition-transform">
                    Open tool
                    <ArrowRight className="w-4 h-4" aria-hidden="true" />
                  </span>
                </Link>
              </m.div>
            ))}
          </div>
        </section>
      </div>
    </>
  );
}
