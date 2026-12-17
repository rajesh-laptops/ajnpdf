import {
  FileStack,
  Scissors,
  Minimize2,
  ImagePlus,
  FileImage,
  FileText,
  PenLine,
  Signature,
  LayoutGrid,
  RotateCw,
  Stamp,
  ListOrdered,
  ImageDown,
  ClipboardList,
  ScanLine,
  Lock,
  LockOpen,
  ScanText,
  Crop,
  GitCompare,
  Wrench,
} from 'lucide-react';
import type { ToolSummary } from '../config/site';

export function ToolIcon({
  id,
  className = 'w-6 h-6',
}: {
  id: ToolSummary['id'];
  className?: string;
}) {
  switch (id) {
    case 'edit':
      return <PenLine className={className} aria-hidden="true" />;
    case 'sign':
      return <Signature className={className} aria-hidden="true" />;
    case 'merge':
      return <FileStack className={className} aria-hidden="true" />;
    case 'split':
      return <Scissors className={className} aria-hidden="true" />;
    case 'compress':
      return <Minimize2 className={className} aria-hidden="true" />;
    case 'organize':
      return <LayoutGrid className={className} aria-hidden="true" />;
    case 'rotate':
      return <RotateCw className={className} aria-hidden="true" />;
    case 'watermark':
      return <Stamp className={className} aria-hidden="true" />;
    case 'page-numbers':
      return <ListOrdered className={className} aria-hidden="true" />;
    case 'jpg-to-pdf':
      return <ImagePlus className={className} aria-hidden="true" />;
    case 'pdf-to-jpg':
      return <FileImage className={className} aria-hidden="true" />;
    case 'text-to-pdf':
      return <FileText className={className} aria-hidden="true" />;
    case 'resize-image':
      return <ImageDown className={className} aria-hidden="true" />;
    case 'fill-form':
      return <ClipboardList className={className} aria-hidden="true" />;
    case 'scan':
      return <ScanLine className={className} aria-hidden="true" />;
    case 'protect':
      return <Lock className={className} aria-hidden="true" />;
    case 'unlock':
      return <LockOpen className={className} aria-hidden="true" />;
    case 'ocr':
      return <ScanText className={className} aria-hidden="true" />;
    case 'crop':
      return <Crop className={className} aria-hidden="true" />;
    case 'compare':
      return <GitCompare className={className} aria-hidden="true" />;
    case 'repair':
      return <Wrench className={className} aria-hidden="true" />;
  }
}
