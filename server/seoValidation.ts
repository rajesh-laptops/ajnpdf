export interface CmsFaqItem {
  question: string;
  answer: string;
}

export interface BlogPostInput {
  id?: string;
  title: string;
  slug: string;
  category: string;
  excerpt?: string;
  metaDescription: string;
  content: string;
  faq: CmsFaqItem[];
  relatedToolPath?: string;
  relatedToolName?: string;
}

export interface SeoCheckItem {
  id: string;
  label: string;
  severity: 'error' | 'warning' | 'pass';
  message: string;
}

export interface SeoValidationReport {
  canPublish: boolean;
  wordCount: number;
  passedCount: number;
  totalChecks: number;
  checks: SeoCheckItem[];
}

export const ALLOWED_BLOG_CATEGORIES = [
  'Compression',
  'Merge & Split',
  'Convert',
  'Mobile PDF',
  'Privacy & Safety',
] as const;

export const ALLOWED_INTERNAL_ROUTES = new Set<string>([
  '/',
  '/merge-pdf',
  '/split-pdf',
  '/compress-pdf',
  '/jpg-to-pdf',
  '/pdf-to-jpg',
  '/text-to-pdf',
  '/tools',
  '/edit-pdf',
  '/sign-pdf',
  '/organize-pdf',
  '/rotate-pdf',
  '/watermark-pdf',
  '/add-page-numbers',
  '/resize-image-to-kb',
  '/fill-pdf-form',
  '/scan-to-pdf',
  '/protect-pdf',
  '/unlock-pdf',
  '/ocr-pdf',
  '/repair-pdf',
  '/crop-pdf',
  '/compare-pdf',
  '/compress-pdf-to-50kb',
  '/compress-pdf-to-100kb',
  '/compress-pdf-to-200kb',
  '/compress-pdf-to-300kb',
  '/compress-pdf-to-500kb',
  '/compress-pdf-to-1mb',
  '/compress-pdf-to-2mb',
  '/resize-image-to-10kb',
  '/resize-image-to-20kb',
  '/resize-image-to-50kb',
  '/resize-image-to-100kb',
  '/resize-image-to-200kb',
  '/blog',
  '/about',
  '/contact',
  '/privacy-policy',
  '/terms-of-service',
  '/disclaimer',
  '/cookie-policy',
  '/editorial-policy',
  '/sitemap',
]);

export const TOOL_ROUTE_OPTIONS = [
  { path: '/merge-pdf', name: 'Merge PDF' },
  { path: '/split-pdf', name: 'Split PDF' },
  { path: '/compress-pdf', name: 'Compress PDF' },
  { path: '/jpg-to-pdf', name: 'JPG to PDF' },
  { path: '/pdf-to-jpg', name: 'PDF to JPG' },
  { path: '/text-to-pdf', name: 'Text to PDF' },
  { path: '/edit-pdf', name: 'Edit PDF' },
  { path: '/sign-pdf', name: 'Sign PDF' },
  { path: '/organize-pdf', name: 'Organize PDF' },
  { path: '/rotate-pdf', name: 'Rotate PDF' },
  { path: '/watermark-pdf', name: 'Watermark PDF' },
  { path: '/add-page-numbers', name: 'Add Page Numbers' },
  { path: '/resize-image-to-kb', name: 'Resize Image to KB' },
  { path: '/fill-pdf-form', name: 'Fill PDF Form' },
  { path: '/scan-to-pdf', name: 'Scan to PDF' },
  { path: '/protect-pdf', name: 'Protect PDF' },
  { path: '/unlock-pdf', name: 'Unlock PDF' },
  { path: '/ocr-pdf', name: 'OCR PDF' },
] as const;

const MISLEADING_CLAIM_PATTERNS = [
  /guaranteed\s+(#1|rank|google|approval|100%\s+lossless)/i,
  /unlimited\s+file\s+size/i,
  /military[-\s]?grade\s+encryption/i,
  /zero\s+quality\s+loss\s+always/i,
];

const TEMPLATE_BOILERPLATE_PATTERNS = [
  /\blorem\s+ipsum\b/i,
  /\[insert\s+[^\]]+\]/i,
  /\btodo:\b/i,
  /\bplaceholder\s+text\b/i,
  /in\s+today'?s\s+fast-paced\s+digital\s+world/i,
];

