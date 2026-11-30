import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Edit3,
  Eye,
  FolderOpen,
  Lock,
  RefreshCw,
  Search,
  Share2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { DocumentRecord, InternalSourceRef } from '../types';
import { DocumentViewerModal } from './DocumentViewerModal';

const FOLDER_PRESETS = [
  'R&D / Raw Materials / Surfactants',
  'R&D / Raw Materials / Solvents',
  'R&D / Formulations / Dishwashing',
  'R&D / Formulations / Laundry',
  'R&D / Product Specifications',
  'R&D / Supplier Documents',
  'R&D / Stability Studies',
  'R&D / Troubleshooting',
];

const CATEGORIES = [
  'TDS',
  'SDS',
  'COA',
  'Formulation',
  'Specification',
  'Stability Study',
  'Troubleshooting Report',
  'Supplier Document',
  'Other',
];

const FILE_TYPES = ['PDF', 'DOCX', 'TXT', 'XLSX', 'XLS', 'JPG', 'PNG'];
const STATUS_OPTIONS = ['Pending', 'Processing', 'Indexed', 'Failed'];

interface KnowledgeBaseViewProps {
  adminMode?: boolean;
}

export function KnowledgeBaseView({ adminMode = false }: KnowledgeBaseViewProps) {
  const { authFetch, isOwner } = useAuth();
  const [docs, setDocs] = useState<DocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters & Search Mode
  const [searchMode, setSearchMode] = useState<'directory' | 'semantic'>(
    'directory'
  );
  const [search, setSearch] = useState('');
  const [semanticResults, setSemanticResults] = useState<InternalSourceRef[]>([]);
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [fileTypeFilter, setFileTypeFilter] = useState('ALL');
  const [folderFilter, setFolderFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');

  // Modals & Action states
  const [uploadOpen, setUploadOpen] = useState(false);
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [uploadFolder, setUploadFolder] = useState(FOLDER_PRESETS[0]);
  const [uploadCategory, setUploadCategory] = useState('TDS');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [viewingDoc, setViewingDoc] = useState<{
    id: number;
    page?: number;
  } | null>(null);
  const [editingDoc, setEditingDoc] = useState<DocumentRecord | null>(null);
  const [editFolder, setEditFolder] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const [confirmDeleteDoc, setConfirmDeleteDoc] = useState<DocumentRecord | null>(
    null
  );
  const [confirmDeleteAllOpen, setConfirmDeleteAllOpen] = useState(false);
  const [deleteAllConfirmText, setDeleteAllConfirmText] = useState('');
  const [deleting, setDeleting] = useState(false);

  // Owner Share Link state
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const [copiedShare, setCopiedShare] = useState(false);
  const [rotatingShare, setRotatingShare] = useState(false);

  const fetchDocuments = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
      if (fileTypeFilter !== 'ALL') params.set('fileType', fileTypeFilter);
      if (folderFilter !== 'ALL') params.set('folderPath', folderFilter);
      if (statusFilter !== 'ALL') params.set('status', statusFilter);

      const res = await authFetch(`/api/documents?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to load documents.');
      }
      setDocs(data.documents || []);
      setError(null);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }, [authFetch, search, categoryFilter, fileTypeFilter, folderFilter, statusFilter]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const runSemanticSearch = useCallback(async () => {
    if (!search.trim()) {
      setSemanticResults([]);
      return;
    }
    setSemanticLoading(true);
    try {
      const params = new URLSearchParams({ q: search.trim() });
      if (categoryFilter !== 'ALL') params.set('category', categoryFilter);
      if (folderFilter !== 'ALL') params.set('folderPath', folderFilter);
      const res = await authFetch(`/api/kb/search?${params.toString()}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Semantic search failed.');
      setSemanticResults(data.results || []);
      setError(null);
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Semantic search failed.'
      );
    } finally {
      setSemanticLoading(false);
    }
  }, [authFetch, search, categoryFilter, folderFilter]);

  // Poll while any document is Pending or Processing
  useEffect(() => {
    const hasActive = docs.some(
      (d) => d.processingStatus === 'Pending' || d.processingStatus === 'Processing'
    );
    if (!hasActive) return;
    const timer = setInterval(fetchDocuments, 2500);
    return () => clearInterval(timer);
  }, [docs, fetchDocuments]);

  // Load share link for Owner
  useEffect(() => {
    if (!isOwner) return;
    authFetch('/api/share-links')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.shareLink?.token) {
          setShareUrl(`${window.location.origin}/?share=${data.shareLink.token}`);
        }
      })
      .catch(() => {});
  }, [isOwner, authFetch]);

  const uniqueFolders = useMemo(() => {
    const set = new Set<string>(FOLDER_PRESETS);
    docs.forEach((d) => set.add(d.folderPath));
    return Array.from(set).sort();
  }, [docs]);

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner || selectedFiles.length === 0) return;

    setUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append('folderPath', uploadFolder.trim() || 'R&D / Uncategorized');
      formData.append('category', uploadCategory);
      selectedFiles.forEach((f) => formData.append('files', f));

      const res = await authFetch('/api/documents/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Upload failed.');
      }
      setUploadOpen(false);
      setSelectedFiles([]);
      await fetchDocuments();
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoc || !isOwner) return;
    setSavingEdit(true);
    try {
      const res = await authFetch(`/api/documents/${editingDoc.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          folderPath: editFolder.trim(),
          category: editCategory,
        }),
      });
      if (res.ok) {
        setEditingDoc(null);
        await fetchDocuments();
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleReprocess = async (docId: number) => {
    if (!isOwner) return;
    await authFetch(`/api/documents/${docId}/reprocess`, { method: 'POST' });
    await fetchDocuments();
  };

  const handleDeleteSingle = async () => {
    if (!confirmDeleteDoc || !isOwner) return;
    setDeleting(true);
    try {
      const res = await authFetch(`/api/documents/${confirmDeleteDoc.id}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setConfirmDeleteDoc(null);
        await fetchDocuments();
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleDeleteAll = async () => {
    if (!isOwner || deleteAllConfirmText !== 'DELETE ALL') return;
    setDeleting(true);
    try {
      const res = await authFetch('/api/documents', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmDeleteAll: true }),
      });
      if (res.ok) {
        setConfirmDeleteAllOpen(false);
        setDeleteAllConfirmText('');
        await fetchDocuments();
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleRotateShareLink = async () => {
    if (!isOwner) return;
    setRotatingShare(true);
    try {
      const res = await authFetch('/api/share-links/rotate', { method: 'POST' });
      const data = await res.json();
      if (res.ok && data?.shareLink?.token) {
        setShareUrl(`${window.location.origin}/?share=${data.shareLink.token}`);
      }
    } finally {
      setRotatingShare(false);
    }
  };

  const handleCopyShareLink = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    setCopiedShare(true);
    setTimeout(() => setCopiedShare(false), 2000);
  };

  const indexedCount = docs.filter((d) => d.processingStatus === 'Indexed').length;
  const ocrVerifyCount = docs.filter((d) => d.needsManualVerification).length;

  return (
    <div className="flex flex-col gap-5 p-6 max-w-[1400px] mx-auto w-full">
      {/* Header & Privacy Banner */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-[#051336] tracking-tight">
            {adminMode ? 'Document Management Console' : 'R&D Knowledge Base'}
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Searchable technical repository for TDS, SDS, COA, formulations,
            specifications, stability studies, and troubleshooting reports.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#051336]">
              <Lock className="h-3.5 w-3.5 text-[#0076BA]" />
              Your Files, Your Data
            </span>
            <span aria-hidden="true">·</span>
            <span>Private storage · Zero model training on company files</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums font-medium">
              {indexedCount} / {docs.length} documents indexed
            </span>
            {ocrVerifyCount > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-[#D41D26] font-medium tabular-nums">
                  {ocrVerifyCount} OCR verification alert
                  {ocrVerifyCount > 1 ? 's' : ''}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Owner-Only Action Controls */}
        {isOwner && (
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336] transition-colors whitespace-nowrap"
            >
              <Upload className="h-4 w-4" />
              Upload Files
            </button>
            {docs.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmDeleteAllOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-[#D41D26]/40 text-[#D41D26] bg-white rounded hover:bg-red-50 transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete All
              </button>
            )}
          </div>
        )}
      </div>

      {/* Owner-Only Shared R&D Link Control */}
      {isOwner && shareUrl && (
        <div className="flex flex-wrap items-center justify-between gap-3 border border-slate-200 bg-slate-50 px-4 py-3 rounded">
          <div className="flex items-center gap-2.5 min-w-0">
            <Share2 className="h-4 w-4 text-[#0076BA] shrink-0" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-[#051336]">
                R&amp;D Team Read-Only Shared Link
              </div>
              <div className="text-[11px] text-slate-600 truncate font-mono max-w-xl">
                {shareUrl}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleCopyShareLink}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-[#051336] rounded hover:border-[#0076BA] whitespace-nowrap"
            >
              {copiedShare ? (
                <>
                  <Check className="h-3.5 w-3.5 text-[#0076BA]" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-slate-500" />
                  Copy Link
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleRotateShareLink}
              disabled={rotatingShare}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white border border-slate-300 text-slate-700 rounded hover:border-[#0076BA] disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${rotatingShare ? 'animate-spin' : ''}`}
              />
              Rotate Link
            </button>
          </div>
        </div>
      )}

      {/* Search Mode & Multi-Faceted Filters */}
      <div className="space-y-3 bg-white border border-slate-200 p-3.5 rounded">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded">
            <button
              type="button"
              onClick={() => setSearchMode('directory')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                searchMode === 'directory'
                  ? 'bg-white text-[#051336] shadow-sm'
                  : 'text-slate-600 hover:text-[#051336]'
              }`}
            >
              Document Directory
            </button>
            <button
              type="button"
              onClick={() => setSearchMode('semantic')}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${
                searchMode === 'semantic'
                  ? 'bg-white text-[#0076BA] shadow-sm'
                  : 'text-slate-600 hover:text-[#051336]'
              }`}
            >
              Semantic Content Search
            </button>
          </div>
          {searchMode === 'semantic' && (
            <span className="text-[11px] text-slate-500">
              Searches across extracted PDF/OCR pages, Word tables, and Excel
              formulation sheets
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <div className="md:col-span-2 relative flex gap-2">
            <div className="relative flex-1">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && searchMode === 'semantic') {
                    e.preventDefault();
                    runSemanticSearch();
                  }
                }}
                placeholder={
                  searchMode === 'semantic'
                    ? 'Search chemical specs, active matter %, pH, viscosity, or failures...'
                    : 'Search filename, folder path, or summary...'
                }
                className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0076BA]"
              />
            </div>
            {searchMode === 'semantic' && (
              <button
                type="button"
                onClick={runSemanticSearch}
                disabled={semanticLoading || !search.trim()}
                className="px-3.5 py-2 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336] disabled:opacity-50 whitespace-nowrap"
              >
                {semanticLoading ? 'Searching...' : 'Search'}
              </button>
            )}
          </div>
          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by category"
            className="px-3 py-2 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0076BA]"
          >
            <option value="ALL">All Categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select
            value={folderFilter}
            onChange={(e) => setFolderFilter(e.target.value)}
            aria-label="Filter by folder path"
            className="px-3 py-2 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0076BA]"
          >
            <option value="ALL">All Folder Paths</option>
            {uniqueFolders.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <select
              value={fileTypeFilter}
              onChange={(e) => setFileTypeFilter(e.target.value)}
              aria-label="Filter by file type"
              className="w-1/2 px-2.5 py-2 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0076BA]"
            >
              <option value="ALL">All Types</option>
              {FILE_TYPES.map((ft) => (
                <option key={ft} value={ft}>
                  {ft}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by processing status"
              className="w-1/2 px-2.5 py-2 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0076BA]"
            >
              <option value="ALL">All Status</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Document Table or Semantic Results */}
      {error && (
        <div className="border border-[#D41D26]/30 bg-red-50 p-3.5 rounded text-xs text-[#D41D26]">
          {error}
        </div>
      )}

      {searchMode === 'semantic' ? (
        <div className="space-y-3">
          {semanticLoading ? (
            <div className="border border-slate-200 rounded p-8 text-center text-xs text-slate-500">
              Searching vector index across R&amp;D documents...
            </div>
          ) : semanticResults.length === 0 ? (
            <div className="border border-slate-200 rounded p-10 text-center text-xs text-slate-500">
              {search.trim()
                ? 'No matching content excerpts found. Try broader technical terms or clear category/folder filters.'
                : 'Enter a chemical name, material code, specification parameter, or formulation issue and click Search.'}
            </div>
          ) : (
            semanticResults.map((hit, idx) => (
              <div
                key={`${hit.documentId}-${hit.pageNumber}-${idx}`}
                className={`border rounded bg-white p-4 space-y-2 ${
                  hit.needsManualVerification
                    ? 'border-[#D41D26]/40'
                    : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-[#051336]">
                      {hit.fileName}
                    </div>
                    <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {hit.folderPath} · {hit.category} · Page {hit.pageNumber} ·{' '}
                      {hit.sectionTitle}
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-[11px] font-mono text-[#0076BA] tabular-nums">
                      Match: {Math.round(hit.similarity * 100)}%
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setViewingDoc({
                          id: hit.documentId,
                          page: hit.pageNumber,
                        })
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#0076BA] border border-[#0076BA]/30 rounded hover:bg-[#0076BA] hover:text-white"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Open Page {hit.pageNumber}
                    </button>
                  </div>
                </div>
                {hit.needsManualVerification && (
                  <div className="flex items-center gap-1 text-[11px] text-[#D41D26] font-medium">
                    <AlertTriangle className="h-3 w-3 shrink-0" />
                    Low OCR confidence — verify extracted values on original page
                  </div>
                )}
                <pre className="whitespace-pre-wrap font-sans text-xs text-slate-700 bg-slate-50 border border-slate-100 rounded p-3 overflow-x-auto">
                  {hit.excerpt}
                </pre>
              </div>
            ))
          )}
        </div>
      ) : (
      <div className="border border-slate-200 rounded bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#051336] text-white">
              <th className="px-4 py-3 font-semibold whitespace-nowrap">
                Document Name
              </th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">
                Folder Path
              </th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">
                Document Type
              </th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">
                Category
              </th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">
                Upload Date
              </th>
              <th className="px-4 py-3 font-semibold whitespace-nowrap">
                Processing Status
              </th>
              <th className="px-4 py-3 font-semibold text-right whitespace-nowrap">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              Array.from({ length: 4 }).map((_, i) => (
                <tr key={i}>
                  <td colSpan={7} className="px-4 py-3">
                    <div className="h-5 bg-slate-100 rounded w-full" />
                  </td>
                </tr>
              ))
            ) : docs.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-6 py-12 text-center">
                  <div className="max-w-md mx-auto">
                    <FolderOpen className="h-8 w-8 text-slate-400 mx-auto mb-2.5" />
                    <div className="text-sm font-semibold text-[#051336]">
                      No documents in the Knowledge Base
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      {isOwner
                        ? 'Upload PDF, DOCX, TXT, XLSX/XLS formulation sheets, or scanned JPG/PNG technical files to index them for R&D intelligence.'
                        : 'The application owner has not uploaded documents matching your current filters yet.'}
                    </p>
                    {isOwner && (
                      <button
                        type="button"
                        onClick={() => setUploadOpen(true)}
                        className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336]"
                      >
                        <Upload className="h-3.5 w-3.5" />
                        Upload First Document
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ) : (
              docs.map((doc) => (
                <tr key={doc.id} className="hover:bg-slate-50/80 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-medium text-[#051336]">{doc.fileName}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                      {(doc.fileSize / 1024).toFixed(1)} KB · {doc.pageCount} page
                      {doc.pageCount === 1 ? '' : 's'}
                      {doc.ocrUsed && (
                        <>
                          {' · '}
                          <span className="text-[#1C9AD6] font-medium">
                            OCR
                            {doc.ocrConfidence !== null
                              ? ` (${Math.round(doc.ocrConfidence * 100)}%)`
                              : ''}
                          </span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-slate-700 font-mono text-[11px]">
                    {doc.folderPath}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-700">
                    {doc.fileType}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{doc.category}</td>
                  <td className="px-4 py-3 text-slate-600 tabular-nums whitespace-nowrap">
                    {new Date(doc.uploadedAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <div className="flex flex-col gap-0.5">
                      <span
                        className={`font-semibold ${
                          doc.processingStatus === 'Indexed'
                            ? 'text-[#0076BA]'
                            : doc.processingStatus === 'Failed'
                            ? 'text-[#D41D26]'
                            : 'text-[#1C9AD6]'
                        }`}
                      >
                        {doc.processingStatus}
                      </span>
                      {doc.needsManualVerification && (
                        <span className="inline-flex items-center gap-1 text-[11px] text-[#D41D26] font-medium">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          Verify OCR
                        </span>
                      )}
                      {doc.processingStatus === 'Failed' && doc.processingError && (
                        <span
                          className="text-[11px] text-[#D41D26] max-w-[180px] truncate"
                          title={doc.processingError}
                        >
                          {doc.processingError}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setViewingDoc({ id: doc.id, page: 1 })}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#0076BA] border border-slate-200 rounded hover:border-[#0076BA] bg-white"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        View
                      </button>
                      {isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingDoc(doc);
                              setEditFolder(doc.folderPath);
                              setEditCategory(doc.category);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:border-[#0076BA] bg-white"
                            title="Edit folder path & category"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReprocess(doc.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-slate-700 border border-slate-200 rounded hover:border-[#0076BA] bg-white"
                            title="Reprocess OCR & Embeddings"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            Reprocess
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteDoc(doc)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-[#D41D26] border border-slate-200 rounded hover:border-[#D41D26] hover:bg-red-50 bg-white"
                            title="Delete document"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            Delete
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      )}

      {/* Document Viewer Modal */}
      {viewingDoc !== null && (
        <DocumentViewerModal
          documentId={viewingDoc.id}
          initialPage={viewingDoc.page || 1}
          onClose={() => setViewingDoc(null)}
          onUpdated={fetchDocuments}
        />
      )}

      {/* Owner-Only Upload Modal */}
      {isOwner && uploadOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#051336]/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleUploadSubmit}
            className="w-full max-w-lg bg-white border border-slate-300 rounded shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#051336] px-5 py-3.5 text-white">
              <h2 className="text-sm font-semibold">
                Upload Technical Documents
              </h2>
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#051336] mb-1.5">
                  Folder Path (searchable retrieval context)
                </label>
                <input
                  type="text"
                  list="scitra-folder-presets"
                  value={uploadFolder}
                  onChange={(e) => setUploadFolder(e.target.value)}
                  required
                  placeholder="R&D / Raw Materials / Surfactants"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0076BA]"
                />
                <datalist id="scitra-folder-presets">
                  {FOLDER_PRESETS.map((p) => (
                    <option key={p} value={p} />
                  ))}
                </datalist>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#051336] mb-1.5">
                  Document Category
                </label>
                <select
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0076BA]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#051336] mb-1.5">
                  Files (PDF, DOCX, TXT, XLSX, XLS, JPG, PNG · Max 25MB each)
                </label>
                <input
                  type="file"
                  multiple
                  accept=".pdf,.docx,.txt,.xlsx,.xls,.jpg,.jpeg,.png"
                  onChange={(e) =>
                    setSelectedFiles(Array.from(e.target.files || []))
                  }
                  className="w-full text-xs border border-dashed border-slate-300 rounded p-4 bg-slate-50 cursor-pointer"
                />
                {selectedFiles.length > 0 && (
                  <div className="mt-2 text-xs text-slate-600">
                    Selected: {selectedFiles.map((f) => f.name).join(', ')}
                  </div>
                )}
              </div>

              <div className="bg-slate-50 border border-slate-200 p-3 rounded text-[11px] text-slate-600">
                <strong className="text-[#051336]">Your Files, Your Data:</strong>{' '}
                Scanned PDFs and images automatically route through Scitra OCR
                with numerical confidence scoring. Low-confidence readings are
                flagged for manual verification.
              </div>

              {uploadError && (
                <div className="text-xs text-[#D41D26] bg-red-50 border border-[#D41D26]/30 p-2.5 rounded">
                  {uploadError}
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setUploadOpen(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded bg-white hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploading || selectedFiles.length === 0}
                className="px-4 py-2 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336] disabled:opacity-50"
              >
                {uploading ? 'Uploading & Indexing...' : 'Upload & Process'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Owner-Only Edit Metadata Modal */}
      {isOwner && editingDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#051336]/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-md bg-white border border-slate-300 rounded shadow-xl overflow-hidden"
          >
            <div className="flex items-center justify-between bg-[#051336] px-5 py-3 text-white">
              <h2 className="text-sm font-semibold">Edit Document Metadata</h2>
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                className="text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div className="text-xs font-medium text-slate-600">
                File: <span className="text-[#051336]">{editingDoc.fileName}</span>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#051336] mb-1">
                  Folder Path
                </label>
                <input
                  type="text"
                  list="scitra-folder-presets"
                  value={editFolder}
                  onChange={(e) => setEditFolder(e.target.value)}
                  required
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0076BA]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#051336] mb-1">
                  Category
                </label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0076BA]"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setEditingDoc(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded bg-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="px-4 py-2 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336]"
              >
                {savingEdit ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Owner-Only Single Delete Confirmation */}
      {isOwner && confirmDeleteDoc && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#051336]/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-300 rounded shadow-xl overflow-hidden">
            <div className="bg-[#D41D26] px-5 py-3 text-white flex items-center justify-between">
              <h2 className="text-sm font-semibold">Confirm Document Deletion</h2>
              <button
                type="button"
                onClick={() => setConfirmDeleteDoc(null)}
                className="text-white/80 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-2">
              <p>
                Permanently remove{' '}
                <strong className="text-[#051336]">
                  {confirmDeleteDoc.fileName}
                </strong>{' '}
                from private storage, vector index, and extracted material tables?
              </p>
              <p className="text-slate-500">This action cannot be undone.</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setConfirmDeleteDoc(null)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded bg-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteSingle}
                disabled={deleting}
                className="px-4 py-2 text-xs font-semibold bg-[#D41D26] text-white rounded hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'Deleting...' : 'Delete Document'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Owner-Only Delete All Confirmation */}
      {isOwner && confirmDeleteAllOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#051336]/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-300 rounded shadow-xl overflow-hidden">
            <div className="bg-[#D41D26] px-5 py-3 text-white flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                Delete All Knowledge Base Documents
              </h2>
              <button
                type="button"
                onClick={() => setConfirmDeleteAllOpen(false)}
                className="text-white/80 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700 space-y-3">
              <p>
                This will permanently delete all{' '}
                <strong className="tabular-nums">{docs.length}</strong> uploaded
                documents, vector chunks, and extracted material records.
              </p>
              <div>
                <label className="block font-semibold text-[#051336] mb-1">
                  Type <span className="font-mono text-[#D41D26]">DELETE ALL</span>{' '}
                  to confirm:
                </label>
                <input
                  type="text"
                  value={deleteAllConfirmText}
                  onChange={(e) => setDeleteAllConfirmText(e.target.value)}
                  placeholder="DELETE ALL"
                  className="w-full px-3 py-2 border border-slate-300 rounded font-mono text-xs focus:outline-none focus:border-[#D41D26]"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  setConfirmDeleteAllOpen(false);
                  setDeleteAllConfirmText('');
                }}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded bg-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteAll}
                disabled={deleting || deleteAllConfirmText !== 'DELETE ALL'}
                className="px-4 py-2 text-xs font-semibold bg-[#D41D26] text-white rounded hover:bg-red-700 disabled:opacity-50"
              >
                {deleting ? 'Deleting All...' : 'Delete All Documents'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
