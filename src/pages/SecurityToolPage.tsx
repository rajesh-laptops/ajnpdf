import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Eye, EyeOff, Lock, LockOpen, ShieldCheck } from 'lucide-react';
import { TOOLS_CONTENT } from '../data/toolsData';
import { ToolShell } from '../components/ToolShell';
import { DropZone } from '../components/DropZone';
import { ProcessingProgress } from '../components/ProcessingProgress';
import { ResultSuccessCard } from '../components/ResultSuccessCard';
import { FieldLabel, PrimaryButton, SelectedFileBar, outputName, pdfBlob, toToolError, useToolRunner } from '../components/toolkit';
import { downloadBlob, formatBytes, validatePdfFile } from '../utils/pdfEngine';
import { detectEncryption, protectPdf, unlockPdf, type EncryptionState } from '../utils/qpdf';
import { trackToolRun } from '../utils/analytics';

function strength(pw: string): { label: string; score: number } {
  let score = 0;
  if (pw.length >= 8) score++;
  if (pw.length >= 12) score++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) score++;
  if (/\d/.test(pw)) score++;
  if (/[^A-Za-z0-9]/.test(pw)) score++;
  const label = score <= 1 ? 'Weak' : score <= 3 ? 'Good' : 'Strong';
  return { label, score };
}

function PasswordInput({
  id,
  value,
  onChange,
  label,
  autoComplete,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  label: string;
  autoComplete: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          autoComplete={autoComplete}
          onChange={(e) => onChange(e.target.value)}
          className="w-full min-h-[48px] pl-3.5 pr-12 rounded-xl border border-gray-300 text-base focus:border-brand focus:ring-2 focus:ring-brand-tint-border outline-none"
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={show ? 'Hide password' : 'Show password'}
          className="absolute right-1 top-1 min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100"
        >
          {show ? <EyeOff className="w-5 h-5" aria-hidden="true" /> : <Eye className="w-5 h-5" aria-hidden="true" />}
        </button>
      </div>
    </div>
  );
}