export function slugifyTitle(raw: string): string {
  return raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 120);
}

export function countMarkdownWords(markdown: string): number {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_~|-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return plain ? plain.split(' ').length : 0;
}

export function extractMarkdownSections(markdown: string): Array<{ heading: string; paragraphs: string[] }> {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const sections: Array<{ heading: string; paragraphs: string[] }> = [];
  let currentHeading = 'Overview';
  let currentParagraphs: string[] = [];
  let buffer: string[] = [];

  const flushBuffer = () => {
    const joined = buffer.join(' ').trim();
    if (joined) {
      currentParagraphs.push(joined);
    }
    buffer = [];
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^#{2,3}\s+/.test(line)) {
      flushBuffer();
      if (currentParagraphs.length > 0) {
        sections.push({ heading: currentHeading, paragraphs: currentParagraphs });
      }
      currentHeading = line.replace(/^#{2,3}\s+/, '').trim();
      currentParagraphs = [];
    } else if (/^#\s+/.test(line)) {
      // Skip inline H1 because BlogPostPage renders post.title as the single <h1>
      continue;
    } else if (line === '') {
      flushBuffer();
    } else if (/^[-*+]\s+/.test(line) || /^\d+\.\s+/.test(line)) {
      flushBuffer();
      currentParagraphs.push(line.replace(/^([-*+]|\d+\.)\s+/, '').trim());
    } else {
      buffer.push(line);
    }
  }
  flushBuffer();
  if (currentParagraphs.length > 0) {
    sections.push({ heading: currentHeading, paragraphs: currentParagraphs });
  }

  return sections;
}

