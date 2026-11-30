import React, { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  AlertTriangle,
  Database,
  ExternalLink,
  FileText,
  Globe,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ChatMessageRecord, DocumentRecord } from '../types';
import { DocumentViewerModal } from './DocumentViewerModal';

const SUGGESTED_PROMPTS = [
  {
    title: 'Material Harmonization',
    prompt: 'Find material harmonization opportunities across our formulations.',
    mode: 'harmonization' as const,
  },
  {
    title: 'Cost-in-Use Comparison',
    prompt: 'Compare two raw materials based on functionality and cost-in-use.',
    mode: 'comparison' as const,
  },
  {
    title: 'Surfactant Alternatives',
    prompt: 'Identify alternatives for an existing surfactant.',
    mode: 'harmonization' as const,
  },
  {
    title: 'Viscosity Troubleshooting',
    prompt: 'Investigate a formulation viscosity failure.',
    mode: 'troubleshooting' as const,
  },
  {
    title: 'Formulation Cost Reduction',
    prompt: 'Compare two formulations and identify cost-saving opportunities.',
    mode: 'comparison' as const,
  },
  {
    title: 'External Supplier Research',
    prompt: 'Search the web for alternative materials with equivalent performance.',
    mode: 'comparison' as const,
  },
];

interface ChatWorkspaceProps {
  sessionUuid: string | null;
  initialDraftPrompt?: {
    text: string;
    mode?: 'general' | 'harmonization' | 'troubleshooting' | 'comparison';
    autoSend?: boolean;
  } | null;
  onClearInitialDraft?: () => void;
  onSessionCreated: (uuid: string) => void;
}

