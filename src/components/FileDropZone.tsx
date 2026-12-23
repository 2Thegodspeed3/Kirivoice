import { useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import {
  classifyDroppedFile,
  type DropFileKind,
} from '../lib/file-drop-utils.ts';

interface FileDropZoneProps {
  allowedKinds: DropFileKind[];
  accept: string;
  title: string;
  subtitle?: string;
  browseLabel: string;
  inputAriaLabel: string;
  onFileAccepted: (file: File, kind: DropFileKind) => void;
  onRejected?: (reason: string) => void;
  children?: React.ReactNode;
}

export default function FileDropZone({
  allowedKinds,
  accept,
  title,
  subtitle,
  browseLabel,
  inputAriaLabel,
  onFileAccepted,
  onRejected,
  children,
}: FileDropZoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const dragDepthRef = useRef(0);
  const [isDragging, setIsDragging] = useState(false);

  const handleFiles = (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    const check = classifyDroppedFile(file, allowedKinds);
    if (!check.accepted || !check.kind) {
      onRejected?.(check.reason || 'Unsupported file type.');
      return;
    }
    onFileAccepted(file, check.kind);
  };

  return (
    <div
      data-testid="file-drop-zone"
      data-dragging={isDragging ? 'true' : 'false'}
      onDragEnter={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current += 1;
        setIsDragging(true);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) {
          e.dataTransfer.dropEffect = 'copy';
        }
      }}
      onDragLeave={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
        if (dragDepthRef.current === 0) {
          setIsDragging(false);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        dragDepthRef.current = 0;
        setIsDragging(false);
        handleFiles(e.dataTransfer?.files ?? null);
      }}
      className={`rounded-xl border border-dashed p-4 transition-colors ${
        isDragging
          ? 'border-[#0F766E] bg-[#0F766E]/[0.06]'
          : 'border-slate-300 bg-slate-50/70'
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        accept={accept}
        onChange={(e) => {
          handleFiles(e.target.files);
          e.currentTarget.value = '';
        }}
        className="sr-only"
        aria-label={inputAriaLabel}
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3 min-w-0">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border ${
              isDragging
                ? 'border-[#0F766E] bg-[#0F766E] text-white'
                : 'border-slate-200 bg-white text-[#0F766E]'
            }`}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900">
              {isDragging ? 'Drop file to load into studio' : title}
            </p>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <Upload className="h-4 w-4 text-[#0F766E]" aria-hidden="true" />
          <span>{browseLabel}</span>
        </button>
      </div>

      {children && (
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200/80 pt-3">
          {children}
        </div>
      )}
    </div>
  );
}
