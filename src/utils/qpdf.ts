/**
 * QPDF (compiled to WebAssembly) for real PDF encryption and decryption in the
 * browser. Loaded only when a security tool runs; nothing leaves the device.
 */
import { AppError, getPdfJs, getPdfLib, throwIfAborted, validatePdfFile } from './pdfEngine';
import type { ProgressFn } from './pdfTools';

interface QpdfModule {
  FS: {
    writeFile(path: string, data: Uint8Array): void;
    readFile(path: string): Uint8Array;
  };
  callMain(args: string[]): number;
}

async function createQpdf(errors: string[]): Promise<QpdfModule> {
  const [{ default: createModule }, { default: wasmUrl }] = await Promise.all([
    import('@neslinesli93/qpdf-wasm'),
    import('@neslinesli93/qpdf-wasm/dist/qpdf.wasm?url'),
  ]);
  const options = {
    locateFile: () => wasmUrl,
    noInitialRun: true,
    print: () => undefined,
    printErr: (text: string) => errors.push(text),
  };
  // This build ignores print/printErr and binds console.error when the factory
  // starts. Hand it a capturing function for that instant so qpdf messages are
  // collected for our error handling instead of cluttering the console.
  const originalError = console.error;
  console.error = (...args: unknown[]) => {
    errors.push(args.map(String).join(' '));
  };
  let pending: Promise<unknown>;
  try {
    pending = createModule(options as unknown as Parameters<typeof createModule>[0]);
  } finally {
    console.error = originalError;
  }
  return (await pending) as unknown as QpdfModule;
}

/** Run one qpdf command on a fresh module instance (keeps memory clean). */
async function runQpdf(input: Uint8Array, args: (inPath: string, outPath: string) => string[]) {
  const errors: string[] = [];
  const qpdf = await createQpdf(errors);
  const inPath = '/input.pdf';
  const outPath = '/output.pdf';
  qpdf.FS.writeFile(inPath, input);
  let code: number;
  try {
    code = qpdf.callMain(args(inPath, outPath));
  } catch (err) {
    // Emscripten signals exit() by throwing an ExitStatus object.
    const status = (err as { status?: number })?.status;
    code = typeof status === 'number' ? status : 1;
  }
  let output: Uint8Array | null = null;
  try {
    output = qpdf.FS.readFile(outPath);
  } catch {
    output = null;
  }
  return { code, output, errors: errors.join('\n') };
}

export interface ProtectOptions {
  userPassword: string;
  /** Owner password controls permission changes. Defaults to a random value. */
  ownerPassword?: string;
  allowPrint: boolean;
  allowCopy: boolean;
  allowEdit: boolean;
}

