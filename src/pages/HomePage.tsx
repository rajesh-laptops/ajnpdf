import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { m } from 'framer-motion';
import { ArrowRight, Shield, Zap, Layers } from 'lucide-react';
import { SITE_CONFIG, TOOLS_LIST, toCanonicalUrl } from '../config/site';
import { BLOG_POSTS } from '../data/blogPosts';
import { SeoHead } from '../components/SeoHead';
import { TrustStrip } from '../components/TrustStrip';
import { ToolIcon } from '../components/ToolIcon';
import { FaqAccordion } from '../components/FaqAccordion';
import type { ToolFaq } from '../data/toolsData';

const HOME_FAQS: ToolFaq[] = [
  {
    question: 'Are my files uploaded to a server when I use AJN PDF?',
    answer:
      'No. Every tool on AJN PDF runs locally inside your web browser. Your PDFs and images remain on your own computer or phone from start to finish.',
  },
  {
    question: 'Is AJN PDF completely free to use?',
    answer:
      'Yes. Every tool on AJN PDF is free to use with no sign-up, no watermarks and no daily file limits. The site is supported by ads.',
  },
  {
    question: 'Do I need to create an account or sign in?',
    answer:
      'No account or email registration is required. Open any tool, choose your files, and download the result right away.',
  },
  {
    question: 'What is the maximum file size supported?',
    answer:
      'You can process files up to 100 MB per file. Actual speed depends on your device memory and browser performance.',
  },
  {
    question: 'Do these PDF tools work on mobile phones and tablets?',
    answer:
      'Yes. AJN PDF is designed mobile-first and works in modern mobile browsers on both iOS and Android.',
  },
  {
    question: 'Can I process password-protected PDFs?',
    answer:
      'Encrypted or password-locked PDFs cannot be modified automatically. Please unlock your PDF first before selecting it in Merge, Split, Compress, or PDF to JPG.',
  },
];

const WHY_CARDS = [
  {
    icon: Shield,
    title: 'Private by architecture',
    description:
      'Processing runs strictly inside your browser tab. Confidential contracts, tax forms, and IDs never leave your device.',
  },
  {
    icon: Zap,
    title: 'Local start, zero uploads',
    description:
      'Skip waiting for large files to upload to remote queues. Your browser reads files straight from local disk or camera roll.',
  },
  {
    icon: Layers,
    title: 'Clean, predictable outputs',
    description:
      'Merge losslessly, extract exact page ranges, convert images with custom margins, or compress with clear quality presets.',
  },
];

const HOW_STEPS = [
  {
    title: 'Pick a PDF tool',
    description:
      'Choose Edit, Sign, Merge, Split, Compress, Organize or any other tool directly from the home grid.',
  },
  {
    title: 'Drop your files locally',
    description:
      'Select files from your device. Preview thumbnails, reorder pages, or adjust layout options in real time.',
  },
  {
    title: 'Download immediately',
    description:
      'Your browser generates the finished PDF or ZIP right in memory so you can save it in one click.',
  },
];