export function ChatWorkspace({
  sessionUuid,
  initialDraftPrompt,
  onClearInitialDraft,
  onSessionCreated,
}: ChatWorkspaceProps) {
  const { authFetch } = useAuth();
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [loadingSession, setLoadingSession] = useState(false);
  const [question, setQuestion] = useState('');
  const [mode, setMode] = useState<
    'general' | 'harmonization' | 'troubleshooting' | 'comparison'
  >('general');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [folderFilter, setFolderFilter] = useState('ALL');
  const [enableWebSearch, setEnableWebSearch] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [folders, setFolders] = useState<string[]>([]);
  const [viewerTarget, setViewerTarget] = useState<{
    documentId: number;
    pageNumber: number;
  } | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    authFetch('/api/documents')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.documents) {
          const unique = Array.from(
            new Set(
              (data.documents as DocumentRecord[]).map((d) => d.folderPath)
            )
          ).sort();
          setFolders(unique);
        }
      })
      .catch(() => {});
  }, [authFetch]);

  useEffect(() => {
    if (!sessionUuid) {
      setMessages([]);
      return;
    }
    let active = true;
    setLoadingSession(true);
    setError(null);
    authFetch(`/api/chat/sessions/${sessionUuid}`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Failed to load chat.');
        if (active) {
          setMessages(data.messages || []);
          if (data.session?.mode) setMode(data.session.mode);
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load chat.');
        }
      })
      .finally(() => {
        if (active) setLoadingSession(false);
      });

    return () => {
      active = false;
    };
  }, [sessionUuid, authFetch]);

  const submitQuestion = async (
    textToSend: string,
    modeToUse: 'general' | 'harmonization' | 'troubleshooting' | 'comparison'
  ) => {
    const trimmed = textToSend.trim();
    if (!trimmed || submitting) return;

    setSubmitting(true);
    setError(null);

    const optimisticUserMsg: ChatMessageRecord = {
      id: Date.now(),
      sessionId: 0,
      role: 'user',
      content: trimmed,
      usedWebSearch: false,
      internalSources: null,
      externalSources: null,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUserMsg]);
    setQuestion('');

    try {
      const res = await authFetch('/api/chat/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionUuid: sessionUuid || undefined,
          question: trimmed,
          mode: modeToUse,
          categoryFilter,
          folderFilter,
          enableWebSearch,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to generate technical response.');
      }

      if (!sessionUuid && data.session?.sessionUuid) {
        onSessionCreated(data.session.sessionUuid);
      }

      setMessages((prev) => [
        ...prev.slice(0, -1),
        data.userMessage,
        data.assistantMessage,
      ]);
    } catch (err: unknown) {
      setMessages((prev) => prev.slice(0, -1));
      setQuestion(trimmed);
      setError(
        err instanceof Error ? err.message : 'Failed to process R&D query.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  useEffect(() => {
    if (!initialDraftPrompt) return;
    const nextMode = initialDraftPrompt.mode || 'general';
    setMode(nextMode);
    if (initialDraftPrompt.autoSend) {
      submitQuestion(initialDraftPrompt.text, nextMode);
    } else {
      setQuestion(initialDraftPrompt.text);
    }
    onClearInitialDraft?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraftPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, submitting]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submitQuestion(question, mode);
  };

  const isSafeExternalUrl = (uri: string) => {
    try {
      const u = new URL(uri);
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  };

  return (
    <div className="flex flex-col h-full bg-white">
      {/* Main Scrollable Thread */}
      <div className="flex-1 overflow-y-auto px-6 py-6">
        <div className="max-w-5xl mx-auto space-y-6">
          {loadingSession ? (
            <div className="space-y-4">
              <div className="h-20 bg-slate-100 rounded" />
              <div className="h-48 bg-slate-100 rounded" />
            </div>
          ) : messages.length === 0 ? (
            <div className="py-8 space-y-8">
              <div className="border-b border-slate-200 pb-6">
                <div className="text-xs font-semibold text-[#0076BA] mb-2">
                  Technical Knowledge &amp; Decision-Support System
                </div>
                <h1 className="text-2xl font-bold text-[#051336] tracking-tight">
                  Scitra R&amp;D Intelligence Workspace
                </h1>
                <p className="text-sm text-slate-600 mt-2 max-w-2xl leading-relaxed">
                  Analyze internal raw material specifications, evaluate
                  harmonization opportunities, calculate cost-in-use impacts,
                  and troubleshoot formulation failures with full document
                  traceability.
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#051336]">
                    <ShieldCheck className="h-4 w-4 text-[#0076BA]" />
                    Your Files, Your Data
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>Default retrieval: Internal Scitra Knowledge Base</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    External web research runs only when explicitly requested
                  </span>
                </div>
              </div>

              <div>
                <h2 className="text-xs font-semibold text-[#051336] mb-3">
                  Suggested Technical Investigations
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {SUGGESTED_PROMPTS.map((item) => (
                    <button
                      key={item.prompt}
                      type="button"
                      onClick={() => {
                        setQuestion(item.prompt);
                        setMode(item.mode);
                      }}
                      className="text-left border border-slate-200 rounded p-4 bg-white hover:border-[#0076BA] hover:bg-slate-50/60 transition-colors"
                    >
                      <div className="text-xs font-semibold text-[#0076BA] mb-1">
                        {item.title}
                      </div>
                      <div className="text-xs text-[#051336] leading-relaxed">
                        {item.prompt}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-3xl bg-[#051336] text-white px-4 py-3 rounded text-sm leading-relaxed shadow-sm">
                    <div className="text-[11px] text-slate-300 mb-1 font-medium">
                      R&amp;D Engineer Query
                    </div>
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  </div>
                </div>
              ) : (
                <div
                  key={msg.id}
                  className="border border-slate-200 rounded bg-white shadow-sm overflow-hidden"
                >
                  {/* Response Header Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 border-b border-slate-200 px-5 py-2.5 text-xs">
                    <div className="font-semibold text-[#051336]">
                      Scitra R&amp;D Technical Assessment
                    </div>
                    <div className="flex items-center gap-3 text-slate-600">
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#0076BA]">
                        <Database className="h-3.5 w-3.5" />
                        Internal Knowledge Base
                      </span>
                      {msg.usedWebSearch && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1.5 font-medium text-[#1C9AD6]">
                            <Globe className="h-3.5 w-3.5" />
                            External Web Research Included
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Structured Technical Markdown Body */}
                  <div className="p-5 scitra-prose text-sm overflow-x-auto">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {msg.content}
                    </ReactMarkdown>
                  </div>

                  {/* Sources & Traceability Footer */}
                  {((msg.internalSources && msg.internalSources.length > 0) ||
                    (msg.externalSources && msg.externalSources.length > 0)) && (
                    <div className="border-t border-slate-200 bg-slate-50/70 px-5 py-4 space-y-4">
                      {msg.internalSources && msg.internalSources.length > 0 && (
                        <div>
                          <h3 className="text-xs font-semibold text-[#051336] mb-2 flex items-center gap-1.5">
                            <Database className="h-3.5 w-3.5 text-[#0076BA]" />
                            Internal Documents ({msg.internalSources.length})
                          </h3>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {msg.internalSources.map((src, idx) => (
                              <div
                                key={`${src.documentId}-${src.pageNumber}-${idx}`}
                                className={`border rounded p-3 bg-white text-xs ${
                                  src.needsManualVerification
                                    ? 'border-[#D41D26]/40'
                                    : 'border-slate-200'
                                }`}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="font-semibold text-[#051336] truncate flex items-center gap-1.5">
                                      <FileText className="h-3.5 w-3.5 text-[#0076BA] shrink-0" />
                                      <span className="truncate">
                                        {src.fileName}
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 truncate font-mono">
                                      {src.folderPath} · Page {src.pageNumber} ·{' '}
                                      {src.sectionTitle}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setViewerTarget({
                                        documentId: src.documentId,
                                        pageNumber: src.pageNumber,
                                      })
                                    }
                                    className="px-2 py-1 text-[11px] font-semibold text-[#0076BA] border border-[#0076BA]/30 rounded hover:bg-[#0076BA] hover:text-white transition-colors whitespace-nowrap shrink-0"
                                  >
                                    Open Page {src.pageNumber}
                                  </button>
                                </div>
                                {src.needsManualVerification && (
                                  <div className="mt-1.5 flex items-center gap-1 text-[11px] text-[#D41D26] font-medium">
                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                    OCR low confidence — verify original page
                                  </div>
                                )}
                                <p className="mt-2 text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                                  {src.excerpt}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {msg.externalSources && msg.externalSources.length > 0 && (
                        <div>
                          <h3 className="text-xs font-semibold text-[#051336] mb-2 flex items-center gap-1.5">
                            <Globe className="h-3.5 w-3.5 text-[#1C9AD6]" />
                            External Web Sources ({msg.externalSources.length})
                          </h3>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                            {msg.externalSources.map((ext, idx) =>
                              isSafeExternalUrl(ext.uri) ? (
                                <a
                                  key={`${ext.uri}-${idx}`}
                                  href={ext.uri}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="border border-slate-200 rounded p-3 bg-white hover:border-[#1C9AD6] transition-colors flex items-start justify-between gap-2 text-xs"
                                >
                                  <div className="min-w-0">
                                    <div className="font-semibold text-[#0076BA] truncate">
                                      {ext.title}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 truncate">
                                      {ext.sourceOrganization}
                                    </div>
                                  </div>
                                  <ExternalLink className="h-3.5 w-3.5 text-slate-400 shrink-0 mt-0.5" />
                                </a>
                              ) : null
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )
            )
          )}

          {submitting && (
            <div className="border border-slate-200 rounded p-5 bg-slate-50 text-xs text-slate-600">
              Retrieving matching R&amp;D documents, analyzing formulation tables,
              and verifying technical citations...
            </div>
          )}

          {error && (
            <div className="border border-[#D41D26]/30 bg-red-50 p-3.5 rounded text-xs text-[#D41D26]">
              {error}
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Composer Toolbar & Input */}
      <form
        onSubmit={handleSubmit}
        className="border-t border-slate-200 bg-slate-50/70 px-6 py-4"
      >
        <div className="max-w-5xl mx-auto space-y-2.5">
          {/* Retrieval & Mode Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={mode}
                onChange={(e) =>
                  setMode(
                    e.target.value as
                      | 'general'
                      | 'harmonization'
                      | 'troubleshooting'
                      | 'comparison'
                  )
                }
                aria-label="Analysis mode"
                className="px-2.5 py-1.5 border border-slate-300 rounded bg-white text-[#051336] font-medium focus:outline-none focus:border-[#0076BA]"
              >
                <option value="general">Mode: General R&amp;D</option>
                <option value="harmonization">Mode: Material Harmonization</option>
                <option value="comparison">Mode: Material / Cost Comparison</option>
                <option value="troubleshooting">Mode: Failure Troubleshooting</option>
              </select>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                aria-label="Filter RAG by category"
                className="px-2.5 py-1.5 border border-slate-300 rounded bg-white text-slate-700 focus:outline-none focus:border-[#0076BA]"
              >
                <option value="ALL">Category: All</option>
                <option value="TDS">TDS</option>
                <option value="SDS">SDS</option>
                <option value="COA">COA</option>
                <option value="Formulation">Formulation</option>
                <option value="Specification">Specification</option>
                <option value="Stability Study">Stability Study</option>
                <option value="Troubleshooting Report">Troubleshooting Report</option>
              </select>

              <select
                value={folderFilter}
                onChange={(e) => setFolderFilter(e.target.value)}
                aria-label="Filter RAG by folder path"
                className="px-2.5 py-1.5 border border-slate-300 rounded bg-white text-slate-700 max-w-[220px] focus:outline-none focus:border-[#0076BA]"
              >
                <option value="ALL">Folder: All Paths</option>
                {folders.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none px-2.5 py-1.5 border border-slate-300 rounded bg-white">
              <input
                type="checkbox"
                checked={enableWebSearch}
                onChange={(e) => setEnableWebSearch(e.target.checked)}
                className="accent-[#0076BA]"
              />
              <Globe
                className={`h-3.5 w-3.5 ${
                  enableWebSearch ? 'text-[#1C9AD6]' : 'text-slate-400'
                }`}
              />
              <span className="text-xs font-medium text-[#051336]">
                External Web Research ({enableWebSearch ? 'On' : 'Off'})
              </span>
            </label>
          </div>

          <div className="flex items-end gap-2.5">
            <textarea
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  submitQuestion(question, mode);
                }
              }}
              placeholder="Ask a technical question on raw materials, harmonization, cost-in-use, formulations, or troubleshooting..."
              className="flex-1 resize-none border border-slate-300 rounded bg-white px-3.5 py-2.5 text-sm text-[#051336] placeholder:text-slate-400 focus:outline-none focus:border-[#0076BA]"
            />
            <button
              type="submit"
              disabled={submitting || !question.trim()}
              className="inline-flex items-center gap-2 px-5 py-3 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336] disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Send className="h-4 w-4" />
              Analyze
            </button>
          </div>
        </div>
      </form>

      {viewerTarget && (
        <DocumentViewerModal
          documentId={viewerTarget.documentId}
          initialPage={viewerTarget.pageNumber}
          onClose={() => setViewerTarget(null)}
        />
      )}
    </div>
  );
}
