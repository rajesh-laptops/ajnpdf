import type { ToolContentData } from './toolsData';

type ExtraId =
  | 'edit'
  | 'sign'
  | 'organize'
  | 'rotate'
  | 'watermark'
  | 'page-numbers'
  | 'resize-image'
  | 'fill-form'
  | 'scan'
  | 'protect'
  | 'unlock'
  | 'ocr';

export const EXTRA_TOOLS_CONTENT: Record<ExtraId, ToolContentData> = {
  edit: {
    id: 'edit',
    seoTitle: 'Edit PDF Text Online Free – Change Any Text, Even Scans | AJN PDF',
    seoDescription:
      'Edit the existing text in any PDF free in your browser: tap a word and type. Scanned pages and tables work too with built-in OCR. No upload, no sign-up, works on mobile.',
    h1: 'Edit PDF',
    subtitle: 'Tap any text and type to change it, even on scanned pages. No converting to Word, nothing uploaded.',
    whatIsHeading: 'What Edit PDF does and when you need it',
    whatIsParagraphs: [
      'Edit PDF changes the text that is already in your document, right where it sits. Tap a word, a line or a table cell and type the correction: the editor matches the original font style, size and color, and when you download, the old words are deleted from the file and your new text is written in their place. You never have to convert the PDF to Word and back.',
      'It also works on scanned documents and photos saved as PDF. Built-in text recognition (OCR) reads the page on your device, finds each word and table cell, and lets you edit them like normal text. It measures how bold, how large and what style (serif or sans) the scanned letters are, so a corrected amount or name blends into the scan.',
      'People use it to fix a wrong date or amount on an invoice, update a name on a certificate draft, correct a typo in a resume exported as PDF, change values in a scanned table, replace a word everywhere with Find & Replace, add notes, images and signatures, and black out private details with secure redaction.',
    ],
    howToHeading: 'How to edit text in a PDF in 4 steps',
    steps: [
      {
        title: 'Open your PDF',
        description: 'Drop a PDF into the box above or tap Select PDF file. The editor opens full screen. Scanned pages are recognized automatically.',
      },
      {
        title: 'Tap the text you want to change',
        description: 'Blue boxes are PDF text, violet boxes are scanned (OCR) text and cyan boxes are table cells. Tap one and type. Use Find & Replace to change a word everywhere.',
      },
      {
        title: 'Add anything else',
        description: 'Add new text, images, a drawn signature, highlights, shapes, links or a secure redaction. Rotate, reorder, copy or delete pages from the page toolbar.',
      },
      {
        title: 'Download the edited PDF',
        description: 'Tap Download PDF. The new file is built and checked on your device. Your edits are kept on this device until you download, so you can continue later.',
      },
    ],
    whyUseHeading: 'Why edit PDFs with AJN PDF',
    whyUseParagraphs: [
      'Many free editors only paste a white box and new text on top, which leaves the old words hidden inside the file where anyone can copy them back out. AJN PDF removes the replaced text from the page itself and writes your new text as real, searchable PDF text in the closest matching font, so the result is clean when someone copies, searches or prints it.',
      'Everything runs inside your browser tab, including OCR. Contracts, bank letters, certificates and ID documents never leave your device, there is no upload wait on slow mobile data, and no account is needed. The editor is built for phones first, with a full-screen workspace, large touch targets and a bottom panel for text style and OCR options.',
    ],
    tipsHeading: 'Tips for clean, professional edits',
    tips: [
      'Tap a line, then select all its text and type the full new line. The editor keeps the original font, size and color automatically.',
      'On scanned pages choose the document language (English, Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi or Bengali) in Options, then tap Scan again.',
      'Use Scan + Table editing for scanned tables: each cell becomes one editable box that stays inside its borders.',
      'Use Find & Replace (the search icon) to change a name, date or amount everywhere in the document at once.',
      'Use Secure redact, not White-out, for passwords, account numbers and other secrets.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Edited text reuses the PDF’s own embedded font when every character you type is in it. Otherwise the closest available font is used and matched in size, weight and width; the editor shows which happened.',
      'Text that runs at an angle, and text inside some complex layers, can be covered and retyped but not edited in place.',
      'OCR is very accurate on clear scans. Low-quality photos may need a word or two corrected by hand, and the editor leaves unreadable words blank instead of guessing.',
      'New text in Hindi, Telugu and other Indian scripts is drawn as a sharp image so it always displays correctly, with an invisible text copy behind it so it can still be searched and copied.',
      'Secure redaction turns the affected page into an image so nothing under the black box can be recovered.',
      'Password-protected PDFs must be unlocked first with Unlock PDF.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'A scanned page shows no editable boxes.',
        fix: 'Wait a few seconds for recognition to finish, or tap Scan. If the document is not in English, pick its language in Options and scan again.',
      },
      {
        problem: 'My replacement text is much longer than the original.',
        fix: 'Longer text extends to the right margin at the same size and is condensed only if it still does not fit. For big changes, delete the line and add a new text box.',
      },
      {
        problem: 'Pages take a while to appear on my phone.',
        fix: 'Very large or image-heavy PDFs need more memory. Close other tabs, or compress the PDF first with Compress PDF and then edit it.',
      },
    ],
    faqs: [
      {
        question: 'Can I change the existing text in my PDF?',
        answer:
          'Yes. Tap any text and type. On download the original words are removed from the page and your new text is written as real PDF text in a matching font, so the old text cannot be copied back out.',
      },
      {
        question: 'Can I also edit Word, Excel or PowerPoint files?',
        answer:
          'Yes. Drop a .docx, .xlsx or .pptx file into the same box. Text, formatting, tables, cells with formulas, slides and pictures are edited in the original file and downloaded in the same format. Charts in Excel files are not kept, and the editor tells you before you download.',
      },
      {
        question: 'Can I edit a scanned PDF?',
        answer:
          'Yes. The built-in OCR reads scanned pages on your device and makes every word and table cell editable. Recognized pages also become searchable in the downloaded file.',
      },
      {
        question: 'Is it really free to edit PDFs here?',
        answer: 'Yes. Editing, OCR and downloading are free, with no watermark added to your file and no account required.',
      },
      {
        question: 'Are my files uploaded when I edit them?',
        answer: 'No. The PDF is opened, recognized and saved inside your browser on your own device. Nothing is sent to a server.',
      },
      {
        question: 'Can I type in Hindi or Telugu?',
        answer:
          'Yes. Type in any language your keyboard supports. Text in Indian scripts is saved as a sharp image of exactly what you typed, plus an invisible text layer, so it displays correctly everywhere and can still be found with search.',
      },
      {
        question: 'Does editing work on Android and iPhone?',
        answer: 'Yes. The editor works in Chrome, Safari, Edge and Firefox on phones, tablets and computers.',
      },
    ],
  },
  sign: {
    id: 'sign',
    seoTitle: 'Sign PDF Online Free – Draw or Type Signature | AJN PDF',
    seoDescription:
      'Sign PDF documents free in your browser. Draw, type or upload your signature, place it on any page and download. No upload, no account.',
    h1: 'Sign PDF',
    subtitle: 'Draw, type or upload your signature and place it on any page in seconds.',
    whatIsHeading: 'What Sign PDF does and when you need it',
    whatIsParagraphs: [
      'Sign PDF adds your handwritten-style signature to a PDF without printing, signing on paper and scanning it back in. You create your signature once — by drawing it with a finger, mouse or stylus, typing your name in a handwriting style, or uploading a photo of your signature — and then tap the signature line in the document to place it.',
      'It covers everyday paperwork: rental agreements, offer letters, school consent forms, vendor invoices, delivery receipts, NDAs and internal approvals. You can also add the date and your printed name next to the signature, and place initials on several pages of a longer agreement.',
      'The signature is added as an image on the page, which is how most people sign documents electronically for informal and business use. It is not a certificate-based digital signature; if a bank or government portal specifically asks for a DSC or Aadhaar eSign, use the provider they name.',
    ],
    howToHeading: 'How to sign a PDF in 4 steps',
    steps: [
      {
        title: 'Open the PDF to sign',
        description: 'Drop the document into the box above or tap Select PDF file. All pages appear so you can find the signature line.',
      },
      {
        title: 'Create your signature',
        description: 'Draw it in the pad, type your name and pick a handwriting style, or upload a photo of your signature on white paper.',
      },
      {
        title: 'Place and resize it',
        description: 'Tap the page where you want to sign. Drag the signature onto the line and use the corner handle to adjust its size. Add the date as text if needed.',
      },
      {
        title: 'Save the signed PDF',
        description: 'Tap Save signed PDF to build the file on your device, then download it or share it straight to email or WhatsApp.',
      },
    ],
    whyUseHeading: 'Why sign with AJN PDF',
    whyUseParagraphs: [
      'Documents that need a signature are usually the most sensitive ones you own: contracts, salary letters, identity forms. AJN PDF signs them entirely inside your browser, so the document and your signature image never leave your phone or computer.',
      'There are no envelopes, credits or sign-up walls. Open the page, sign, download. Drawn signatures are captured with smooth, pressure-free strokes and a transparent background, so they sit naturally on top of printed signature lines.',
    ],
    tipsHeading: 'Tips for a natural-looking signature',
    tips: [
      'Draw slowly and larger than you need; you can shrink it on the page and it will look smoother.',
      'Use dark blue or black ink color to match how signatures look on printed documents.',
      'When uploading a photo of your signature, sign on plain white paper in good light so the background can be removed cleanly.',
      'For multi-page agreements, place your initials at the bottom of each page and your full signature on the last page.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Signatures are added as images. This is an electronic signature for everyday use, not a certificate-based digital signature (DSC) or Aadhaar eSign.',
      'Signing a PDF that already has a certified digital signature may break that existing signature, because the file is saved as a new copy.',
      'Your signature is not saved on any server. If you clear your browser, create it again next time.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'The uploaded signature has a grey background.',
        fix: 'Photograph the signature on bright white paper without shadows. The tool removes near-white pixels, so a clean white background gives a transparent result.',
      },
      {
        problem: 'The drawn signature looks shaky on a laptop touchpad.',
        fix: 'Use the Type option and choose a handwriting style, or draw on a phone with your finger, where strokes are much smoother.',
      },
      {
        problem: 'The recipient asks for a digital signature certificate.',
        fix: 'Some government and banking portals require a DSC or Aadhaar eSign. Use the service they specify for those documents.',
      },
    ],
    faqs: [
      {
        question: 'Is an electronic signature like this legally valid?',
        answer:
          'Many everyday agreements accept electronic signatures, but rules depend on the document type and your country. For property, court or government filings, check what form of signature is required. AJN PDF does not provide legal advice.',
      },
      {
        question: 'Is my signature stored anywhere?',
        answer: 'No. It is created and used only in your browser tab and is not uploaded or kept on any server.',
      },
      {
        question: 'Can I sign on my phone?',
        answer: 'Yes. Drawing with a finger on a phone screen is one of the easiest ways to create a natural signature.',
      },
      {
        question: 'Can I add the date next to my signature?',
        answer: 'Yes. Use the Date button to drop today’s date as text, then move it next to your signature.',
      },
      {
        question: 'Can more than one person sign the same PDF?',
        answer: 'Yes. Each person can open the signed PDF here and add their own signature before passing it on.',
      },
    ],
  },

  organize: {
    id: 'organize',
    seoTitle: 'Organize PDF Pages Free – Reorder, Delete, Rotate | AJN PDF',
    seoDescription:
      'Reorder, delete, duplicate and rotate PDF pages free in your browser. See every page as a thumbnail and save a clean new PDF. No upload.',
    h1: 'Organize PDF',
    subtitle: 'Reorder, delete, duplicate and rotate pages with a clear thumbnail view.',
    whatIsHeading: 'What Organize PDF does and when you need it',
    whatIsParagraphs: [
      'Organize PDF shows every page of your document as a thumbnail so you can fix the page order, remove pages you do not need, duplicate a page and turn sideways pages the right way up — all before saving one clean PDF. It is the quickest way to tidy a scan that came out in the wrong order or to trim a long report down to the pages that matter.',
      'Common jobs include moving a signature page to the end, deleting blank pages produced by a double-sided scanner, removing cover sheets before submitting a form, placing an annexure straight after the page that refers to it, and rotating landscape tables so they read correctly.',
      'Pages are copied as they are, not converted to images, so text stays sharp and selectable, links keep working and the file size stays close to the original.',
    ],
    howToHeading: 'How to organize PDF pages in 4 steps',
    steps: [
      { title: 'Open your PDF', description: 'Drop a PDF into the box above or tap Select PDF file. A thumbnail appears for every page.' },
      {
        title: 'Rearrange pages',
        description: 'Use the left and right arrows on each page to move it one place, or Move to start and Move to end for big jumps.',
      },
      {
        title: 'Delete, duplicate or rotate',
        description: 'Tap the bin to remove a page, the copy icon to duplicate it and the rotate icon to turn it 90 degrees. Undo restores the previous state.',
      },
      { title: 'Save the new PDF', description: 'Tap Save organized PDF, then preview, share or download the result.' },
    ],
    whyUseHeading: 'Why organize PDFs with AJN PDF',
    whyUseParagraphs: [
      'Reordering a document usually means uploading it to a website and waiting for page previews to come back. Here every thumbnail is drawn by your own browser, so even confidential files stay on your device and previews appear as fast as your phone can render them.',
      'Controls are buttons rather than fiddly drag-and-drop, which makes them reliable on small touch screens and accessible with a keyboard.',
    ],
    tipsHeading: 'Tips for reliable results',
    tips: [
      'Check thumbnails closely before deleting near-blank pages, as very light pages may still contain faint text.',
      'If you only need a few pages out of a long file, Split PDF with a page range can be faster.',
      'To combine pages from several files, merge them first with Merge PDF, then organize the merged file here.',
      'Rotate pages here rather than in your viewer, because viewer rotation is usually not saved into the file.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Previews are shown for up to 300 pages; larger documents should be split into parts first.',
      'Bookmarks (outline entries) from the original file are not carried into the reorganized PDF.',
      'Password-protected PDFs must be unlocked before their pages can be rearranged.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      {
        problem: 'Thumbnails appear slowly for a large scan.',
        fix: 'Each page is a large image that your device has to draw. Wait for the previews to finish, or compress the PDF first to speed things up.',
      },
      {
        problem: 'I deleted the wrong page.',
        fix: 'Tap Undo to bring it back. Nothing is saved until you tap Save organized PDF.',
      },
      {
        problem: 'A page still looks sideways after saving.',
        fix: 'Some PDF viewers remember their own rotation. Close and reopen the file, or rotate that page once more here and save again.',
      },
    ],
    faqs: [
      { question: 'Will organizing reduce the quality of my PDF?', answer: 'No. Pages are copied directly, so text and images keep their original quality.' },
      { question: 'Can I delete several pages at once?', answer: 'Yes. Tick the pages you want to remove and use Delete selected.' },
      { question: 'Is my PDF uploaded?', answer: 'No. Everything happens inside your browser on your device.' },
      { question: 'Can I add pages from another PDF?', answer: 'Merge the two files with Merge PDF first, then reorder the combined pages here.' },
      { question: 'Does it work on mobile?', answer: 'Yes. All controls are large buttons designed for phones and tablets.' },
    ],
  },

  rotate: {
    id: 'rotate',
    seoTitle: 'Rotate PDF Online Free – Turn Pages Permanently | AJN PDF',
    seoDescription:
      'Rotate PDF pages free in your browser. Turn all pages or just sideways ones by 90 or 180 degrees and save permanently. No upload, works on mobile.',
    h1: 'Rotate PDF',
    subtitle: 'Turn sideways or upside-down pages the right way and save the change permanently.',
    whatIsHeading: 'What Rotate PDF does and when you need it',
    whatIsParagraphs: [
      'Rotate PDF fixes pages that open sideways or upside down. You can rotate every page at once or only the pages that need it, by 90 degrees clockwise, 90 degrees anticlockwise or 180 degrees, and then save the corrected document.',
      'Scanners and phone camera apps often save landscape pages, receipts or ID cards in the wrong orientation. Rotating them inside a viewer usually changes only how you see the file on that one device; the person you send it to still gets a sideways page. Rotating here writes the new orientation into the PDF itself, so it opens correctly everywhere.',
      'Rotation is stored as page information rather than by redrawing the page, so the text, images and file size stay the same.',
    ],
    howToHeading: 'How to rotate a PDF in 4 steps',
    steps: [
      { title: 'Open your PDF', description: 'Drop a PDF into the box above or tap Select PDF file to see all pages.' },
      { title: 'Rotate all pages', description: 'Use Rotate all left, right or 180° to turn the whole document in one tap.' },
      { title: 'Or fix single pages', description: 'Tap the rotate button on any individual page thumbnail to turn only that page.' },
      { title: 'Save and download', description: 'Tap Save rotated PDF, then download or share the corrected file.' },
    ],
    whyUseHeading: 'Why rotate PDFs with AJN PDF',
    whyUseParagraphs: [
      'Rotation runs entirely in your browser, so private scans such as ID cards, bank statements and medical reports never leave your device. There is no waiting for uploads and no daily limit.',
      'Live thumbnails show exactly how each page will look before you save, so you can be confident every page faces the right way.',
    ],
    tipsHeading: 'Tips for reliable results',
    tips: [
      'If only a few pages are sideways, rotate them individually rather than the whole file.',
      'Use 180° for pages that were scanned upside down.',
      'After rotating, use Organize PDF if pages are also in the wrong order.',
      'If your PDF is large, compress it after rotating to make it easier to email.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Rotation is in steps of 90 degrees. Slightly crooked scans cannot be straightened by a few degrees here.',
      'Previews are limited to the first 300 pages.',
      'Password-protected PDFs must be unlocked before rotating.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'The page still opens sideways.', fix: 'Your viewer may remember its own rotation. Reopen the file or try another viewer; the rotation is saved in the PDF.' },
      { problem: 'Every page rotated but I wanted only one.', fix: 'Use Reset, then rotate only the page you need using its own button.' },
      { problem: 'The file will not open.', fix: 'If the PDF is password protected, unlock it first. If it is damaged, try re-downloading the original.' },
    ],
    faqs: [
      { question: 'Is the rotation permanent?', answer: 'Yes. The new orientation is saved into the PDF, so it opens correctly on any device.' },
      { question: 'Will rotating reduce quality?', answer: 'No. Only the page orientation setting changes; content is untouched.' },
      { question: 'Can I rotate only some pages?', answer: 'Yes. Each page has its own rotate button.' },
      { question: 'Are files uploaded?', answer: 'No. Rotation happens in your browser on your own device.' },
      { question: 'Is there a page limit?', answer: 'Thumbnails show up to 300 pages; files up to 100 MB can be opened.' },
    ],
  },

  watermark: {
    id: 'watermark',
    seoTitle: 'Watermark PDF Free – Add Text Stamp to Pages | AJN PDF',
    seoDescription:
      'Add a text watermark like CONFIDENTIAL, DRAFT or your name to every PDF page. Choose size, color, angle and transparency. Free, private, in your browser.',
    h1: 'Watermark PDF',
    subtitle: 'Stamp CONFIDENTIAL, DRAFT, COPY or your own text across every page.',
    whatIsHeading: 'What Watermark PDF does and when you need it',
    whatIsParagraphs: [
      'Watermark PDF places a transparent text stamp across the pages of your document. You choose the words, size, color, angle and how see-through the stamp should be, and either place a single large mark in the center of each page or repeat it in a tiled pattern.',
      'Watermarks signal how a document should be treated and discourage misuse. Typical examples are DRAFT on work that is not final, CONFIDENTIAL on internal reports, SAMPLE on previews sent to clients, and "Copy for KYC only – not valid for other use" on copies of ID documents you share with a bank or landlord.',
      'English watermark text is written as real PDF text; text in Hindi, Telugu and other scripts is embedded as a sharp image, so any language looks right.',
    ],
    howToHeading: 'How to watermark a PDF in 4 steps',
    steps: [
      { title: 'Open your PDF', description: 'Drop a PDF into the box above or tap Select PDF file.' },
      { title: 'Type your watermark', description: 'Enter text such as CONFIDENTIAL, or pick one of the quick presets.' },
      { title: 'Style it', description: 'Adjust size, color, transparency and angle, and choose a single centered stamp or a tiled pattern. The preview updates instantly.' },
      { title: 'Save the PDF', description: 'Tap Add watermark to build the file on your device, then download or share it.' },
    ],
    whyUseHeading: 'Why watermark with AJN PDF',
    whyUseParagraphs: [
      'The documents people watermark — ID copies, contracts, unreleased designs — are exactly the ones that should not be uploaded to unknown servers. AJN PDF applies the watermark in your browser, so the file stays on your device.',
      'A live preview of the first page shows how the stamp will look before you commit, which saves trial-and-error downloads.',
    ],
    tipsHeading: 'Tips for an effective watermark',
    tips: [
      'Keep transparency between 15% and 35% so the stamp is visible but the content stays readable.',
      'On ID copies, include the purpose and date, for example "For bank KYC only – 04 Dec 2026".',
      'Use the tiled layout for documents that might be cropped, so the watermark cannot be cut out easily.',
      'Grey or red text at 45 degrees is the most recognizable style for DRAFT and CONFIDENTIAL.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'A watermark is a visible deterrent, not a security lock. Someone with editing software can still try to remove or cover it.',
      'Text watermarks only; image logos can be added with the Edit PDF tool.',
      'Password-protected PDFs must be unlocked first.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'The watermark hides the text underneath.', fix: 'Lower the opacity to around 20% and choose a light grey color.' },
      { problem: 'The watermark is cut off on narrow pages.', fix: 'Reduce the font size or use a shorter word; long phrases work better in tiled mode.' },
      { problem: 'Hindi text looks fine but cannot be selected.', fix: 'Non-Latin watermarks are embedded as images so they always display correctly; this is expected.' },
    ],
    faqs: [
      { question: 'Can I watermark only some pages?', answer: 'This tool stamps every page. To mark selected pages, split them out first or use Edit PDF on those pages.' },
      { question: 'Are files uploaded?', answer: 'No. The watermark is applied in your browser on your device.' },
      { question: 'Can I use my own text?', answer: 'Yes. Type any text, in any language your keyboard supports.' },
      { question: 'Does it change the original file?', answer: 'No. A new watermarked copy is created; your original stays untouched.' },
      { question: 'Is it free?', answer: 'Yes, with no sign-up and no AJN PDF branding added to your document.' },
    ],
  },

  'page-numbers': {
    id: 'page-numbers',
    seoTitle: 'Add Page Numbers to PDF Free – Online | AJN PDF',
    seoDescription:
      'Add page numbers to a PDF free. Choose position, style (1, Page 1, Page 1 of 10), starting number and skip the cover page. Private, in your browser.',
    h1: 'Add Page Numbers',
    subtitle: 'Number your PDF pages with the position and style you choose.',
    whatIsHeading: 'What Add Page Numbers does and when you need it',
    whatIsParagraphs: [
      'Add Page Numbers writes a page number onto every page of your PDF. You choose where it goes — top or bottom, left, center or right — and how it reads: a plain number, "Page 3", "Page 3 of 12" or "3 / 12". You can start from any number and leave the cover page unnumbered.',
      'Numbered pages matter whenever someone needs to refer to a specific page: project reports and theses, legal bundles and affidavits, tender documents, exam answer scripts submitted as PDFs and long manuals. Reviewers can say "see page 14" and everyone lands in the same place.',
      'Numbers are written as real text in a clean font, so they print sharply and the rest of the page is untouched.',
    ],
    howToHeading: 'How to add page numbers in 4 steps',
    steps: [
      { title: 'Open your PDF', description: 'Drop a PDF into the box above or tap Select PDF file.' },
      { title: 'Pick position and style', description: 'Choose where the number sits and how it reads. The preview shows the first page.' },
      { title: 'Set start and options', description: 'Choose the starting number, text size and whether to skip the cover page.' },
      { title: 'Save the PDF', description: 'Tap Add page numbers, then download or share the numbered file.' },
    ],
    whyUseHeading: 'Why number pages with AJN PDF',
    whyUseParagraphs: [
      'Your report or legal bundle stays on your device the whole time, because numbering happens in your browser. There are no uploads, queues or sign-ups.',
      'It handles rotated pages correctly, so numbers on landscape pages still appear in the right place and read the right way up.',
    ],
    tipsHeading: 'Tips for reliable results',
    tips: [
      'Use "Page 1 of N" for legal and official documents so missing pages are obvious.',
      'Skip the cover page and start at 1 for theses and reports, as most style guides expect.',
      'Choose bottom-right for documents that will be printed and bound on the left.',
      'Merge all parts into one file first with Merge PDF, then number the complete document.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Numbers are Arabic numerals (1, 2, 3); Roman numerals for front matter are not supported yet.',
      'If a page already has a number in the same spot, the new one will overlap it; choose a different position.',
      'Password-protected PDFs must be unlocked first.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'Numbers overlap the page footer.', fix: 'Increase the margin or move the number to the top of the page.' },
      { problem: 'The total in "Page 1 of N" is wrong.', fix: 'When you skip the cover or start at another number, the total follows your numbering. Check the start number.' },
      { problem: 'Numbers are too small to read.', fix: 'Raise the text size to 11 or 12 points for printed documents.' },
    ],
    faqs: [
      { question: 'Can I start numbering from a number other than 1?', answer: 'Yes. Set any starting number, which is useful when a document continues from a previous part.' },
      { question: 'Can I leave the first page unnumbered?', answer: 'Yes. Turn on Skip first page and numbering starts on page two.' },
      { question: 'Are files uploaded?', answer: 'No. Page numbers are added in your browser on your device.' },
      { question: 'Will it work with scanned PDFs?', answer: 'Yes. Numbers are written on top of scanned pages just like any other page.' },
      { question: 'Is it free?', answer: 'Yes. There is no sign-up and no watermark.' },
    ],
  },

  'resize-image': {
    id: 'resize-image',
    seoTitle: 'Resize Image to 20KB, 50KB, 100KB Free – Photo Size Reducer | AJN PDF',
    seoDescription:
      'Reduce a photo or signature to an exact size like 20 KB, 50 KB or 100 KB for exam and job application forms. Set pixel size too. Free, private, in your browser.',
    h1: 'Resize Image to KB',
    subtitle: 'Shrink a photo or signature to the exact file size an online form asks for.',
    whatIsHeading: 'What Resize Image to KB does and when you need it',
    whatIsParagraphs: [
      'Resize Image to KB reduces a JPG, PNG or WebP image until it is under the file size you set — for example 20 KB, 50 KB or 100 KB — while keeping it as clear as possible. You can also set exact pixel dimensions when a form asks for a specific width and height.',
      'Online applications for exams, jobs, scholarships, passports and bank accounts often reject uploads that are even slightly too large. Photos from modern phones are usually 2 to 5 MB, many times over a typical 20–50 KB limit. This tool closes that gap in one step instead of trial and error.',
      'It works by finding the highest JPEG quality that still fits under your limit, and only reduces the pixel size if that is not enough. The result is the sharpest image that meets the requirement.',
    ],
    howToHeading: 'How to resize an image to a target KB in 4 steps',
    steps: [
      { title: 'Choose your image', description: 'Drop a JPG, PNG, WebP or iPhone HEIC photo into the box above or tap Select image. Photos from your phone gallery work directly.' },
      { title: 'Set the target size', description: 'Tap a preset such as 20 KB or 50 KB, or type the exact limit from your form.' },
      { title: 'Set dimensions if required', description: 'If the form specifies pixels, enter the width and height. Otherwise leave them empty.' },
      { title: 'Resize and download', description: 'Tap Resize image, check the final size shown, then download the new file.' },
    ],
    whyUseHeading: 'Why use AJN PDF to resize photos',
    whyUseParagraphs: [
      'Photos and signatures for applications are personal data. AJN PDF resizes them in your browser, so your face and signature are never uploaded to a server.',
      'Instead of a quality slider you have to guess with, you set the limit and the tool does the searching — usually in under a second on a phone.',
    ],
    tipsHeading: 'Tips for accepted uploads',
    tips: [
      'Always read the exact size and dimension rules on the form; some ask for a minimum size as well as a maximum.',
      'Set the target a little below the limit, for example 48 KB for a 50 KB maximum, to allow for rounding differences.',
      'Crop your photo to the required shape on your phone before resizing, so the face fills the frame.',
      'For signatures, sign with a dark pen on plain white paper and photograph it in good light.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Output is JPEG or WebP, the formats that reach small sizes. If a form demands PNG, check its size limit carefully.',
      'Extremely small targets for very large dimensions may not be reachable without visible blur; the tool shows the closest size it achieved.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'The form says my file is still too large.', fix: 'Some sites count 1 KB as 1,000 bytes. Set the target 2–3 KB below the limit and try again.' },
      { problem: 'The resized photo looks blurry.', fix: 'Remove the pixel size or set a smaller width so fewer pixels share the same file size.' },
      { problem: 'My iPhone HEIC photo takes a moment to open.', fix: 'HEIC photos are converted to JPG on your device first; the converter downloads once, so the first photo can take a few seconds.' },
    ],
    faqs: [
      { question: 'Can I resize to exactly 20 KB?', answer: 'The tool gets as close as possible below your target, typically within a few hundred bytes.' },
      { question: 'Are my photos uploaded?', answer: 'No. Resizing happens in your browser on your own device.' },
      { question: 'Can I set width and height in pixels?', answer: 'Yes. Enter the dimensions your form asks for and the tool fits the size limit at those dimensions.' },
      { question: 'Does it work for signatures?', answer: 'Yes. Signatures usually reach 10–20 KB easily with excellent clarity.' },
      { question: 'Is it free?', answer: 'Yes, with no sign-up and no watermark.' },
    ],
  },
  'fill-form': {
    id: 'fill-form',
    seoTitle: 'Fill PDF Form Online Free – Type Into Fillable PDFs | AJN PDF',
    seoDescription:
      'Fill in fillable PDF forms free in your browser: text boxes, checkboxes, radio buttons and dropdowns. Lock answers if needed. No upload, works on mobile.',
    h1: 'Fill PDF Form',
    subtitle: 'Tap a field, type your answer, and save a properly filled PDF form.',
    whatIsHeading: 'What Fill PDF Form does and when you need it',
    whatIsParagraphs: [
      'Fill PDF Form finds the interactive fields inside a PDF — text boxes, checkboxes, radio buttons, dropdown lists — and lets you complete them right on the page. You tap a field, type in a large, easy input panel, and move to the next field with one button. When you save, your answers are written into the form fields themselves, exactly as a desktop PDF program would do it.',
      'Fillable PDFs are common for application forms, tax and bank forms, insurance claims, school admission forms, HR onboarding packs and supplier registration forms. Filling them properly matters: the receiving organization can read the values from the fields, and the answers stay neat and aligned instead of floating on top of the page.',
      'You can keep the fields editable, so you or someone else can change answers later, or lock the answers by flattening the form, which turns your typed values into a permanent part of the page before you send it.',
    ],
    howToHeading: 'How to fill a PDF form in 4 steps',
    steps: [
      { title: 'Open the form', description: 'Drop the PDF into the box above or tap Select PDF file. The tool finds every fillable field and highlights it in blue.' },
      { title: 'Fill each field', description: 'Tap a field to type, or tap Start filling to go through the form in order. Checkboxes and radio buttons switch on with a single tap.' },
      { title: 'Choose whether to lock answers', description: 'Leave fields editable, or turn on Lock answers to flatten the form so values cannot be changed.' },
      { title: 'Save and download', description: 'Tap Save filled PDF, then preview, share or download the completed form.' },
    ],
    whyUseHeading: 'Why fill forms with AJN PDF',
    whyUseParagraphs: [
      'Forms usually contain your most personal details: identity numbers, addresses, income and family information. AJN PDF fills them inside your browser, so the form and your answers never travel to a server.',
      'Small form boxes are hard to tap on a phone, so each field opens a large input panel with Previous and Next buttons and a progress bar that shows how many fields are done.',
    ],
    tipsHeading: 'Tips for forms that are accepted the first time',
    tips: [
      'Use Start filling to visit every field in order so nothing is missed.',
      'Type dates in the exact format the form asks for, such as DD/MM/YYYY.',
      'Turn on Lock answers when you submit a final copy, so answers cannot shift or be edited later.',
      'If the form also needs a signature, save it here first and then add your signature with Sign PDF.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Only fillable (interactive) forms have fields to fill. For a scanned or flat form, use Edit PDF to type on top of the page.',
      'Form fields use a standard Latin font, so answers in Hindi or other scripts cannot be stored in the fields; type those with Edit PDF instead.',
      'Calculations and scripts built into some advanced forms (for example automatic totals) do not run here.',
      'Password-protected forms must be unlocked first.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'The tool says the PDF has no fillable fields.', fix: 'The form is flat (printed to PDF or scanned). Use Edit PDF to place text boxes on the blank lines instead.' },
      { problem: 'My answer is cut off in a small box.', fix: 'Shorten the answer or use standard abbreviations; form boxes have a fixed size chosen by whoever designed the form.' },
      { problem: 'An answer appears differently in another PDF reader.', fix: 'Turn on Lock answers before saving so every reader shows exactly the same text.' },
    ],
    faqs: [
      { question: 'How do I know if my PDF is fillable?', answer: 'Open it here. If fields are found, they are highlighted in blue on the page; if none are found, the form is flat.' },
      { question: 'Are my answers uploaded?', answer: 'No. The form is read and filled inside your browser on your own device.' },
      { question: 'Can I edit the answers later?', answer: 'Yes, unless you turn on Lock answers. Open the saved PDF here again and change any field.' },
      { question: 'Does it work on a phone?', answer: 'Yes. Each field opens a large input panel at the bottom of the screen, with Next and Previous buttons.' },
      { question: 'Is it free?', answer: 'Yes, with no sign-up and no watermark.' },
    ],
  },

  scan: {
    id: 'scan',
    seoTitle: 'Scan to PDF Online Free – Phone Camera to Clean PDF | AJN PDF',
    seoDescription:
      'Turn phone photos of documents into a clean PDF. Enhance, black & white scan look, rotate and reorder pages. Free, in your browser, nothing uploaded.',
    h1: 'Scan to PDF',
    subtitle: 'Photograph paper documents with your phone and get one clean, readable PDF.',
    whatIsHeading: 'What Scan to PDF does and when you need it',
    whatIsParagraphs: [
      'Scan to PDF turns photos of paper into a document that looks scanned. Take a photo of each page with your phone camera, or pick photos you already have, and the tool cleans them up and combines them into one PDF in the order you choose.',
      'Three looks are available. Enhance stretches contrast so grey, dim photos become bright and readable. Black & white uses adaptive thresholding — the technique dedicated scanner apps use — to remove shadows and uneven lighting and leave crisp black text on white paper. Grayscale keeps soft shading for photos and handwriting.',
      'It is ideal for receipts and bills, signed forms that need to be returned by email, handwritten notes, school assignments, ID documents for online applications and any paperwork you need to send when no scanner is nearby.',
    ],
    howToHeading: 'How to scan documents to PDF in 4 steps',
    steps: [
      { title: 'Take or choose photos', description: 'Tap Take photo for each page, or Choose photos to add several pictures from your gallery at once. iPhone HEIC photos work too.' },
      { title: 'Pick a look', description: 'Choose Enhance, Black & white, Grayscale or Original. Previews update instantly.' },
      { title: 'Arrange the pages', description: 'Rotate sideways pages, move pages earlier or later, and delete any you do not need.' },
      { title: 'Create the PDF', description: 'Choose A4, US Letter or Same as photo, then tap Create PDF and download or share the result.' },
    ],
    whyUseHeading: 'Why scan with AJN PDF',
    whyUseParagraphs: [
      'Scanner apps often require an account or upload your pages to their cloud. AJN PDF processes every photo in your browser, so bank statements, IDs and medical papers never leave your phone.',
      'There is nothing to install. It works in the browser you already have, and you can add AJN PDF to your home screen to open it like an app.',
    ],
    tipsHeading: 'Tips for professional-looking scans',
    tips: [
      'Place the paper on a dark, plain surface so the page edges stand out, and fill the camera frame with the page.',
      'Shoot from directly above, not at an angle, to keep lines straight.',
      'Use daylight or a bright room and avoid your own shadow falling across the page.',
      'Choose Black & white for text documents: files are smaller and text is sharper.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'Pages are not automatically cropped or straightened; frame the page carefully when taking the photo.',
      'The result is an image PDF. To make the text searchable, OCR is needed, which is not part of this tool yet.',
      'Very large batches (50+ high-resolution photos) may be slow on older phones; split them into smaller PDFs and merge them afterwards.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'Black & white looks blotchy.', fix: 'The photo was too dark or blurry. Retake it in brighter light, or use Enhance or Grayscale instead.' },
      { problem: 'A page is sideways in the PDF.', fix: 'Tap the rotate button on that page before creating the PDF.' },
      { problem: 'The PDF is too large to upload.', fix: 'Use Black & white, or run the PDF through Compress PDF with a target size.' },
    ],
    faqs: [
      { question: 'Do I need a scanner app?', answer: 'No. Your phone camera and browser are enough; the cleanup happens on this page.' },
      { question: 'Are my photos uploaded?', answer: 'No. All processing happens on your device.' },
      { question: 'Can I scan multiple pages into one PDF?', answer: 'Yes. Add as many photos as you need and arrange them before creating the PDF.' },
      { question: 'Does it support iPhone HEIC photos?', answer: 'Yes. HEIC photos are converted to JPG on your device automatically.' },
      { question: 'Is it free?', answer: 'Yes, with no sign-up and no watermark.' },
    ],
  },

  protect: {
    id: 'protect',
    seoTitle: 'Protect PDF with Password Free – AES-256 Encryption | AJN PDF',
    seoDescription:
      'Add a password to a PDF free with strong AES-256 encryption, and control printing, copying and editing. Runs in your browser — the file is never uploaded.',
    h1: 'Protect PDF',
    subtitle: 'Lock a PDF with a password using AES-256 encryption, right in your browser.',
    whatIsHeading: 'What Protect PDF does and when you need it',
    whatIsParagraphs: [
      'Protect PDF encrypts your document so it can only be opened with the password you choose. It uses AES-256, the strongest encryption standard in the PDF specification, applied by QPDF — a widely used open-source PDF engine — running inside your browser.',
      'You can also decide what people may do after opening it: allow or block printing, copying text and images, and editing or filling the document. These permissions are respected by standard PDF readers.',
      'Use it before emailing salary slips, medical reports, legal documents, tax papers, customer data exports or any file that could be forwarded to the wrong person. Even if the email or chat is shared further, the file stays locked without the password.',
    ],
    howToHeading: 'How to password protect a PDF in 4 steps',
    steps: [
      { title: 'Open your PDF', description: 'Drop the PDF into the box above or tap Select PDF file.' },
      { title: 'Choose a password', description: 'Type a password and type it again to confirm. The strength meter shows how hard it is to guess.' },
      { title: 'Set permissions', description: 'Choose whether people who open the file may print it, copy from it or edit it.' },
      { title: 'Protect and download', description: 'Tap Protect PDF, then download the encrypted copy. Send the password separately from the file.' },
    ],
    whyUseHeading: 'Why protect PDFs with AJN PDF',
    whyUseParagraphs: [
      'Most password tools ask you to upload the very document you are trying to keep private. Here the encryption happens on your device; neither the file nor the password is sent anywhere.',
      'You get the same AES-256 standard used by professional desktop software, without installing anything or creating an account.',
    ],
    tipsHeading: 'Tips for strong protection',
    tips: [
      'Use at least 12 characters mixing letters, numbers and symbols for sensitive files.',
      'Share the password by a different channel than the file, for example a phone call or a separate message.',
      'Keep the password somewhere safe: an encrypted PDF cannot be opened without it, and it cannot be recovered.',
      'Turn off copying for documents you want people to read but not reuse.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'A forgotten password cannot be recovered by AJN PDF or anyone else.',
      'Print, copy and edit permissions depend on the PDF reader honoring them; the open password is the real protection.',
      'A PDF that already has a password must be unlocked first before you set a new one.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'The recipient cannot open the file.', fix: 'Very old PDF readers may not support AES-256. Ask them to open it in an up-to-date PDF reader, a modern browser or their phone’s built-in viewer.' },
      { problem: 'The tool says the PDF is already protected.', fix: 'Remove the existing password with Unlock PDF first, then protect it again with your new password.' },
      { problem: 'I forgot the password I set.', fix: 'Encrypted files cannot be opened without it. Protect a fresh copy of the original document with a new password.' },
    ],
    faqs: [
      { question: 'How strong is the encryption?', answer: 'AES with 256-bit keys, the strongest option in the PDF standard.' },
      { question: 'Is my password sent to a server?', answer: 'No. The password and the file stay inside your browser.' },
      { question: 'Can I stop people from printing?', answer: 'Yes. Uncheck Print the document before protecting. Most readers will then block printing.' },
      { question: 'Will it work on a phone?', answer: 'Yes, in any modern mobile browser.' },
      { question: 'Is it free?', answer: 'Yes, with no sign-up and no watermark.' },
    ],
  },

  unlock: {
    id: 'unlock',
    seoTitle: 'Unlock PDF – Remove PDF Password Free (Known Password) | AJN PDF',
    seoDescription:
      'Remove the password from a PDF you can open: enter the password once and save an unlocked copy. Also removes print and copy restrictions. Private, in your browser.',
    h1: 'Unlock PDF',
    subtitle: 'Enter the password once and save a copy that opens without it.',
    whatIsHeading: 'What Unlock PDF does and when you need it',
    whatIsParagraphs: [
      'Unlock PDF removes the password from a PDF when you know that password. You enter it once, and the tool saves a decrypted copy that opens directly in any viewer and works with every other PDF tool.',
      'This is useful for bank and credit card statements, salary slips, tax forms and e-tickets that arrive password protected. Typing the password every time is tedious, and many upload portals, printers and PDF tools refuse encrypted files entirely.',
      'It also removes owner restrictions — limits on printing, copying or editing — from PDFs that open without a password, so you can use documents you own normally.',
    ],
    howToHeading: 'How to remove a PDF password in 4 steps',
    steps: [
      { title: 'Open the locked PDF', description: 'Drop the PDF into the box above or tap Select PDF file. The tool checks what kind of protection it has.' },
      { title: 'Enter the password', description: 'Type the password you use to open the file. For restriction-only files, no password is needed.' },
      { title: 'Unlock', description: 'Tap Unlock PDF. If the password is wrong, you will be asked to try again.' },
      { title: 'Download the copy', description: 'Save the unlocked PDF. Your original file is left unchanged.' },
    ],
    whyUseHeading: 'Why unlock PDFs with AJN PDF',
    whyUseParagraphs: [
      'Statements and payslips contain account numbers and personal details. AJN PDF decrypts them in your browser, so neither the document nor its password is uploaded.',
      'Decryption uses QPDF, a mature open-source PDF engine, so the unlocked copy keeps its original text, images and quality.',
    ],
    tipsHeading: 'Tips for unlocking statements',
    tips: [
      'Check the email that came with the statement; banks usually explain the password format, often a mix of name letters and date of birth.',
      'Passwords are case-sensitive, so check Caps Lock and use the show-password eye button.',
      'Store the unlocked copy safely, since it no longer has a password.',
      'If you need to share it again securely, protect the unlocked copy with a new password using Protect PDF.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'You must know the password. This tool does not guess or crack passwords.',
      'Only remove protection from documents you own or have permission to use.',
      'Files with certificate-based (public key) security instead of a password cannot be unlocked here.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'The tool says the password is not correct.', fix: 'Check capital letters, spaces and the exact format described by the sender, then try again.' },
      { problem: 'It says the PDF is not protected.', fix: 'The file opens without a password and has no restrictions, so it can be used directly with any tool.' },
      { problem: 'My bank statement password changed.', fix: 'Some banks change the format over time; check the latest email or the bank’s help page.' },
    ],
    faqs: [
      { question: 'Can you unlock a PDF without the password?', answer: 'No. You need the password to remove an open password. Restriction-only PDFs can be unlocked without one.' },
      { question: 'Is my password uploaded?', answer: 'No. Decryption happens inside your browser on your device.' },
      { question: 'Does unlocking change the content?', answer: 'No. Text, images and layout stay exactly the same; only the encryption is removed.' },
      { question: 'Does it work on mobile?', answer: 'Yes, in any modern mobile browser.' },
      { question: 'Is it free?', answer: 'Yes, with no sign-up and no watermark.' },
    ],
  },
  ocr: {
    id: 'ocr',
    seoTitle: 'OCR PDF Online Free – Make Scanned PDFs Searchable (Hindi, Telugu) | AJN PDF',
    seoDescription:
      'Turn scanned PDFs and photos into searchable, copyable text. English, Hindi, Telugu, Tamil, Kannada, Marathi and Bengali. Free, private, runs in your browser.',
    h1: 'OCR PDF',
    subtitle: 'Make scanned PDFs searchable and copy their text, in English and Indian languages.',
    whatIsHeading: 'What OCR PDF does and when you need it',
    whatIsParagraphs: [
      'OCR (optical character recognition) reads the words in a scanned page or photo and turns them into real text. A scanned PDF is just a picture of a page: you cannot search it, select a sentence or copy a number. After OCR, the same PDF looks exactly as before, but an invisible text layer sits on top of each page, so Ctrl+F, copy and paste, and screen readers all work.',
      'AJN PDF recognizes English and six Indian languages: Hindi, Telugu, Tamil, Kannada, Marathi and Bengali, including documents that mix English with one of them. You also get all the recognized text as plain text to copy or download as a .txt file.',
      'Typical uses: finding a clause in a scanned agreement, copying an account number from a statement photo, reusing text from an old printed notice, making a scanned book chapter searchable for study, or extracting Hindi or Telugu text from a government circular without retyping it.',
    ],
    howToHeading: 'How to OCR a PDF in 4 steps',
    steps: [
      { title: 'Add your file', description: 'Drop a scanned PDF, or one or more photos of pages (JPG, PNG or iPhone HEIC), into the box above.' },
      { title: 'Choose the languages', description: 'Select every language that appears in the document, up to three. English is selected by default.' },
      { title: 'Run OCR', description: 'Tap Make PDF searchable. Each page is read in turn; the first run also downloads the recognition engine and language files.' },
      { title: 'Download or copy', description: 'Download the searchable PDF, copy the recognized text, or save it as a .txt file.' },
    ],
    whyUseHeading: 'Why use AJN PDF for OCR',
    whyUseParagraphs: [
      'Most OCR websites upload your scans to their servers. AJN PDF runs the open-source Tesseract engine inside your browser, and even the engine and language files are served from our own site, so your documents are never sent anywhere.',
      'The original pages are kept exactly as they were, rather than being re-compressed or redrawn, so quality and appearance do not change. Indian-language support makes it practical for documents that many OCR tools handle poorly.',
    ],
    tipsHeading: 'Tips for accurate text recognition',
    tips: [
      'Use clear, straight, well-lit scans; blurry or angled photos reduce accuracy.',
      'Select only the languages that are actually in the document; extra languages slow things down and can add mistakes.',
      'For photos of paper, run them through Scan to PDF with the Black & white look first, then OCR the result.',
      'Always check important numbers, such as amounts and account numbers, against the original.',
    ],
    limitationsHeading: 'Limitations',
    limitations: [
      'OCR handles up to 60 pages at a time; split longer documents first.',
      'Handwriting, decorative fonts and very small print are recognized poorly or not at all.',
      'Tables are recognized as text lines; their cell structure is not rebuilt.',
      'Processing takes a few seconds per page and is slower on older phones.',
    ],
    problemsHeading: 'Common problems and fixes',
    problems: [
      { problem: 'The recognized text has many mistakes.', fix: 'Check that the right languages are selected, and use a sharper, brighter scan. The Black & white look in Scan to PDF often helps.' },
      { problem: 'The first run is slow.', fix: 'The recognition engine and language files download once (a few megabytes). Later runs start much faster.' },
      { problem: 'The PDF already has text.', fix: 'Digital PDFs made from Word or a website already contain text and do not need OCR; you can search them directly.' },
    ],
    faqs: [
      { question: 'Does OCR change how my PDF looks?', answer: 'No. The pages stay identical; an invisible text layer is added on top so you can search and copy.' },
      { question: 'Which languages are supported?', answer: 'English, Hindi, Telugu, Tamil, Kannada, Marathi and Bengali, in any combination of up to three per document.' },
      { question: 'Are my scans uploaded?', answer: 'No. Recognition runs in your browser on your device.' },
      { question: 'Can I OCR photos instead of a PDF?', answer: 'Yes. Add one or more JPG, PNG or HEIC photos; each becomes a page of the searchable PDF.' },
      { question: 'Is it free?', answer: 'Yes, with no sign-up and no watermark.' },
    ],
  },
};