export default function HomePage() {
  const [hasMounted, setHasMounted] = useState(false);

  useEffect(() => {
    setHasMounted(true);
  }, []);

  const activeSocialLinks = Object.values(SITE_CONFIG.socialLinks)
    .map((url) => url.trim())
    .filter((url) => url !== '');

  const websiteSchema = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: SITE_CONFIG.name,
    url: toCanonicalUrl('/'),
    description:
      'Free client-side online PDF toolkit to edit, sign, merge, split, compress, and convert PDF files privately in your browser.',
  };

  const orgSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_CONFIG.name,
    url: toCanonicalUrl('/'),
    email: SITE_CONFIG.email,
    ...(activeSocialLinks.length > 0 ? { sameAs: activeSocialLinks } : {}),
  };

  const homeFaqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: HOME_FAQS.map((faq) => ({
      '@type': 'Question',
      name: faq.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: faq.answer,
      },
    })),
  };

  return (
    <>
      <SeoHead
        title="AJN PDF – Free Online PDF Tools"
        description="Edit, sign, merge, split, compress and convert PDFs free in your browser. Files never leave your device, with no signup required."
        path="/"
        breadcrumbs={[{ name: 'Home', path: '/' }]}
        jsonLd={[websiteSchema, orgSchema, homeFaqSchema]}
      />

      {/* Hero + 6 Tool Cards Grid */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 pt-10 sm:pt-14 pb-8">
        <div className="max-w-2xl mb-8 sm:mb-10">
          <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-gray-900 [text-wrap:balance]">
            Free Online PDF Tools
          </h1>
          <p className="mt-3 text-base sm:text-lg text-gray-600 leading-relaxed">
            Edit, sign, merge, split, compress and convert PDFs right inside your browser. Free and
            client-side—your files never leave your device.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {TOOLS_LIST.map((tool, index) => (
            <m.div
              key={tool.id}
              initial={hasMounted ? { opacity: 0, y: 14 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.25, delay: index * 0.05, ease: [0.16, 1, 0.3, 1] }}
              whileHover={{ y: -4 }}
            >
              <Link
                to={tool.path}
                className="relative h-full bg-white rounded-2xl border border-gray-200 shadow-sm hover:shadow-md hover:border-brand-tint-border transition-all p-6 flex flex-col justify-between group"
              >
                {tool.isNew && (
                  <span className="absolute top-5 right-5 rounded-full bg-emerald-50 border border-emerald-200 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                    New
                  </span>
                )}
                <div>
                  <div className="w-12 h-12 rounded-2xl bg-brand-tint text-brand-hover flex items-center justify-center mb-4">
                    <ToolIcon id={tool.id} className="w-6 h-6" />
                  </div>
                  <h2 className="text-lg font-semibold text-gray-900 mb-1.5">{tool.name}</h2>
                  <p className="text-sm text-gray-600 leading-relaxed">{tool.description}</p>
                </div>

                <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-medium text-brand group-hover:translate-x-0.5 transition-transform">
                  <span>{tool.actionLabel}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </span>
              </Link>
            </m.div>
          ))}
        </div>

        <div className="mt-8">
          <TrustStrip />
        </div>
      </section>

      {/* Why AJN PDF */}
      <section aria-labelledby="why-heading" className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <h2 id="why-heading" className="text-2xl sm:text-3xl font-bold text-gray-900 mb-6">
          Why AJN PDF
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {WHY_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <div
                key={card.title}
                className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6"
              >
                <div className="w-11 h-11 rounded-xl bg-brand-tint text-brand-hover flex items-center justify-center mb-4">
                  <Icon className="w-5 h-5" aria-hidden="true" />
                </div>
                <h3 className="text-base font-semibold text-gray-900 mb-2">{card.title}</h3>
                <p className="text-sm text-gray-600 leading-relaxed">{card.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* How it works */}
      <section aria-labelledby="how-works-heading" className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <h2 id="how-works-heading" className="text-2xl sm:text-3xl font-bold text-gray-900 mb-6">
          How it works
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {HOW_STEPS.map((step, idx) => (
            <div
              key={step.title}
              className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6"
            >
              <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-brand text-white font-semibold text-sm tabular-nums mb-3">
                {idx + 1}
              </span>
              <h3 className="text-base font-semibold text-gray-900 mb-1.5">{step.title}</h3>
              <p className="text-sm text-gray-600 leading-relaxed">{step.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Privacy First Explanation */}
      <section aria-labelledby="privacy-heading" className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 sm:p-10">
          <div className="max-w-3xl">
            <h2 id="privacy-heading" className="text-2xl sm:text-3xl font-bold text-gray-900 mb-4">
              Privacy first by design
            </h2>
            <div className="space-y-4 text-gray-600 text-base leading-relaxed">
              <p>
                Many online PDF converters upload your documents to remote cloud servers before
                making an edit. Even with automated cleanup schedules, sending sensitive tax
                records, contracts, or personal scans over the internet introduces unnecessary risk.
              </p>
              <p>
                AJN PDF executes every transformation directly inside your browser using modern
                client-side libraries and HTML5 Canvas rendering. When you select a file, it stays
                strictly in your device’s local memory—nothing is transmitted, logged, or stored on
                any backend server.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section aria-labelledby="home-faq-heading" className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <h2 id="home-faq-heading" className="text-2xl sm:text-3xl font-bold text-gray-900 mb-6">
          Frequently asked questions
        </h2>
        <FaqAccordion faqs={HOME_FAQS} />
      </section>

      {/* Latest Blog Posts */}
      <section aria-labelledby="latest-blog-heading" className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
        <div className="flex items-center justify-between gap-4 mb-6">
          <h2 id="latest-blog-heading" className="text-2xl sm:text-3xl font-bold text-gray-900">
            Latest from the blog
          </h2>
          <Link
            to="/blog"
            className="inline-flex items-center gap-1 text-sm font-medium text-brand hover:text-brand-hover whitespace-nowrap rounded"
          >
            <span>All articles ({BLOG_POSTS.length})</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {BLOG_POSTS.slice(0, 6).map((post) => (
            <article
              key={post.slug}
              className="bg-white rounded-2xl border border-gray-200 shadow-sm p-6 flex flex-col justify-between"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-gray-500 mb-2.5">
                  <span className="font-semibold text-brand-hover bg-brand-tint px-2 py-0.5 rounded-md">
                    {post.category}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>By {post.author}</span>
                  <span aria-hidden="true">·</span>
                  <time dateTime={post.publishedIso}>{post.publishedAt}</time>
                  <span aria-hidden="true">·</span>
                  <span>{post.readTime}</span>
                </div>
                <h3 className="text-lg font-semibold text-gray-900 mb-2 leading-snug">
                  <Link
                    to={`/blog/${post.slug}`}
                    className="hover:text-brand transition-colors rounded"
                  >
                    {post.title}
                  </Link>
                </h3>
                <p className="text-sm text-gray-600 leading-relaxed">{post.excerpt}</p>
              </div>
              <Link
                to={`/blog/${post.slug}`}
                className="mt-4 inline-flex items-center gap-1 text-sm font-medium text-brand hover:text-brand-hover rounded"
              >
                <span>Read article</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