function randomPassword(): string {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function protectPdf(
  file: File,
  opts: ProtectOptions,
  onProgress: ProgressFn,
  signal?: AbortSignal
): Promise<Uint8Array> {
  if (!opts.userPassword) {
    throw new AppError('BUILD_OUTPUT', 'NO_PASSWORD', 'Enter a password to protect the PDF.');
  }
  await validatePdfFile(file);
  onProgress(10, 'Loading the encryption engine...');
  const input = new Uint8Array(await file.arrayBuffer());
  throwIfAborted(signal);
  onProgress(35, 'Encrypting with AES-256...');
  const owner = opts.ownerPassword || randomPassword();
  const { code, output, errors } = await runQpdf(input, (inPath, outPath) => [
    '--encrypt',
    opts.userPassword,
    owner,
    '256',
    `--print=${opts.allowPrint ? 'full' : 'none'}`,
    `--extract=${opts.allowCopy ? 'y' : 'n'}`,
    `--modify=${opts.allowEdit ? 'all' : 'none'}`,
    '--',
    inPath,
    outPath,
  ]);
  throwIfAborted(signal);
  if (!output || (code !== 0 && code !== 3)) {
    if (/password/i.test(errors)) {
      throw new AppError('PARSE_PDF', 'PASSWORD', 'This PDF already has a password. Unlock it first, then protect it again.');
    }
    throw new AppError('BUILD_OUTPUT', 'ENGINE_FAILED', 'Could not encrypt this PDF. The file may be damaged.', new Error(errors));
  }
  onProgress(100, 'Complete');
  return output;
}

export type EncryptionState = 'none' | 'open-password' | 'permissions-only';

/** Inspect whether a PDF needs a password to open. */
export async function detectEncryption(file: File): Promise<EncryptionState> {
  const input = new Uint8Array(await file.arrayBuffer());
  // qpdf --requires-password exit codes: 0 = needs password, 2 = not encrypted,
  // 3 = encrypted but opens without a password.
  const { code } = await runQpdf(input, (inPath) => ['--requires-password', inPath]);
  if (code === 0) return 'open-password';
  if (code === 3) return 'permissions-only';
  // This qpdf build opens the file before answering, so a password-locked file
  // also exits with 2 (the same as "not encrypted"). Tell them apart by trying
  // to read the page count without a password.
  const probe = await runQpdf(input, (inPath) => ['--show-npages', inPath]);
  if (probe.code === 0) return 'none';
  if (/password/i.test(probe.errors)) return 'open-password';
  throw new AppError('PARSE_PDF', 'INVALID_PDF', 'This file is damaged or is not a real PDF. Try Repair PDF first.', new Error(probe.errors));
}

/** True when the bytes declare encryption (checked near the start and end, where trailers live). */
function declaresEncryption(bytes: Uint8Array): boolean {
  const decoder = new TextDecoder('latin1');
  const window = 2 * 1024 * 1024;
  const head = decoder.decode(bytes.subarray(0, Math.min(bytes.length, window)));
  const tail = bytes.length > window ? decoder.decode(bytes.subarray(bytes.length - window)) : '';
  return /\/Encrypt\b/.test(head) || /\/Encrypt\b/.test(tail);
}

/**
 * Many bank, tax and government PDFs carry an owner password that only limits
 * printing or copying; they open without a password. Tools can work on them,
 * so remove that restriction on the device before processing. Files that need
 * a password to open, and files without encryption, are returned unchanged.
 */
export async function removeOwnerOnlyRestrictions(file: File): Promise<File> {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') return file;
  if (file.size === 0 || file.size > 100 * 1024 * 1024) return file;
  const input = new Uint8Array(await file.arrayBuffer());
  if (!declaresEncryption(input)) return file;
  try {
    const check = await runQpdf(input, (inPath) => ['--requires-password', inPath]);
    if (check.code !== 3) return file;
    const { code, output } = await runQpdf(input, (inPath, outPath) => ['--decrypt', inPath, outPath]);
    if (!output || (code !== 0 && code !== 3)) return file;
    return new File([output.slice().buffer as ArrayBuffer], file.name, { type: 'application/pdf', lastModified: file.lastModified });
  } catch {
    return file;
  }
}

/** Rebuild a damaged PDF's structure (cross-reference table, objects) with qpdf. */
export async function repairPdf(file: File, onProgress: ProgressFn, signal?: AbortSignal): Promise<{ bytes: Uint8Array; pages: number; warnings: string }> {
  if (file.size === 0) throw new AppError('VALIDATE', 'INVALID_PDF', `"${file.name}" is empty (0 bytes).`);
  if (file.size > 100 * 1024 * 1024) throw new AppError('VALIDATE', 'TOO_LARGE', `"${file.name}" exceeds the 100 MB per-file limit.`);
  onProgress(10, 'Loading the repair engine...');
  const input = new Uint8Array(await file.arrayBuffer());
  const head = new TextDecoder('latin1').decode(input.subarray(0, 1024));
  if (!head.includes('%PDF')) {
    throw new AppError('PARSE_PDF', 'INVALID_PDF', 'This file is not a PDF, so it cannot be repaired. Check that you picked the right file.');
  }
  throwIfAborted(signal);
  onProgress(40, 'Rebuilding the document structure...');
  const { code, output, errors } = await runQpdf(input, (inPath, outPath) => ['--object-streams=generate', '--compress-streams=y', '--decode-level=generalized', inPath, outPath]);
  throwIfAborted(signal);
  if (/password/i.test(errors) && !output) {
    throw new AppError('PARSE_PDF', 'PASSWORD', 'This PDF is password protected. Unlock it first, then repair it.');
  }
  let repaired = output && output.length >= 64 && (code === 0 || code === 3) ? output : null;
  if (!repaired) {
    // Second pass: pdf-lib reads objects in file order and ignores a broken
    // cross-reference table, so it can rescue files qpdf rejects.
    onProgress(55, 'Trying a deeper recovery...');
    repaired = await rebuildWithPdfLib(input);
  }
  if (!repaired) {
    // Last resort: pdf.js is very tolerant; keep every page it can draw, as images.
    onProgress(65, 'Recovering pages as images...');
    repaired = await rasterRecover(input, signal);
  }
  if (!repaired) {
    throw new AppError('BUILD_OUTPUT', 'ENGINE_FAILED', 'This PDF is too badly damaged to recover. No readable pages were found.', new Error(errors));
  }
  onProgress(85, 'Checking the repaired file...');
  const { PDFDocument } = await getPdfLib();
  const pages = (await PDFDocument.load(repaired, { ignoreEncryption: true, updateMetadata: false })).getPageCount();
  if (!pages) throw new AppError('BUILD_OUTPUT', 'ENGINE_FAILED', 'This PDF is too badly damaged to recover. No readable pages were found.');
  onProgress(100, 'Complete');
  return { bytes: repaired, pages, warnings: errors };
}

async function rebuildWithPdfLib(input: Uint8Array): Promise<Uint8Array | null> {
  try {
    const { PDFDocument } = await getPdfLib();
    const damaged = await PDFDocument.load(input, { ignoreEncryption: false, throwOnInvalidObject: false, updateMetadata: false });
    const count = damaged.getPageCount();
    if (!count) return null;
    const clean = await PDFDocument.create();
    const pages = await clean.copyPages(damaged, damaged.getPageIndices());
    pages.forEach((page) => clean.addPage(page));
    return await clean.save();
  } catch {
    return null;
  }
}

async function rasterRecover(input: Uint8Array, signal?: AbortSignal): Promise<Uint8Array | null> {
  try {
    const pdfjs = await getPdfJs();
    const doc = await pdfjs.getDocument({ data: input.slice() }).promise;
    const { PDFDocument } = await getPdfLib();
    const out = await PDFDocument.create();
    for (let i = 1; i <= doc.numPages; i++) {
      throwIfAborted(signal);
      try {
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 2 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) continue;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        const jpg = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
        canvas.width = 0;
        if (!jpg) continue;
        const image = await out.embedJpg(new Uint8Array(await jpg.arrayBuffer()));
        out.addPage([base.width, base.height]).drawImage(image, { x: 0, y: 0, width: base.width, height: base.height });
      } catch {
        /* skip pages that cannot be drawn */
      }
    }
    await doc.loadingTask.destroy().catch(() => undefined);
    return out.getPageCount() ? await out.save() : null;
  } catch {
    return null;
  }
}

export async function unlockPdf(
  file: File,
  password: string,
  onProgress: ProgressFn,
  signal?: AbortSignal
): Promise<Uint8Array> {
  onProgress(10, 'Loading the decryption engine...');
  const input = new Uint8Array(await file.arrayBuffer());
  throwIfAborted(signal);
  onProgress(40, 'Removing the password...');
  const { code, output, errors } = await runQpdf(input, (inPath, outPath) => [
    `--password=${password}`,
    '--decrypt',
    inPath,
    outPath,
  ]);
  throwIfAborted(signal);
  if (!output || (code !== 0 && code !== 3)) {
    if (/invalid password/i.test(errors) || code === 2) {
      throw new AppError('PARSE_PDF', 'WRONG_PASSWORD', 'That password is not correct. Check it and try again.');
    }
    throw new AppError('BUILD_OUTPUT', 'ENGINE_FAILED', 'Could not unlock this PDF. The file may be damaged.', new Error(errors));
  }
  onProgress(100, 'Complete');
  return output;
}