export function validateBlogPostSeo(
  input: BlogPostInput,
  existingPosts: Array<{ id?: string; slug: string; title: string }>
): SeoValidationReport {
  const checks: SeoCheckItem[] = [];
  const title = (input.title || '').trim();
  const slug = (input.slug || '').trim().toLowerCase();
  const metaDescription = (input.metaDescription || '').trim();
  const content = (input.content || '').trim();
  const faq = Array.isArray(input.faq) ? input.faq : [];
  const wordCount = countMarkdownWords(content);

  // 1. Title exists & length
  if (title.length < 10) {
    checks.push({
      id: 'title',
      label: 'Title present',
      severity: 'error',
      message: 'Title is required and should be at least 10 characters.',
    });
  } else {
    checks.push({
      id: 'title',
      label: 'Title present',
      severity: 'pass',
      message: `Title looks clear (${title.length} characters).`,
    });
  }

  // 2. Duplicate title check
  const dupTitle = existingPosts.find(
    (p) => p.id !== input.id && p.title.trim().toLowerCase() === title.toLowerCase()
  );
  checks.push(
    dupTitle
      ? {
          id: 'unique-title',
          label: 'Unique title',
          severity: 'error',
          message: `Duplicate title matches existing post "${dupTitle.title}".`,
        }
      : {
          id: 'unique-title',
          label: 'Unique title',
          severity: 'pass',
          message: 'No duplicate article title detected.',
        }
  );

  // 3. Slug format
  const validSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && slug.length >= 4 && slug.length <= 120;
  checks.push(
    validSlug
      ? {
          id: 'slug-valid',
          label: 'Valid URL slug',
          severity: 'pass',
          message: `Slug "/blog/${slug}" uses clean lowercase hyphens.`,
        }
      : {
          id: 'slug-valid',
          label: 'Valid URL slug',
          severity: 'error',
          message: 'Slug must be 4–120 lowercase letters, numbers, and hyphens only.',
        }
  );

  // 4. Unique slug
  const dupSlug = existingPosts.find((p) => p.id !== input.id && p.slug.toLowerCase() === slug);
  checks.push(
    dupSlug
      ? {
          id: 'unique-slug',
          label: 'Unique slug',
          severity: 'error',
          message: `Slug "${slug}" is already used by another post.`,
        }
      : {
          id: 'unique-slug',
          label: 'Unique slug',
          severity: 'pass',
          message: 'Slug is unique across existing articles.',
        }
  );

  // 5. Category valid
  const validCategory = (ALLOWED_BLOG_CATEGORIES as readonly string[]).includes(input.category);
  checks.push(
    validCategory
      ? {
          id: 'category',
          label: 'Valid category',
          severity: 'pass',
          message: `Assigned to "${input.category}".`,
        }
      : {
          id: 'category',
          label: 'Valid category',
          severity: 'error',
          message: 'Choose one of the approved AJN PDF blog categories.',
        }
  );

  // 6. Meta description
  if (metaDescription.length < 50) {
    checks.push({
      id: 'meta-description',
      label: 'Meta description',
      severity: 'error',
      message: 'Meta description is required (aim for 120–160 characters).',
    });
  } else if (metaDescription.length > 165) {
    checks.push({
      id: 'meta-description',
      label: 'Meta description',
      severity: 'warning',
      message: `Meta description is ${metaDescription.length} characters; consider tightening under 160 characters.`,
    });
  } else {
    checks.push({
      id: 'meta-description',
      label: 'Meta description',
      severity: 'pass',
      message: `Meta description length is ${metaDescription.length} characters.`,
    });
  }

  // 7. Meaningful content & 800-word recommendation
  if (wordCount < 250) {
    checks.push({
      id: 'word-count',
      label: 'Content depth (800+ words recommended)',
      severity: 'error',
      message: `Only ${wordCount} words. Add substantial practical guidance before publishing.`,
    });
  } else if (wordCount < 800) {
    checks.push({
      id: 'word-count',
      label: 'Content depth (800+ words recommended)',
      severity: 'warning',
      message: `${wordCount} words written. Expanding to at least 800 useful words is recommended.`,
    });
  } else {
    checks.push({
      id: 'word-count',
      label: 'Content depth (800+ words recommended)',
      severity: 'pass',
      message: `${wordCount} words — meets the 800+ word editorial recommendation.`,
    });
  }

  // 8. Single H1 rule (BlogPostPage renders title as <h1>; body should not add extra # H1)
  const bodyH1Matches = content.match(/^#\s+.+$/gm) || [];
  checks.push(
    bodyH1Matches.length > 0
      ? {
          id: 'single-h1',
          label: 'Single main H1',
          severity: 'error',
          message: `Found ${bodyH1Matches.length} H1 heading(s) in article body. Use ## (H2) and ### (H3) because the article title is the sole H1.`,
        }
      : {
          id: 'single-h1',
          label: 'Single main H1',
          severity: 'pass',
          message: 'Title serves as the single H1 heading.',
        }
  );

  // 9. Proper H2/H3 structure
  const h2Matches = content.match(/^##\s+.+$/gm) || [];
  const h4OrDeeper = content.match(/^#{4,}\s+.+$/gm) || [];
  if (h2Matches.length < 2) {
    checks.push({
      id: 'headings',
      label: 'H2/H3 structure',
      severity: 'warning',
      message: `Found ${h2Matches.length} H2 section(s). Add at least 2 clear ## headings to structure the guide.`,
    });
  } else if (h4OrDeeper.length > 0) {
    checks.push({
      id: 'headings',
      label: 'H2/H3 structure',
      severity: 'warning',
      message: 'Prefer ## (H2) and ### (H3) headings rather than deeper heading levels.',
    });
  } else {
    checks.push({
      id: 'headings',
      label: 'H2/H3 structure',
      severity: 'pass',
      message: `${h2Matches.length} well-structured H2 sections detected.`,
    });
  }

  // 10. Internal links validation
  const mdLinks = [...content.matchAll(/(?<!!)\[[^\]]+\]\(([^)]+)\)/g)].map((m) => m[1].trim());
  const internalLinks = mdLinks.filter((href) => href.startsWith('/'));
  const knownSlugs = new Set(existingPosts.map((p) => `/blog/${p.slug}`));
  const brokenInternalLinks = internalLinks.filter((href) => {
    const clean = href.split(/[?#]/)[0];
    if (ALLOWED_INTERNAL_ROUTES.has(clean)) return false;
    if (knownSlugs.has(clean) || clean === `/blog/${slug}`) return false;
    return true;
  });
  const unsafeLinks = mdLinks.filter((href) => /^(javascript|data|vbscript):/i.test(href));
  if (unsafeLinks.length > 0) {
    checks.push({
      id: 'internal-links',
      label: 'Valid internal links',
      severity: 'error',
      message: 'Unsafe URL scheme detected in Markdown links.',
    });
  } else if (brokenInternalLinks.length > 0) {
    checks.push({
      id: 'internal-links',
      label: 'Valid internal links',
      severity: 'error',
      message: `Invalid internal link target(s): ${brokenInternalLinks.join(', ')}.`,
    });
  } else if (internalLinks.length === 0) {
    checks.push({
      id: 'internal-links',
      label: 'Valid internal links',
      severity: 'warning',
      message: 'Consider adding at least 1 internal link to a relevant AJN PDF tool or guide.',
    });
  } else {
    checks.push({
      id: 'internal-links',
      label: 'Valid internal links',
      severity: 'pass',
      message: `${internalLinks.length} valid internal link(s) verified.`,
    });
  }

  // 11. FAQ validation
  const invalidFaq = faq.some(
    (item) => !item || item.question.trim().length < 8 || item.answer.trim().length < 20
  );
  if (invalidFaq) {
    checks.push({
      id: 'faq',
      label: 'FAQ content',
      severity: 'error',
      message: 'Every FAQ item needs a clear question (8+ chars) and helpful answer (20+ chars).',
    });
  } else if (faq.length === 0) {
    checks.push({
      id: 'faq',
      label: 'FAQ content',
      severity: 'warning',
      message: 'Adding 2–5 practical FAQ items helps readers find quick answers.',
    });
  } else {
    checks.push({
      id: 'faq',
      label: 'FAQ content',
      severity: 'pass',
      message: `${faq.length} valid FAQ item(s) configured.`,
    });
  }

  // 12. Tool CTA link
  const validToolCta = TOOL_ROUTE_OPTIONS.some((t) => t.path === input.relatedToolPath);
  checks.push(
    validToolCta
      ? {
          id: 'tool-cta',
          label: 'Relevant tool CTA',
          severity: 'pass',
          message: `Tool CTA points to ${input.relatedToolPath}.`,
        }
      : {
          id: 'tool-cta',
          label: 'Relevant tool CTA',
          severity: 'warning',
          message: 'Select a relevant AJN PDF tool CTA link for readers.',
        }
  );

  // 13. Misleading claims check
  const misleadingHit = MISLEADING_CLAIM_PATTERNS.some((re) => re.test(`${title}\n${metaDescription}\n${content}`));
  checks.push(
    misleadingHit
      ? {
          id: 'misleading-claims',
          label: 'No misleading claims',
          severity: 'warning',
          message: 'Avoid exaggerated claims like guaranteed rankings, unlimited file sizes, or always-lossless compression.',
        }
      : {
          id: 'misleading-claims',
          label: 'No misleading claims',
          severity: 'pass',
          message: 'No exaggerated or misleading claims flagged.',
        }
  );

  // 14. Template/boilerplate check
  const templateHit = TEMPLATE_BOILERPLATE_PATTERNS.some((re) => re.test(`${title}\n${content}`));
  checks.push(
    templateHit
      ? {
          id: 'no-boilerplate',
          label: 'Original non-template copy',
          severity: 'error',
          message: 'Detected placeholder or template boilerplate text. Replace with original practical writing.',
        }
      : {
          id: 'no-boilerplate',
          label: 'Original non-template copy',
          severity: 'pass',
          message: 'No placeholder or template boilerplate detected.',
        }
  );

  // 15. External images check
  const externalImages = [
    ...content.matchAll(/!\[[^\]]*\]\((https?:\/\/[^)]+)\)/gi),
    ...content.matchAll(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/gi),
  ];
  checks.push(
    externalImages.length > 0
      ? {
          id: 'no-external-images',
          label: 'No unapproved external images',
          severity: 'error',
          message: `Found ${externalImages.length} external image URL(s). Host assets locally instead of hotlinking external domains.`,
        }
      : {
          id: 'no-external-images',
          label: 'No unapproved external images',
          severity: 'pass',
          message: 'No unapproved external image URLs found.',
        }
  );

  const hasErrors = checks.some((c) => c.severity === 'error');
  const passedCount = checks.filter((c) => c.severity === 'pass').length;

  return {
    canPublish: !hasErrors,
    wordCount,
    passedCount,
    totalChecks: checks.length,
    checks,
  };
}
