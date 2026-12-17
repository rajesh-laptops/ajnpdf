import type { ToolId } from '../config/site';
import { EXTRA_TOOLS_CONTENT } from './toolsDataExtra';
import { NEW_TOOLS_CONTENT } from './toolsDataNew';

export interface ToolStep {
  title: string;
  description: string;
}

export interface ToolFaq {
  question: string;
  answer: string;
}

export interface ToolProblemFix {
  problem: string;
  fix: string;
}

export interface ToolContentData {
  id: ToolId;
  seoTitle: string;
  seoDescription: string;
  h1: string;
  subtitle: string;
  whatIsHeading: string;
  whatIsParagraphs: string[];
  howToHeading: string;
  steps: ToolStep[];
  whyUseHeading: string;
  whyUseParagraphs: string[];
  tipsHeading: string;
  tips: string[];
  limitationsHeading: string;
  limitations: string[];
  problemsHeading: string;
  problems: ToolProblemFix[];
  faqs: ToolFaq[];
}

const BASE_TOOLS_CONTENT: Record<'merge' | 'split' | 'compress' | 'jpg-to-pdf' | 'pdf-to-jpg' | 'text-to-pdf', ToolContentData> = {
  merge: {
    id: 'merge',
    seoTitle: 'Merge PDF Free Online – Combine PDFs | AJN PDF',
    seoDescription:
      'Combine multiple PDF files into one document free in your browser. Reorder pages and merge privately without uploading.',
    h1: 'Merge PDF',
    subtitle: 'Combine multiple PDFs into one clean document, ordered how you want.',
    whatIsHeading: 'What is Merge PDF and when do you need it',
    whatIsParagraphs: [
      'Merge PDF is a browser-based document combiner that joins two or more separate PDF files into one continuous PDF file. Instead of attaching five separate PDFs to an email or asking a recipient to open documents one by one, you produce a single packet that reads from the first cover page to the final appendix in the sequence you choose.',
      'Everyday tasks often leave related paperwork split across multiple files: a signed signature page scanned separately from a main contract, monthly utility bills downloaded as individual statements, a resume paired with a cover letter and work samples, or laboratory reports exported from different instruments. Combining those files into one document keeps pages together so nothing is overlooked when printing, archiving, or uploading to a single-file portal field.',
      'Under the hood, our merger loads each file you select into browser memory, inspects its header and page tree, renders a small first-page preview thumbnail using pdf.js, and copies the selected page dictionaries into a new container using pdf-lib. Because the page objects are copied directly rather than re-rendered as flat images, vector text, embedded fonts, and vector graphics inside each source page remain sharp.',
    ],
    howToHeading: 'How to merge PDF files in 4 steps',
    steps: [
      {
        title: 'Add your PDF documents',
        description:
          'Drag and drop two or more PDFs into the upload box above, or click Select PDF files to choose documents from your computer or phone.',
      },
      {
        title: 'Check previews and page counts',
        description:
          'Review the first-page thumbnail, file size, and page count displayed on each row to confirm you selected the right versions.',
      },
      {
        title: 'Arrange the file sequence',
        description:
          'Drag rows up or down—or tap the up and down arrow buttons on mobile—until the top-to-bottom list matches your desired page order.',
      },
      {
        title: 'Merge, preview, and save merged.pdf',
        description:
          'Click Merge PDFs to assemble the combined document in your browser, then preview the result, share it directly on supported devices, or click Download merged.pdf to save it.',
      },
    ],
    whyUseHeading: 'Why use AJN PDF to combine PDFs',
    whyUseParagraphs: [
      'When you combine documents on a server-based website, every file in your queue has to be uploaded over the internet to a remote computer, merged there, and downloaded back. With AJN PDF, the entire merge routine executes locally inside your browser tab. Your tax schedules, legal agreements, or personal records stay in your device memory and are never transmitted to an external server.',
      'Local execution also removes network upload delays and account registration barriers. You can add additional files to the queue with the Add PDFs button, remove a file you added by mistake, or reorder items on a touchscreen using dedicated arrow buttons. Once the combined file is generated, it downloads immediately as merged.pdf without watermarks.',
    ],
    tipsHeading: 'Tips for reliable results',
    tips: [
      'Glance at each first-page thumbnail and page count before clicking Merge PDFs so an older draft does not end up in your final packet.',
      'If one of your source PDFs contains extra pages you do not want to include, trim those pages out first using Split PDF before merging.',
      'Try to combine documents that share a similar page size (such as all A4 or all US Letter) if you plan to print the merged packet double-sided on paper.',
      'If your combined merged.pdf exceeds an email or portal size limit because of heavy scanned images, run the finished file through Compress PDF afterward.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Password-protected or encrypted PDFs cannot be merged directly. You must unlock the PDF in your viewer and save an unencrypted copy before adding it here.',
      'Each individual PDF file is limited to 100 MB, and total batch capacity depends on the available RAM in your browser tab (especially on mobile phones).',
      'Merge PDF orders whole files from top to bottom; it does not interleave single pages from Document A into the middle of Document B unless you split Document B first.',
      'Interactive XFA forms or digital cryptographic signatures inside source PDFs may be flattened or invalidated when pages are copied into a new PDF container.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'A file refuses to load because it is password protected.',
        fix: 'Encrypted PDFs block page copying until unlocked. Open the document in your desktop or mobile PDF viewer, enter the password, save or print an unencrypted copy, and add that unlocked file.',
      },
      {
        problem: 'Pages appear at different widths inside the merged PDF.',
        fix: 'Merging preserves the original dimensions of every source page—for example, a US Letter invoice followed by a wide presentation slide. Enable Fit to Printable Area in your print dialog if printing on fixed paper.',
      },
      {
        problem: 'Merging stalls when combining many large files on a phone.',
        fix: 'Mobile browsers allocate limited memory per tab. Close unneeded background tabs, keep individual files under 100 MB, or merge very large batches on a desktop computer.',
      },
    ],
    faqs: [
      {
        question: 'Are my PDF files uploaded to a server when I merge them?',
        answer:
          'No. All merging runs locally inside your browser memory using client-side JavaScript. Your documents stay on your device and are never sent over the internet.',
      },
      {
        question: 'Does merging PDFs reduce text sharpness?',
        answer:
          'No. AJN PDF copies original PDF page structures directly with pdf-lib rather than converting pages to images, so vector text and fonts keep their original clarity.',
      },
      {
        question: 'How many PDFs can I combine in one batch?',
        answer:
          'You need at least 2 PDF files to merge. There is no fixed upper file count limit, though each individual file must be 100 MB or smaller and fit within your device memory.',
      },
      {
        question: 'Can I reorder files on an iPhone or Android phone?',
        answer:
          'Yes. Every file row includes dedicated up and down arrow buttons alongside drag handles so organizing files on a touchscreen is straightforward.',
      },
      {
        question: 'What happens if I select a damaged or non-PDF file?',
        answer:
          'AJN PDF checks the file extension, size, and %PDF- header bytes as soon as you add a file and shows an inline error message if a file cannot be parsed.',
      },
      {
        question: 'Does Merge PDF add any watermark or cover page?',
        answer:
          'No. The downloaded merged.pdf contains only the pages from your selected files in the exact sequence you arranged.',
      },
    ],
  },
  split: {
    id: 'split',
    seoTitle: 'Split PDF Online Free – Extract Pages | AJN PDF',
    seoDescription:
      'Extract specific page ranges or split a PDF into individual files privately in your browser. Download as PDF or ZIP.',
    h1: 'Split PDF',
    subtitle: 'Preview pages and extract custom ranges, single pages, or fixed-size batches.',
    whatIsHeading: 'What is Split PDF and when do you need it',
    whatIsParagraphs: [
      'Split PDF divides a multi-page PDF document into smaller PDF files or extracts only the specific pages you need. Instead of sending an entire 70-page report, scanned packet, or manual when a recipient only needs three pages, you can pull out the exact section while leaving your original file unchanged.',
      'This tool supports three distinct modes so you can match the job in front of you. Extract page ranges lets you type page numbers or ranges like 1-3, 5, 8-10 (or click page thumbnails in the preview grid) and choose whether to receive separate PDFs in a ZIP archive or combine those ranges into one single PDF. Split every page turns an N-page document into N individual one-page PDFs named split-1.pdf through split-N.pdf. Split every N pages divides long uniform packets—such as back-to-back two-page invoices—into equal chunks.',
      'Like our merger, Split PDF uses pdf-lib inside your browser to copy original page objects into fresh PDF containers without re-encoding vector text into images. Simultaneously, pdf.js renders progressive visual thumbnails for up to the first 48 pages so you can confirm where sections start and end before splitting.',
    ],
    howToHeading: 'How to split a PDF in 4 steps',
    steps: [
      {
        title: 'Choose your PDF file',
        description:
          'Drop a single PDF up to 100 MB into the box above. AJN PDF counts the pages and renders visual thumbnails for up to the first 48 pages.',
      },
      {
        title: 'Select a splitting mode',
        description:
          'Choose Extract page ranges, Split every page, or Split every N pages using the mode tabs.',
      },
      {
        title: 'Pick your pages or interval',
        description:
          'Enter ranges like 1-3, 5, 8-10, click thumbnails directly to toggle pages, or enter how many pages belong in each chunk.',
      },
      {
        title: 'Split, preview, and download',
        description:
          'Click Split PDF. Single-file results can be previewed in the browser, shared, or saved directly as a PDF; multi-file results download together in a ZIP archive.',
      },
    ],
    whyUseHeading: 'Why use AJN PDF to extract PDF pages',
    whyUseParagraphs: [
      'Documents that need splitting frequently contain pages you specifically do not want to share—such as extra account statements, unrelated medical notes, or internal budget tables. Because AJN PDF performs all page extraction inside your local browser tab, the unshared pages never get uploaded to a remote server in the first place.',
      'Our range parser validates your input as you type: it catches out-of-bounds page numbers, reversed ranges like 8-4, zero values, and duplicate overlapping pages before you run the job. Visual thumbnail selection stays synchronized with the range text box so you can mix typing and clicking.',
    ],
    tipsHeading: 'Tips for reliable results',
    tips: [
      'Check the visual page thumbnails rather than relying only on printed page numbers in a book footer, since cover sheets and prefaces often shift PDF page indices.',
      'When extracting non-consecutive pages like 2, 5, 9-11 that belong together in one file, check Combine all selected ranges into one single PDF file before splitting.',
      'Use Split every N pages when dividing batch-scanned forms where every record is a fixed length (for example, 2 pages per employee or 4 pages per statement).',
      'If your PDF has more than 48 pages, the preview grid caps thumbnails at 48 to save browser memory, but you can still type any valid page number up to the final page in the range input.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Password-protected PDFs cannot be opened or split until you unlock them and save an unencrypted copy.',
      'The visual thumbnail preview grid displays up to the first 48 pages to prevent browser memory exhaustion on long documents, though range extraction works across all pages.',
      'Duplicate or overlapping page numbers in range mode (such as 1-3, 2-4) are rejected by the validator to avoid accidental repeated pages; enter non-overlapping ranges instead.',
      'Document-level bookmarks (outlines) and cryptographic digital signatures are not preserved when individual pages are extracted into new PDF containers.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'The range input shows a validation warning.',
        fix: 'Verify the total page count shown under your filename. Every number must be between 1 and the total page count, ranges must go from lower to higher (4-8, not 8-4), and ranges cannot overlap.',
      },
      {
        problem: 'I expected a single PDF, but received a ZIP archive.',
        fix: 'Entering multiple comma-separated ranges (like 1-2, 5-6) outputs one PDF per range inside a ZIP by default. Check Combine all selected ranges into one single PDF file if you want one combined PDF.',
      },
      {
        problem: 'I cannot open the downloaded ZIP file on my phone.',
        fix: 'Open the built-in Files app on iOS or Android, locate split-files.zip in Downloads, and tap it once to extract the individual split-1.pdf, split-2.pdf files.',
      },
    ],
    faqs: [
      {
        question: 'Does splitting a PDF keep original text and formatting intact?',
        answer:
          'Yes. Extracted pages are copied directly from the source PDF structure using pdf-lib, so vector text stays selectable and page dimensions stay unchanged.',
      },
      {
        question: 'How do I extract non-consecutive pages like pages 1, 4, and 7 through 9?',
        answer:
          'In Extract page ranges mode, type "1, 4, 7-9" into the input box or click those page thumbnails in the preview grid.',
      },
      {
        question: 'When does Split PDF download a single PDF versus a ZIP file?',
        answer:
          'Whenever your settings produce exactly one output PDF, it downloads directly as a .pdf file. Whenever two or more PDF files are generated, they are packaged into split-files.zip.',
      },
      {
        question: 'What happens if the last chunk in Split every N pages has fewer pages?',
        answer:
          'If you split a 10-page PDF every 3 pages, you receive three 3-page PDFs (pages 1-3, 4-6, 7-9) and a final 1-page PDF containing page 10.',
      },
      {
        question: 'Are extracted pages stored anywhere online?',
        answer:
          'No. Splitting runs strictly inside your browser memory and nothing is uploaded or saved on any server.',
      },
      {
        question: 'Why does a password-protected PDF fail to load?',
        answer:
          'PDF encryption blocks client-side scripts from reading page trees without credentials. Unlock the file in your PDF viewer first, then upload the unlocked version.',
      },
    ],
  },
  compress: {
    id: 'compress',
    seoTitle: 'Compress PDF Free – Reduce File Size | AJN PDF',
    seoDescription:
      'Reduce PDF file size right in your browser with Auto Best Quality presets or a custom KB/MB target size. Private, client-side, and free.',
    h1: 'Compress PDF',
    subtitle: 'Shrink oversized PDFs with Auto best quality presets or enter a custom target in KB or MB.',
    whatIsHeading: 'What is Compress PDF and when do you need it',
    whatIsParagraphs: [
      'Compress PDF reduces the byte size of image-heavy or scanned PDF documents so they fit within email attachment caps and online application portal limits. Phone camera scans, presentation exports, and high-DPI color documents often embed large uncompressed images that make a few pages weigh 15 MB or 30 MB.',
      'You need a PDF compressor whenever an upload form rejects your file for exceeding a size limit, or when sending documents over slow mobile connections. AJN PDF provides two flexible modes: an Auto mode equipped with a Best Quality setup (1.5x scale, 88% JPEG quality for sharp text and contracts), Balanced (1.0x scale, 72% quality), and Maximum Compression (0.7x scale, 50% quality), as well as an exact Manual Target Size mode where you can enter any desired ceiling in KB or MB.',
      'To shrink files reliably inside a web browser without calling an external server, our tool renders each page one at a time onto an HTML5 Canvas using pdf.js, encodes the canvas as a JPEG image with smart quality calibration, and places each compressed page image into a new PDF container at the original page dimensions using pdf-lib. If the newly built PDF is not smaller than your original file, the tool automatically discards the re-encoded version and returns your original bytes unchanged.',
    ],
    howToHeading: 'How to compress a PDF in 4 steps',
    steps: [
      {
        title: 'Select your PDF file',
        description:
          'Drop a PDF up to 100 MB into the upload area. AJN PDF displays the current file size and total page count.',
      },
      {
        title: 'Choose Auto or Manual target',
        description:
          'Pick Auto for our Best Quality setup (recommended for clarity), or switch to Manual and enter your target limit in KB or MB.',
      },
      {
        title: 'Compress locally in your browser',
        description:
          'Click Compress PDF. Pages are calibrated and processed sequentially in your browser memory with a live progress bar and a Cancel button.',
      },
      {
        title: 'Review savings, preview, and download',
        description:
          'Compare original size, new size, and percentage saved on the result screen, preview or share the compressed PDF, and save it to your device.',
      },
    ],
    whyUseHeading: 'Why use AJN PDF to shrink PDF files',
    whyUseParagraphs: [
      'Documents that need compressing for job portals, university admissions, banking, or government filings frequently contain private personal data. Because AJN PDF renders and rebuilds the entire file inside your local browser tab, your document never travels to a third-party server.',
      'Our compressor is also built to protect both your device memory and your file quality. It caps individual canvas dimensions at 4096 pixels, calibrates page rendering dynamically to hit manual targets without sacrificing unnecessary clarity, frees canvas memory after every single page, lets you cancel at any point, and never hands you a file that grew larger than what you started with.',
    ],
    tipsHeading: 'Tips for reliable results',
    tips: [
      'Use the Best Quality preset (1.5x scale, 88% quality) for important official paperwork, signed contracts, and certificates where maximum text sharpness is needed.',
      'When an upload portal specifies a strict cap (such as 200 KB or 1 MB), switch to Manual Target Size and enter the exact limit so the calibration engine targets that boundary.',
      'If you only need to submit a few pages from a long scanned PDF, remove the extra pages with Split PDF first—fewer pages lowers total file size immediately.',
      'Always keep your original uncompressed PDF file saved as a backup if you need selectable text or vector zooming later.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Text inside the compressed PDF becomes non-selectable and non-searchable because each page is rendered to a JPEG image canvas during compression.',
      'Already-small, text-only PDFs (such as a 60 KB Word export with no photos) usually cannot be made smaller by canvas rasterization; when that happens, the tool returns your original file unchanged.',
      'Hyperlinks, interactive form fields, bookmarks, and digital signatures are flattened when pages are converted into page images.',
      'Password-protected PDFs must be unlocked before compressing, and files larger than 100 MB are not accepted to prevent browser tabs from running out of memory.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'Text inside the downloaded PDF cannot be highlighted or copied.',
        fix: 'Browser-based compression works by rasterizing each page into a compressed JPEG image. Keep your original file for editing or text copying, and use the compressed copy specifically for size-limited uploads.',
      },
      {
        problem: 'The result screen says my PDF is already well-optimized.',
        fix: 'Pure vector text PDFs often weigh less than an equivalent JPEG image of the page. When re-encoding does not reduce byte size, AJN PDF returns your original PDF so you do not lose quality or gain size.',
      },
      {
        problem: 'Fine print looks blurry after using Maximum compression.',
        fix: 'Maximum compression downscales pages aggressively. Click Start over and select Auto Best Quality or enter a slightly higher manual target in KB/MB.',
      },
    ],
    faqs: [
      {
        question: 'Why does compressed output make text unselectable?',
        answer:
          'To reduce file size reliably inside the browser without server software, each PDF page is rendered onto an HTML5 Canvas and encoded as a JPEG image before being placed into a new PDF.',
      },
      {
        question: 'What happens if the compressed file turns out larger than my original?',
        answer:
          'AJN PDF compares the new byte count against your original file size. If the new PDF is equal or larger, it discards the new bytes and gives you back your original file with an informational notice.',
      },
      {
        question: 'How do Auto mode and Manual Target Size work?',
        answer:
          'Auto mode provides three presets: Best Quality (1.5x scale, 88% JPEG) for crisp text and official paperwork, Balanced (1.0x scale, 72% JPEG) for everyday sharing, and Maximum (0.7x scale, 50% JPEG) for tight upload caps. Manual mode lets you enter an exact target in KB or MB and calibrates page rendering to fit beneath that limit with the highest practical clarity.',
      },
      {
        question: 'Are my files sent to an external server during compression?',
        answer:
          'No. Both pdf.js page rendering and pdf-lib document creation happen strictly inside your browser tab.',
      },
      {
        question: 'Can I stop compression partway through a long document?',
        answer:
          'Yes. Click the Cancel button below the progress bar at any time to abort processing and return to the preset selection screen.',
      },
      {
        question: 'What is the maximum file size I can compress?',
        answer:
          'You can select PDF files up to 100 MB. Processing time depends on page count and your device processor.',
      },
    ],
  },
  'jpg-to-pdf': {
    id: 'jpg-to-pdf',
    seoTitle: 'JPG to PDF Converter Free Online | AJN PDF',
    seoDescription:
      'Turn JPG, PNG, and WebP photos into a clean PDF in your browser. Reorder, rotate, and pick page size and margins.',
    h1: 'JPG to PDF',
    subtitle: 'Turn JPG, PNG, and WebP images into a formatted, multi-page PDF document.',
    whatIsHeading: 'What is JPG to PDF and when do you need it',
    whatIsParagraphs: [
      'JPG to PDF converts one or more image files—including JPG/JPEG photographs, PNG screenshots, and WebP graphics—into a single multi-page PDF document. Attaching ten separate image files to an email or upload portal makes it hard for the recipient to read pages in order or print them cleanly; packaging them into one PDF places every image onto its own page in a fixed sequence.',
      'This tool is useful when you photograph paper receipts for an expense claim, capture pages of a signed form with a smartphone camera, combine desktop screenshots into a bug report, or lay out illustrations on standard paper sizes. You can choose A4 (210 × 297 mm), US Letter (8.5 × 11 inches), or Fit to image size, set Orientation to Auto, Portrait, or Landscape, and add No margin, Small margin (24 pt), or Big margin (48 pt).',
      'Inside your browser, our converter validates each image file’s magic-byte header, reads camera EXIF orientation using createImageBitmap where supported, fills a solid white background behind transparent PNG or WebP areas so dark graphics never turn invisible, downscales images larger than 3000 pixels on the long side to keep memory usage reasonable, and embeds each image into a new PDF page with pdf-lib.',
    ],
    howToHeading: 'How to convert JPG to PDF in 4 steps',
    steps: [
      {
        title: 'Add your images',
        description:
          'Drop JPG, PNG, or WebP files into the upload box or click Select images to pick photos from your device.',
      },
      {
        title: 'Reorder and rotate',
        description:
          'Drag image rows into your desired page order (or use the arrow buttons) and click the Rotate button on any sideways image to turn it 90 degrees.',
      },
      {
        title: 'Choose page size, orientation, and margin',
        description:
          'Select A4, US Letter, or Fit to image size; choose Auto, Portrait, or Landscape orientation; and pick No margin, Small margin, or Big margin.',
      },
      {
        title: 'Convert, preview, and download images.pdf',
        description:
          'Click Convert to PDF to build the document locally in your browser, then inspect the preview, share it, or save images.pdf to your device.',
      },
    ],
    whyUseHeading: 'Why use AJN PDF to convert images to PDF',
    whyUseParagraphs: [
      'Photos converted to PDF frequently include sensitive personal snapshots: ID cards, signed leases, medical bills, or tax receipts. Because AJN PDF decodes and embeds every image inside your local browser tab, your photos are never uploaded to a remote server.',
      'You can mix JPG, PNG, and WebP files in the same batch without converting formats beforehand. Each row shows the pixel dimensions, byte size, live rotation preview, and reorder controls so you can verify the exact page sequence before generating images.pdf.',
    ],
    tipsHeading: 'Tips for reliable results',
    tips: [
      'Choose A4 or US Letter with Small margin or Big margin when creating a document that someone will print on physical office paper.',
      'Choose Fit to image size with No margin when bundling full-screen screenshots or graphics intended strictly for viewing on a monitor or phone.',
      'Leave Orientation on Auto (match image) when your batch mixes tall portrait phone photos and wide landscape screenshots so each PDF page matches its image shape.',
      'If a batch of high-resolution phone photos produces a large PDF, you can pass the downloaded images.pdf through Compress PDF to shrink it further.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'JPG/JPEG, PNG, WebP and iPhone HEIC photos are supported (HEIC is converted to JPG on your device first). TIFF, GIF, BMP, and SVG files must be exported as JPG or PNG first.',
      'Very large images exceeding 3000 pixels on their longest side are automatically scaled down to 3000 pixels during conversion to prevent browser memory crashes.',
      'Transparent backgrounds in PNG and WebP files are flattened onto a white page background because the converter encodes normalized canvas images as JPEG or clean RGB embeds.',
      'The output PDF contains embedded images only; it does not run Optical Character Recognition (OCR) to turn photographed text into searchable text.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'A photographed page appears sideways in the list.',
        fix: 'Click the circular Rotate 90° button on that image row once, twice, or three times until the preview thumbnail stands upright before clicking Convert to PDF.',
      },
      {
        problem: 'Wide landscape photos have large white spaces above and below them.',
        fix: 'When Page size is A4 or US Letter and Orientation is locked to Portrait, wide images scale down to fit across the narrow sheet. Switch Orientation to Auto or Landscape, or choose Fit to image size.',
      },
      {
        problem: 'An iPhone HEIC photo takes a few seconds to appear.',
        fix: 'HEIC photos are converted to JPG on your device before they are added. The first HEIC file also downloads the converter, so allow a moment on slow connections; later photos are faster.',
      },
    ],
    faqs: [
      {
        question: 'Which image formats can I convert to PDF?',
        answer:
          'You can select JPG/JPEG, PNG, and WebP images, and combine all three formats inside the same PDF output.',
      },
      {
        question: 'Can I rotate individual images before building the PDF?',
        answer:
          'Yes. Every image row has a Rotate 90 degrees button that rotates that specific image clockwise and updates the thumbnail preview.',
      },
      {
        question: 'What is the difference between A4, US Letter, and Fit to image size?',
        answer:
          'A4 (595.28 × 841.89 pt) and US Letter (612 × 792 pt) place your images onto standard printable paper sizes, while Fit to image size creates a custom PDF page matching each image’s dimensions.',
      },
      {
        question: 'Are my photos uploaded to a server during conversion?',
        answer:
          'No. All image decoding, canvas rotation, and PDF assembly run locally inside your browser tab.',
      },
      {
        question: 'How are transparent PNG images handled?',
        answer:
          'AJN PDF fills a white background behind transparent PNG and WebP images so dark text or line art remains clearly visible on the PDF page.',
      },
      {
        question: 'What is the maximum image file size allowed?',
        answer:
          'Each individual image file can be up to 100 MB, and images larger than 3000px on their longest edge are downscaled automatically for smooth performance.',
      },
    ],
  },
  'pdf-to-jpg': {
    id: 'pdf-to-jpg',
    seoTitle: 'PDF to JPG Converter Free – High-Res | AJN PDF',
    seoDescription:
      'Convert PDF pages into crisp 2x or 3x scale JPG images right in your browser. Download individual pages or all pages as a ZIP archive.',
    h1: 'PDF to JPG',
    subtitle: 'Render every page of your PDF into crisp 2x or 3x scale JPG images ready to download.',
    whatIsHeading: 'What is PDF to JPG and when do you need it',
    whatIsParagraphs: [
      'PDF to JPG renders every page of a PDF document into a standalone JPEG image file (named page-1.jpg, page-2.jpg, and so on). While PDFs work well for multi-page printing and document archiving, many platforms—including social media feeds, website image galleries, chat apps, and slide editors—require standard .jpg image files rather than PDF documents.',
      'Instead of taking manual screen captures that crop margins unevenly or capture low-resolution monitor pixels, PDF to JPG uses Mozilla’s pdf.js engine inside your browser to rasterize each page onto an HTML5 Canvas. You can choose between Normal quality (2x scale, 85% JPEG encoding for lighter web files) and High quality (3x scale, 95% JPEG encoding for sharper text, charts, and fine lines).',
      'Once conversion completes, every rendered page appears in an interactive preview grid showing its exact pixel dimensions and file size. You can download just the single page you need with its individual Download page-N.jpg button, share it on supported devices, or download the entire document at once packaged inside pdf-images.zip.',
    ],
    howToHeading: 'How to convert PDF to JPG in 4 steps',
    steps: [
      {
        title: 'Select your PDF document',
        description:
          'Drop a PDF up to 100 MB into the upload box above or click Select PDF file to choose one from your device.',
      },
      {
        title: 'Choose Normal or High quality',
        description:
          'Pick Normal quality (2x scale, 85% JPEG) for lighter web images or High quality (3x scale, 95% JPEG) for sharper text and charts.',
      },
      {
        title: 'Render pages in your browser',
        description:
          'Click Convert to JPG. Each page renders sequentially at your chosen resolution with a live progress indicator and Cancel button.',
      },
      {
        title: 'Download single JPGs or a ZIP',
        description:
          'Save individual rendered pages directly from the preview grid, or click Download all as ZIP (pdf-images.zip) to save every page.',
      },
    ],
    whyUseHeading: 'Why use AJN PDF to convert PDF pages to JPG',
    whyUseParagraphs: [
      'Converting internal presentation slides, certificates, financial charts, or identity documents on an external web server requires uploading the entire PDF first. AJN PDF renders every page locally in your browser memory—no file is ever sent to a remote backend, and all generated Blob URLs are revoked automatically when you reset or close the tab.',
      'To keep browser tabs stable on large page sizes, the renderer caps the longest side of any rendered canvas at 4096 pixels, releases canvas memory immediately after encoding each page, and yields between pages so your browser remains responsive.',
    ],
    tipsHeading: 'Tips for reliable results',
    tips: [
      'Choose High quality (3x scale, 95% JPEG) when converting PDFs that contain small body text, dense tables, or thin diagram lines.',
      'Choose Normal quality (2x scale, 85% JPEG) when converting photo-heavy brochures or posters where smaller kilobyte size matters more than ultra-high resolution.',
      'If you only need JPG images for two or three pages out of a 60-page PDF, extract those pages with Split PDF first so you do not have to wait for all 60 pages to render.',
      'On smartphones, tapping the individual Download page-N.jpg button beneath the page you need saves that image directly without requiring you to unzip an archive.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'PDF to JPG always renders every page in the uploaded PDF sequentially; to convert only a subset of pages from a very long document without waiting, split the PDF first.',
      'Maximum rendered canvas dimension is capped at 4096 pixels on the longest edge to prevent browser canvas allocation failures on oversized architectural or poster PDFs.',
      'JPEG does not support transparent backgrounds; any transparent regions in the PDF are rendered onto a solid white background.',
      'Password-protected PDFs cannot be rendered until you unlock them and save an unencrypted copy.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'Converting a long 80-page PDF takes a while on mobile.',
        fix: 'Rendering 80 pages at 2x resolution happens one page at a time on your device CPU. Click Cancel, use Split PDF to extract only the pages you need as images, or switch to Normal quality.',
      },
      {
        problem: 'Transparent PDF backgrounds appear white in the downloaded JPG.',
        fix: 'The JPEG standard has no alpha transparency channel. AJN PDF fills the canvas with white before rendering so dark text never turns black-on-black.',
      },
      {
        problem: 'An encrypted PDF shows a password-protected error message.',
        fix: 'Open the PDF in your viewer, enter the password, export or print an unencrypted copy, and select that unlocked PDF here.',
      },
    ],
    faqs: [
      {
        question: 'At what resolution are the JPG images rendered?',
        answer:
          'Normal quality renders pages at 2x scale and High quality renders at 3x scale relative to standard PDF point dimensions (up to a 4096-pixel maximum side cap), producing sharp images for slides, printing, and web sharing.',
      },
      {
        question: 'Can I download just one specific page as a JPG without downloading a ZIP?',
        answer:
          'Yes. After rendering finishes, every page appears in a grid with its own Download page-N.jpg button alongside the top Download all as ZIP button.',
      },
      {
        question: 'What is the difference between Normal and High quality?',
        answer:
          'Normal renders at 2x scale and 85% JPEG quality for lighter web files, whereas High renders at 3x scale and 95% JPEG quality for sharper lettering, charts, and fine lines.',
      },
      {
        question: 'Is my PDF uploaded anywhere to generate the JPG files?',
        answer:
          'No. Rendering uses pdf.js and HTML5 Canvas directly inside your browser tab, and no data leaves your device.',
      },
      {
        question: 'What is the ZIP file named when I download all pages?',
        answer:
          'Multi-page downloads are packaged into pdf-images.zip containing page-1.jpg, page-2.jpg, and so on in numeric order.',
      },
      {
        question: 'Does PDF to JPG work on both text PDFs and scanned PDFs?',
        answer:
          'Yes. Any standard, unencrypted PDF page that pdf.js can render in your browser will convert cleanly into a JPG image.',
      },
    ],
  },
  'text-to-pdf': {
    id: 'text-to-pdf',
    seoTitle: 'Text to PDF Converter Free Online | AJN PDF',
    seoDescription:
      'Convert typed or pasted plain text into a clean, formatted PDF document free in your browser. Select fonts, margins, page sizes, and page numbers.',
    h1: 'Text to PDF',
    subtitle: 'Paste or type text and turn it into a clean PDF in your browser.',
    whatIsHeading: 'What is a text to PDF converter and when do you need it',
    whatIsParagraphs: [
      'A text to PDF converter is a browser-based utility that transforms raw, unformatted text—whether typed directly into a text box or loaded from a plain text .txt file—into a professional, structured PDF document. Instead of opening a heavy word processor or dealing with formatting incompatibilities when sharing notes, code snippets, drafts, or recipes, a dedicated text-to-PDF tool produces a clean document instantly.',
      'You need a text to PDF converter whenever you have raw notes copied from a web browser, meeting transcripts, programming code logs, journal entries, or draft outlines that you want to save, print, or share as a universally readable PDF. Standard text editors often save files in proprietary formats or leave styling inconsistent across different operating systems, whereas a PDF locks typography and layout exactly as intended.',
      'Inside AJN PDF, our text-to-PDF generator executes entirely client-side using pdf-lib. It normalizes line breaks, handles custom margins, embeds standard fonts (Helvetica, Times, or Courier), and performs two-pass pagination with centered footer page numbers—all without uploading your text to any external server.',
    ],
    howToHeading: 'How to convert text to PDF in 4 steps',
    steps: [
      {
        title: 'Type, paste, or load text',
        description:
          'Type or paste your text of any length into the large textarea above, or click Load a .txt file to import a local plain text document.',
      },
      {
        title: 'Customize page and typography options',
        description:
          'Set a document title, pick A4 or US Letter page size, adjust margins, and choose your preferred font family, size, line spacing, and alignment.',
      },
      {
        title: 'Generate PDF locally',
        description:
          'Click Convert to PDF. The browser formats lines, wraps words, and paginates the document in local memory with a progress indicator.',
      },
      {
        title: 'Preview, share, and download',
        description:
          'Inspect the first-page thumbnail or full-screen PDF preview, share the file on supported devices, or download your finished PDF immediately.',
      },
    ],
    whyUseHeading: 'Why use AJN PDF to convert text to PDF',
    whyUseParagraphs: [
      'Drafts, journal entries, personal notes, and meeting minutes frequently contain private, sensitive information that you do not want transmitted across the internet to a remote server. Because AJN PDF processes all text formatting and PDF compilation inside your local browser tab, your words never leave your device.',
      'Our tool also gives you granular control over typography and layout without cluttering your screen: you can enable centered page numbers ("Page X of Y"), add optional header and footer text repeated across pages, and convert long documents with no character cap using background chunk yielding so your browser tab stays responsive.',
    ],
    tipsHeading: 'Tips for best results',
    tips: [
      'Use the Sans (Helvetica) font with 11pt size and 1.25 line spacing for clean, modern reading on digital screens and general documents.',
      'Switch to Monospace (Courier) when converting programming code snippets, log files, or ASCII tables where fixed character alignment matters.',
      'Add a clear document title; it appears prominently as a bold heading at the top of page 1 and automatically names your downloaded PDF file.',
      'Keep paragraphs and line breaks intentional; the text engine preserves blank lines as paragraph spacing and wraps long sentences automatically.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Images, tables, and rich text styling (such as bold or italic formatting within body text) are not supported since this tool processes plain text input.',
      'Complex non-Latin scripts (like Devanagari or Telugu) have limited font shaping support in basic client-side PDF libraries; please check the visual preview before sharing.',
      'Emoji characters and unmapped special glyphs are replaced with question marks to prevent PDF rendering errors.',
      'Because conversion runs locally inside your browser tab, extremely long documents depend on your device memory and may take extra seconds to wrap and paginate.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'The text area is empty or shows an amber validation message.',
        fix: 'Please enter or paste some text into the textarea, or load a valid .txt file before clicking Convert to PDF.',
      },
      {
        problem: 'A .txt file upload is rejected as unsupported.',
        fix: 'Ensure your file has a .txt extension and is encoded in standard UTF-8 plain text format.',
      },
      {
        problem: 'Long sentences run off the edge of the page.',
        fix: 'The built-in word wrapper automatically measures and wraps lines against the margin, but words without spaces longer than a line are wrapped character-by-character.',
      },
    ],
    faqs: [
      {
        question: 'Is my text uploaded to a server when I convert it to PDF?',
        answer: 'No. All text processing and PDF generation happen 100% locally inside your browser memory.',
      },
      {
        question: 'What file formats can I load into the converter?',
        answer: 'You can type or paste text directly with no character limit, or load local UTF-8 plain text files with a .txt extension.',
      },
      {
        question: 'Can I include page numbers on every page?',
        answer: 'Yes. You can toggle page numbers on or off; when enabled, a centered "Page X of Y" footer appears automatically.',
      },
      {
        question: 'What fonts are available for the PDF output?',
        answer: 'You can choose between Sans (Helvetica), Serif (Times New Roman), and Monospace (Courier).',
      },
      {
        question: 'How many characters can I convert in one document?',
        answer: 'There is no fixed character limit. Long texts are processed in chunks with background yielding to keep your browser responsive.',
      },
      {
        question: 'Does Text to PDF add any watermark to the document?',
        answer: 'No. Your downloaded PDF contains only your text, optional header/footer, and page numbers without watermarks.',
      },
    ],
  },
};

export const TOOLS_CONTENT: Record<ToolId, ToolContentData> = {
  ...BASE_TOOLS_CONTENT,
  ...EXTRA_TOOLS_CONTENT,
  ...NEW_TOOLS_CONTENT,
};
