export const CANONICAL_ORIGIN = 'https://www.ajnpdf.com' as const;

export const SITE_CONFIG = {
  name: 'AJN PDF',
  tagline: 'Free Online PDF Tools',
  domain: 'www.ajnpdf.com',
  url: CANONICAL_ORIGIN,
  email: 'ajnpdf1@gmail.com',
  ownerName: 'Anjan Kumar',
  ownerLocation: 'India',
  lastUpdated: 'December 4, 2026',
  lastUpdatedIso: '2026-12-04',
  adsensePublisherId: 'ca-pub-4495802176396975',
  /**
   * Manual ad units. Auto ads (switched on in the AdSense dashboard) work
   * without these. To add fixed units, create Display ad units in AdSense
   * and paste each unit's data-ad-slot number here; an empty value shows nothing.
   */
  adsEnabled: true,
  adSlots: {
    toolBetweenSections: '',
    toolBelowContent: '',
    blogInArticle: '',
    blogList: '',
  } as Record<'toolBetweenSections' | 'toolBelowContent' | 'blogInArticle' | 'blogList', string>,
  useGoogleCmp: false,
  socialLinks: {
    instagram: 'https://www.instagram.com/ajnpdf.in/',
    youtube: 'https://www.youtube.com/@AJNPDF',
    facebook: '',
    linkedin: '',
  },
  maxFileSizeBytes: 100 * 1024 * 1024, // 100 MB
  maxFileSizeLabel: '100 MB',
} as const;

