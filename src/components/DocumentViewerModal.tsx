import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Layers,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  DocumentChunkRecord,
  DocumentRecord,
  ExtractedFormulationRecord,
  ExtractedMaterialRecord,
} from '../types';

interface DocumentViewerModalProps {
  documentId: number;
  initialPage?: number;
  onClose: () => void;
  onUpdated?: () => void;
}

export function DocumentViewerModal({
  documentId,
  initialPage = 1,
  onClose,
  onUpdated,
}: DocumentViewerModalProps) {
  const { authFetch, isOwner } = useAuth();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [doc, setDoc] = useState<DocumentRecord | null>(null);
  const [chunks, setChunks] = useState<DocumentChunkRecord[]>([]);
  const [materials, setMaterials] = useState<ExtractedMaterialRecord[]>([]);
  const [formulations, setFormulations] = useState<ExtractedFormulationRecord[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'preview' | 'extracted' | 'structured'>(
    'extracted'
  );
  const [verifying, setVerifying] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;

    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await authFetch(`/api/documents/${documentId}/details`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Failed to load document details.');
        }
        if (!active) return;
        setDoc(data.document);
        setChunks(data.chunks || []);
        setMaterials(data.materials || []);
        setFormulations(data.formulations || []);

        const fileType = data.document?.fileType;
        if (fileType === 'PDF' || fileType === 'JPG' || fileType === 'PNG') {
          setActiveTab('preview');
          const fileRes = await authFetch(`/api/documents/${documentId}/content`);
          if (fileRes.ok) {
            const blob = await fileRes.blob();
            objectUrl = URL.createObjectURL(blob);
            if (active) setPreviewUrl(objectUrl);
          }
        }
      } catch (err: unknown) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to open document.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    load();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [documentId, authFetch]);

  const handleMarkVerified = async () => {
    if (!doc || !isOwner) return;
    setVerifying(true);
    try {
      const res = await authFetch(`/api/documents/${doc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          needsManualVerification: false,
          verificationNotes: 'Manually verified by Scitra R&D Owner.',
        }),
      });
      if (res.ok) {
        const updated = await res.json();
        setDoc(updated.document);
        setChunks((prev) => prev.map((c) => ({ ...c, isLowConfidence: false })));
        onUpdated?.();
      }
    } finally {
      setVerifying(false);
    }
  };

  const canPreviewBinary =
    doc && (doc.fileType === 'PDF' || doc.fileType === 'JPG' || doc.fileType === 'PNG');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#051336]/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Document source inspection"
    >
      <div className="flex h-[88vh] w-full max-w-6xl flex-col bg-white border border-slate-300 rounded shadow-xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 bg-[#051336] px-5 py-3.5 text-white">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <FileText className="h-4 w-4 text-[#1C9AD6] shrink-0" />
              <h2 className="truncate text-sm font-semibold">
                {doc ? doc.fileName : 'Loading Document...'}
              </h2>
            </div>
            {doc && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-300">
                <span>{doc.folderPath}</span>
                <span aria-hidden="true">·</span>
                <span>{doc.category}</span>
                <span aria-hidden="true">·</span>
                <span>{doc.fileType}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {doc.pageCount} page{doc.pageCount === 1 ? '' : 's'}
                </span>
                {initialPage > 1 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-[#1C9AD6] font-medium">
                      Viewing Page {initialPage}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white transition-colors shrink-0"
            aria-label="Close document viewer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* OCR Verification Warning Banner */}
        {doc?.needsManualVerification && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#D41D26]/30 bg-red-50 px-5 py-2.5 text-xs text-[#051336]">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="h-4 w-4 text-[#D41D26] shrink-0 mt-0.5" />
              <div>
                <span className="font-semibold text-[#D41D26]">
                  OCR Manual Verification Required
                </span>
                {doc.ocrConfidence !== null && (
                  <span className="ml-2 font-mono tabular-nums text-slate-700">
                    (Confidence: {Math.round(doc.ocrConfidence * 100)}%)
                  </span>
                )}
                <p className="text-slate-700 mt-0.5">
                  {doc.verificationNotes ||
                    'Verify critical chemical percentages, units, and specifications against the original file before approving formulation decisions.'}
                </p>
              </div>
            </div>
            {isOwner && (
              <button
                type="button"
                onClick={handleMarkVerified}
                disabled={verifying}
                className="px-3 py-1.5 text-xs font-medium bg-[#0076BA] text-white rounded hover:bg-[#051336] disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {verifying ? 'Confirming...' : 'Confirm Values Verified'}
              </button>
            )}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5">
          <div className="flex items-center gap-1">
            {canPreviewBinary && (
              <button
                type="button"
                onClick={() => setActiveTab('preview')}
                className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                  activeTab === 'preview'
                    ? 'border-[#0076BA] text-[#0076BA] bg-white'
                    : 'border-transparent text-slate-600 hover:text-[#051336]'
                }`}
              >
                Original Document (Page {initialPage})
              </button>
            )}
            <button
              type="button"
              onClick={() => setActiveTab('extracted')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'extracted'
                  ? 'border-[#0076BA] text-[#0076BA] bg-white'
                  : 'border-transparent text-slate-600 hover:text-[#051336]'
              }`}
            >
              Extracted Text &amp; Tables ({chunks.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('structured')}
              className={`px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                activeTab === 'structured'
                  ? 'border-[#0076BA] text-[#0076BA] bg-white'
                  : 'border-transparent text-slate-600 hover:text-[#051336]'
              }`}
            >
              Structured Materials &amp; Formulations (
              {materials.length + formulations.length})
            </button>
          </div>
          {doc?.ocrUsed && (
            <div className="text-xs text-slate-600 flex items-center gap-1.5">
              <Layers className="h-3.5 w-3.5 text-[#1C9AD6]" />
              <span>
                OCR Processed
                {doc.ocrConfidence !== null
                  ? ` · ${Math.round(doc.ocrConfidence * 100)}% confidence`
                  : ''}
              </span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 bg-white">
          {loading ? (
            <div className="space-y-3">
              <div className="h-6 w-1/3 bg-slate-100 rounded" />
              <div className="h-40 w-full bg-slate-100 rounded" />
            </div>
          ) : error ? (
            <div className="border border-[#D41D26]/30 bg-red-50 p-4 rounded text-sm text-[#D41D26]">
              {error}
            </div>
          ) : activeTab === 'preview' && canPreviewBinary ? (
            <div className="h-full min-h-[500px] border border-slate-200 rounded bg-slate-50 overflow-hidden">
              {previewUrl ? (
                doc?.fileType === 'PDF' ? (
                  <iframe
                    src={`${previewUrl}#page=${initialPage}`}
                    title={doc.fileName}
                    className="h-full w-full min-h-[520px]"
                  />
                ) : (
                  <div className="flex h-full items-center justify-center p-4 overflow-auto">
                    <img
                      src={previewUrl}
                      alt={doc?.fileName || 'Document scan'}
                      className="max-h-full max-w-full object-contain border border-slate-200 shadow-sm"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                )
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-slate-500">
                  Original preview unavailable. Switch to Extracted Text &amp; Tables.
                </div>
              )}
            </div>
          ) : activeTab === 'extracted' ? (
            <div className="space-y-4">
              {doc?.summary && (
                <div className="border border-slate-200 bg-slate-50 p-3.5 rounded text-xs text-slate-700 leading-relaxed">
                  <span className="font-semibold text-[#051336] block mb-1">
                    Indexed Technical Summary
                  </span>
                  {doc.summary}
                </div>
              )}
              {chunks.map((chunk) => {
                const isTargetPage = chunk.pageNumber === initialPage;
                return (
                  <div
                    key={chunk.id}
                    className={`border rounded p-4 ${
                      chunk.isLowConfidence
                        ? 'border-[#D41D26]/40 bg-red-50/40'
                        : isTargetPage
                        ? 'border-[#0076BA] bg-[#F0F9FF]/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-slate-100 text-xs">
                      <div className="font-semibold text-[#051336]">
                        Page {chunk.pageNumber} · {chunk.sectionTitle || 'Section'}
                      </div>
                      <div className="flex items-center gap-2 text-slate-500 font-mono">
                        <span>{chunk.contentType}</span>
                        {chunk.ocrConfidence !== null && (
                          <span>
                            · {Math.round(chunk.ocrConfidence * 100)}% OCR
                          </span>
                        )}
                        {chunk.isLowConfidence ? (
                          <span className="text-[#D41D26] font-sans font-medium flex items-center gap-1">
                            <AlertTriangle className="h-3 w-3" /> Verify
                          </span>
                        ) : (
                          chunk.ocrConfidence !== null && (
                            <span className="text-[#0076BA] font-sans flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" /> Clear
                            </span>
                          )
                        )}
                      </div>
                    </div>
                    <pre className="whitespace-pre-wrap font-sans text-xs text-slate-800 leading-relaxed overflow-x-auto">
                      {chunk.content}
                    </pre>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="space-y-6">
              <div>
                <h3 className="text-sm font-semibold text-[#051336] mb-2">
                  Extracted Raw Materials ({materials.length})
                </h3>
                {materials.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No structured material specification rows extracted from this document.
                  </p>
                ) : (
                  <div className="overflow-x-auto border border-slate-200 rounded">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="bg-[#051336] text-white">
                          <th className="px-3 py-2 font-semibold">Code</th>
                          <th className="px-3 py-2 font-semibold">Material</th>
                          <th className="px-3 py-2 font-semibold">Role</th>
                          <th className="px-3 py-2 font-semibold text-right">
                            Active Matter
                          </th>
                          <th className="px-3 py-2 font-semibold">pH / Visc.</th>
                          <th className="px-3 py-2 font-semibold text-right">
                            Cost / kg
                          </th>
                          <th className="px-3 py-2 font-semibold text-right">Page</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {materials.map((m) => (
                          <tr key={m.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono text-slate-700">
                              {m.materialCode || '—'}
                            </td>
                            <td className="px-3 py-2 font-medium text-[#051336]">
                              <div>{m.materialName}</div>
                              {m.chemicalName && (
                                <div className="text-[11px] text-slate-500">
                                  {m.chemicalName}
                                </div>
                              )}
                            </td>
                            <td className="px-3 py-2 text-slate-700">
                              {m.functionalRole || '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {m.activeMatterPct !== null
                                ? `${m.activeMatterPct}%`
                                : '—'}
                            </td>
                            <td className="px-3 py-2 text-slate-700">
                              {[m.phRange, m.viscosity].filter(Boolean).join(' · ') ||
                                '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              {m.costPerKg !== null
                                ? `${m.currency || 'USD'} ${m.costPerKg.toFixed(2)}`
                                : '—'}
                            </td>
                            <td className="px-3 py-2 text-right font-mono tabular-nums">
                              p.{m.pageNumber}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-[#051336] mb-2">
                  Extracted Formulations ({formulations.length})
                </h3>
                {formulations.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No formulation recipes extracted from this document.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {formulations.map((f) => (
                      <div
                        key={f.id}
                        className="border border-slate-200 rounded p-4 bg-slate-50/50"
                      >
                        <div className="flex items-center justify-between mb-2">
                          <div className="font-semibold text-sm text-[#051336]">
                            {f.formulationName}
                            {f.productCategory ? ` · ${f.productCategory}` : ''}
                          </div>
                          <div className="text-xs font-mono text-slate-600 tabular-nums">
                            Page {f.pageNumber}
                            {f.totalCostPerKg !== null
                              ? ` · Total Cost: $${f.totalCostPerKg.toFixed(3)}/kg`
                              : ''}
                          </div>
                        </div>
                        <div className="overflow-x-auto border border-slate-200 rounded bg-white">
                          <table className="w-full text-left text-xs border-collapse">
                            <thead>
                              <tr className="bg-slate-100 text-[#051336]">
                                <th className="px-3 py-1.5 font-semibold">Code</th>
                                <th className="px-3 py-1.5 font-semibold">
                                  Ingredient
                                </th>
                                <th className="px-3 py-1.5 font-semibold">Role</th>
                                <th className="px-3 py-1.5 font-semibold text-right">
                                  Dosage %
                                </th>
                                <th className="px-3 py-1.5 font-semibold text-right">
                                  Active %
                                </th>
                                <th className="px-3 py-1.5 font-semibold text-right">
                                  Cost/kg
                                </th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                              {(f.ingredientsJson || []).map((ing, idx) => (
                                <tr key={idx}>
                                  <td className="px-3 py-1.5 font-mono">
                                    {ing.materialCode || '—'}
                                  </td>
                                  <td className="px-3 py-1.5 font-medium">
                                    {ing.materialName}
                                  </td>
                                  <td className="px-3 py-1.5 text-slate-600">
                                    {ing.functionalRole || '—'}
                                  </td>
                                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                    {ing.dosagePct !== null
                                      ? `${ing.dosagePct}%`
                                      : '—'}
                                  </td>
                                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                    {ing.activeMatterPct !== null
                                      ? `${ing.activeMatterPct}%`
                                      : '—'}
                                  </td>
                                  <td className="px-3 py-1.5 text-right font-mono tabular-nums">
                                    {ing.costPerKg !== null
                                      ? `$${ing.costPerKg.toFixed(2)}`
                                      : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