export function SecurityToolPage({ mode }: { mode: 'protect' | 'unlock' }) {
  const path = mode === 'protect' ? '/protect-pdf' : '/unlock-pdf';
  const runner = useToolRunner(`${mode}-pdf`);
  const [file, setFile] = useState<File | null>(null);
  const [state, setState] = useState<EncryptionState | null>(null);
  const [checking, setChecking] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(false);
  const [allowEdit, setAllowEdit] = useState(false);

  const openFile = async (files: File[]) => {
    const f = files[0];
    if (!f) return;
    runner.setError(null);
    setChecking(true);
    try {
      await validatePdfFile(f);
      const enc = await detectEncryption(f);
      setState(enc);
      setFile(f);
      setPassword('');
      setConfirm('');
    } catch (err) {
      runner.setError(toToolError(`${mode}-pdf`, err, 'Could not read this PDF.'));
    } finally {
      setChecking(false);
    }
  };

  const startOver = () => {
    runner.reset();
    setFile(null);
    setState(null);
    setPassword('');
    setConfirm('');
  };

  const doProtect = async () => {
    if (!file) return;
    if (password.length < 4) return runner.setError('Use a password with at least 4 characters.');
    if (password !== confirm) return runner.setError('The two passwords do not match.');
    const ok = await runner.run(async (onProgress, signal) => {
      const bytes = await protectPdf(file, { userPassword: password, allowPrint, allowCopy, allowEdit }, onProgress, signal);
      return { blob: pdfBlob(bytes), filename: outputName(file.name, 'protected') };
    }, 'Could not protect this PDF.');
    if (ok) trackToolRun('protect-pdf', 1, 0);
  };

  const doUnlock = async () => {
    if (!file) return;
    const ok = await runner.run(async (onProgress, signal) => {
      const bytes = await unlockPdf(file, state === 'permissions-only' ? '' : password, onProgress, signal);
      return { blob: pdfBlob(bytes), filename: outputName(file.name, 'unlocked') };
    }, 'Could not unlock this PDF.');
    if (ok) trackToolRun('unlock-pdf', 1, 0);
  };

  const st = strength(password);
  const meterColor = st.score <= 1 ? 'bg-red-500' : st.score <= 3 ? 'bg-amber-500' : 'bg-emerald-500';

  return (
    <ToolShell tool={TOOLS_CONTENT[mode]} path={path} error={runner.error} onClearError={() => runner.setError(null)}>
      {runner.stage === 'processing' && <ProcessingProgress progress={runner.progress} label={runner.label} onCancel={runner.cancel} />}

      {runner.stage === 'done' && runner.result && (
        <ResultSuccessCard
          title={mode === 'protect' ? 'Your PDF is password protected!' : 'Password removed!'}
          subtitle={
            mode === 'protect'
              ? 'Encrypted with AES-256 on your device. Keep the password safe: it cannot be recovered.'
              : 'The new copy opens without a password. Your original file is unchanged.'
          }
          details={`${runner.result.filename} · ${formatBytes(runner.result.blob.size)}`}
          downloadLabel="Download PDF"
          fileBlob={runner.result.blob}
          filename={runner.result.filename}
          showPreview={mode === 'unlock'}
          onDownload={() => void downloadBlob(runner.result!.blob, runner.result!.filename)}
          onReset={startOver}
        />
      )}

      {runner.stage === 'idle' &&
        (!file ? (
          <DropZone
            keepRestrictions
            accept=".pdf,application/pdf"
            title={mode === 'protect' ? 'Drop a PDF to add a password' : 'Drop a locked PDF'}
            subtitle={mode === 'protect' ? 'AES-256 encryption in your browser' : 'You need to know the password'}
            buttonLabel="Select PDF file"
            busy={checking}
            onFilesSelected={openFile}
          />
        ) : (
          <div className="space-y-5">
            <SelectedFileBar
              name={file.name}
              size={file.size}
              meta={state === 'open-password' ? 'Password protected' : state === 'permissions-only' ? 'Restricted (no open password)' : 'Not protected'}
              onRemove={startOver}
            />

            {mode === 'protect' && state !== 'none' && (
              <div role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
                This PDF is already protected. Use <Link to="/unlock-pdf" className="font-semibold underline">Unlock PDF</Link> first, then add your new password here.
              </div>
            )}

            {mode === 'protect' && state === 'none' && (
              <div className="space-y-5 max-w-xl">
                <PasswordInput id="pw" label="Password to open the PDF" value={password} onChange={setPassword} autoComplete="new-password" />
                {password && (
                  <div className="-mt-3">
                    <div className="h-1.5 rounded-full bg-gray-200 overflow-hidden">
                      <div className={`h-full ${meterColor} transition-all`} style={{ width: `${Math.max(15, (st.score / 5) * 100)}%` }} />
                    </div>
                    <p className="mt-1 text-xs text-gray-600">Strength: {st.label}. Use 12+ characters with numbers and symbols for sensitive files.</p>
                  </div>
                )}
                <PasswordInput id="pw2" label="Type it again" value={confirm} onChange={setConfirm} autoComplete="new-password" />
                {confirm && confirm !== password && <p className="-mt-3 text-sm text-error-text">Passwords do not match yet.</p>}
                <fieldset className="rounded-xl border border-gray-200 p-4">
                  <legend className="px-1 text-sm font-semibold text-gray-800">After opening, people may…</legend>
                  {[
                    { label: 'Print the document', value: allowPrint, set: setAllowPrint },
                    { label: 'Copy text and images', value: allowCopy, set: setAllowCopy },
                    { label: 'Edit, fill forms and comment', value: allowEdit, set: setAllowEdit },
                  ].map((p) => (
                    <label key={p.label} className="flex items-center gap-2.5 min-h-[40px] text-sm text-gray-700">
                      <input type="checkbox" checked={p.value} onChange={(e) => p.set(e.target.checked)} className="w-4 h-4" />
                      {p.label}
                    </label>
                  ))}
                  <p className="mt-1 text-xs text-gray-500">Most PDF readers respect these settings; they are not a substitute for the open password.</p>
                </fieldset>
                <div className="flex items-start gap-2 rounded-xl bg-gray-50 border border-gray-200 p-3 text-xs text-gray-600">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                  Your password is used only inside this browser tab and is never sent anywhere. If you forget it, the PDF cannot be recovered.
                </div>
                <PrimaryButton onClick={() => void doProtect()} disabled={!password || password !== confirm}>
                  <Lock className="w-5 h-5" aria-hidden="true" /> Protect PDF
                </PrimaryButton>
              </div>
            )}

            {mode === 'unlock' && state === 'none' && (
              <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
                This PDF is not password protected, so there is nothing to unlock. You can use it with any tool directly.
              </div>
            )}

            {mode === 'unlock' && state === 'permissions-only' && (
              <div className="space-y-4 max-w-xl">
                <p className="text-sm text-gray-700">
                  This PDF opens without a password but has restrictions on printing, copying or editing. Remove them to use the file
                  freely. Only do this for documents you own or are allowed to change.
                </p>
                <PrimaryButton onClick={() => void doUnlock()}>
                  <LockOpen className="w-5 h-5" aria-hidden="true" /> Remove restrictions
                </PrimaryButton>
              </div>
            )}

            {mode === 'unlock' && state === 'open-password' && (
              <form
                className="space-y-4 max-w-xl"
                onSubmit={(e) => {
                  e.preventDefault();
                  void doUnlock();
                }}
              >
                <PasswordInput id="unlock-pw" label="Enter the PDF password" value={password} onChange={setPassword} autoComplete="current-password" />
                <p className="text-xs text-gray-500">
                  Bank statements often use a combination such as part of your name and date of birth; check the email that came
                  with the file.
                </p>
                <button
                  type="submit"
                  disabled={!password}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 min-h-[48px] px-7 py-3 rounded-xl bg-brand text-white font-semibold text-base shadow-sm hover:bg-brand-hover disabled:opacity-50"
                >
                  <LockOpen className="w-5 h-5" aria-hidden="true" /> Unlock PDF
                </button>
              </form>
            )}
          </div>
        ))}
    </ToolShell>
  );
}

export function ProtectPdfPage() {
  return <SecurityToolPage mode="protect" />;
}

export function UnlockPdfPage() {
  return <SecurityToolPage mode="unlock" />;
}