export function toCanonicalUrl(path = '/'): string {
  const trimmed = path.trim();
  if (!trimmed || trimmed === '/') {
    return `${CANONICAL_ORIGIN}/`;
  }
  const withoutOrigin = trimmed.replace(/^https?:\/\/(www\.)?ajnpdf\.com/i, '');
  const withoutQueryOrHash = withoutOrigin.split(/[?#]/)[0];
  const normalizedPath = `/${withoutQueryOrHash.replace(/^\/+/, '').replace(/\/+$/, '')}`;
  return normalizedPath === '/' ? `${CANONICAL_ORIGIN}/` : `${CANONICAL_ORIGIN}${normalizedPath}`;
}

export type ToolId =
  | 'edit'
  | 'sign'
  | 'merge'
  | 'split'
  | 'compress'
  | 'organize'
  | 'rotate'
  | 'watermark'
  | 'page-numbers'
  | 'jpg-to-pdf'
  | 'pdf-to-jpg'
  | 'text-to-pdf'
  | 'resize-image'
  | 'fill-form'
  | 'scan'
  | 'protect'
  | 'unlock'
  | 'ocr'
  | 'repair'
  | 'crop'
  | 'compare';

export type ToolGroup = 'Edit & Sign' | 'Organize' | 'Optimize' | 'Convert' | 'Security';

export const TOOL_GROUPS: ToolGroup[] = ['Edit & Sign', 'Organize', 'Optimize', 'Convert', 'Security'];

export interface ToolSummary {
  id: ToolId;
  group: ToolGroup;
  isNew?: boolean;
  name: string;
  shortName: string;
  path: string;
  description: string;
  actionLabel: string;
}

export const TOOLS_LIST: ToolSummary[] = [
  {
    id: 'edit',
    group: 'Edit & Sign',
    isNew: true,
    name: 'Edit PDF',
    shortName: 'Edit PDF',
    path: '/edit-pdf',
    description: 'Add text, white-out, highlights, images and signatures to any PDF page.',
    actionLabel: 'Edit a PDF',
  },
  {
    id: 'sign',
    group: 'Edit & Sign',
    isNew: true,
    name: 'Sign PDF',
    shortName: 'Sign PDF',
    path: '/sign-pdf',
    description: 'Draw, type or upload your signature and place it anywhere on a PDF.',
    actionLabel: 'Sign a PDF',
  },
  {
    id: 'merge',
    group: 'Organize',
    name: 'Merge PDF',
    shortName: 'Merge PDF',
    path: '/merge-pdf',
    description: 'Combine multiple PDF documents into a single ordered file in your browser.',
    actionLabel: 'Merge PDFs',
  },
  {
    id: 'split',
    group: 'Organize',
    name: 'Split PDF',
    shortName: 'Split PDF',
    path: '/split-pdf',
    description: 'Extract specific page ranges or split every page into separate PDFs.',
    actionLabel: 'Split PDF',
  },
  {
    id: 'compress',
    group: 'Optimize',
    name: 'Compress PDF',
    shortName: 'Compress PDF',
    path: '/compress-pdf',
    description: 'Reduce PDF file size for email or portal uploads with custom size targets and best quality setup.',
    actionLabel: 'Compress PDF',
  },
  {
    id: 'jpg-to-pdf',
    group: 'Convert',
    name: 'JPG to PDF',
    shortName: 'JPG to PDF',
    path: '/jpg-to-pdf',
    description: 'Convert JPG, PNG, and WebP images into a cleanly formatted PDF.',
    actionLabel: 'Convert to PDF',
  },
  {
    id: 'pdf-to-jpg',
    group: 'Convert',
    name: 'PDF to JPG',
    shortName: 'PDF to JPG',
    path: '/pdf-to-jpg',
    description: 'Render every PDF page as a crisp 2x or 3x scale JPG image.',
    actionLabel: 'Convert to JPG',
  },
  {
    id: 'text-to-pdf',
    group: 'Convert',
    name: 'Text to PDF',
    shortName: 'Text to PDF',
    path: '/text-to-pdf',
    description: 'Convert typed or pasted plain text into a clean formatted PDF document.',
    actionLabel: 'Convert to PDF',
  },
  {
    id: 'organize',
    group: 'Organize',
    isNew: true,
    name: 'Organize PDF',
    shortName: 'Organize PDF',
    path: '/organize-pdf',
    description: 'Reorder, delete, duplicate and rotate pages with simple drag-free controls.',
    actionLabel: 'Organize pages',
  },
  {
    id: 'rotate',
    group: 'Organize',
    isNew: true,
    name: 'Rotate PDF',
    shortName: 'Rotate PDF',
    path: '/rotate-pdf',
    description: 'Rotate all pages or only the sideways ones and save the PDF permanently.',
    actionLabel: 'Rotate pages',
  },
  {
    id: 'watermark',
    group: 'Edit & Sign',
    isNew: true,
    name: 'Watermark PDF',
    shortName: 'Watermark PDF',
    path: '/watermark-pdf',
    description: 'Stamp text like CONFIDENTIAL or your name across every page.',
    actionLabel: 'Add watermark',
  },
  {
    id: 'page-numbers',
    group: 'Edit & Sign',
    isNew: true,
    name: 'Add Page Numbers',
    shortName: 'Page Numbers',
    path: '/add-page-numbers',
    description: 'Number every page with your choice of position, style and starting number.',
    actionLabel: 'Add page numbers',
  },
  {
    id: 'resize-image',
    group: 'Optimize',
    isNew: true,
    name: 'Resize Image to KB',
    shortName: 'Resize Image to KB',
    path: '/resize-image-to-kb',
    description: 'Shrink a photo or signature to an exact size like 20 KB or 50 KB for online forms.',
    actionLabel: 'Resize image',
  },
  {
    id: 'fill-form',
    group: 'Edit & Sign',
    isNew: true,
    name: 'Fill PDF Form',
    shortName: 'Fill Form',
    path: '/fill-pdf-form',
    description: 'Type into fillable PDF forms: text boxes, checkboxes, radio buttons and dropdowns.',
    actionLabel: 'Fill a form',
  },
  {
    id: 'scan',
    group: 'Convert',
    isNew: true,
    name: 'Scan to PDF',
    shortName: 'Scan to PDF',
    path: '/scan-to-pdf',
    description: 'Turn phone photos of paper into a clean, scanner-quality PDF.',
    actionLabel: 'Scan documents',
  },
  {
    id: 'protect',
    group: 'Security',
    isNew: true,
    name: 'Protect PDF',
    shortName: 'Protect PDF',
    path: '/protect-pdf',
    description: 'Lock a PDF with a password using strong AES-256 encryption.',
    actionLabel: 'Add a password',
  },
  {
    id: 'unlock',
    group: 'Security',
    isNew: true,
    name: 'Unlock PDF',
    shortName: 'Unlock PDF',
    path: '/unlock-pdf',
    description: 'Remove the password from a PDF you can open, and lift print or copy limits.',
    actionLabel: 'Remove password',
  },
  {
    id: 'ocr',
    group: 'Convert',
    isNew: true,
    name: 'OCR PDF',
    shortName: 'OCR PDF',
    path: '/ocr-pdf',
    description: 'Make scanned PDFs searchable and copy their text, including Hindi and Telugu.',
    actionLabel: 'Recognize text',
  },
  {
    id: 'crop',
    group: 'Organize',
    isNew: true,
    name: 'Crop PDF',
    shortName: 'Crop PDF',
    path: '/crop-pdf',
    description: 'Trim margins, borders, headers and footers without losing quality.',
    actionLabel: 'Crop PDF',
  },
  {
    id: 'compare',
    group: 'Edit & Sign',
    isNew: true,
    name: 'Compare PDF',
    shortName: 'Compare PDF',
    path: '/compare-pdf',
    description: 'See every word added or removed between two versions of a document.',
    actionLabel: 'Compare PDFs',
  },
  {
    id: 'repair',
    group: 'Optimize',
    isNew: true,
    name: 'Repair PDF',
    shortName: 'Repair PDF',
    path: '/repair-pdf',
    description: 'Fix damaged PDFs that will not open or show errors.',
    actionLabel: 'Repair PDF',
  },
];

export const NAV_LINKS = [
  { label: 'Home', path: '/' },
  { label: 'Blog', path: '/blog' },
  { label: 'About', path: '/about' },
  { label: 'Contact', path: '/contact' },
] as const;

export const TRUST_ITEMS = [
  'Files never leave your device',
  '100% free',
  'No signup',
  'Works on mobile',
] as const;
