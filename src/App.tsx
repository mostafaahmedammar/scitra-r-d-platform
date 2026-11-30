import React, { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  FlaskConical,
  FolderCog,
  KeyRound,
  Layers,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ScitraLogo } from './components/ScitraLogo';
import { ChatWorkspace } from './components/ChatWorkspace';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { HarmonizationView } from './components/HarmonizationView';
import { TroubleshootingView } from './components/TroubleshootingView';
import { ChatSessionRecord } from './types';

type SectionId =
  | 'chat'
  | 'knowledge'
  | 'harmonization'
  | 'troubleshooting'
  | 'admin';

const SECTION_LABELS: Record<SectionId, string> = {
  chat: 'R&D Intelligence Assistant',
  knowledge: 'Knowledge Base',
  harmonization: 'Material Harmonization',
  troubleshooting: 'Formulation Troubleshooting',
  admin: 'Owner Document Management',
};

function AccessGate() {
  const { signInWithGoogle, setShareTokenAccess, authError, clearAuthError } =
    useAuth();
  const [shareInput, setShareInput] = useState('');
  const [joiningShare, setJoiningShare] = useState(false);

  const handleJoinShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareInput.trim()) return;
    setJoiningShare(true);
    try {
      await setShareTokenAccess(shareInput);
    } finally {
      setJoiningShare(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
      <header className="bg-[#051336] text-white border-b border-slate-800 px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <ScitraLogo variant="light" />
          <span className="text-xs text-slate-300 flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#1C9AD6]" />
            Your Files, Your Data
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-4xl grid grid-cols-1 md:grid-cols-2 bg-white border border-slate-200 rounded shadow-sm overflow-hidden">
          {/* Corporate Overview */}
          <div className="bg-[#051336] text-white p-8 flex flex-col justify-between">
            <div>
              <div className="text-xs font-semibold text-[#1C9AD6] mb-2">
                Industrial FMCG Technical Intelligence
              </div>
              <h1 className="text-2xl font-bold tracking-tight leading-snug">
                Scitra R&amp;D Platform
              </h1>
              <p className="text-xs text-slate-300 mt-3 leading-relaxed">
                An AI-powered R&amp;D decision-support system for material
                harmonization, formulation optimization, cost-in-use analysis,
                and root-cause troubleshooting.
              </p>

              <ul className="mt-6 space-y-2.5 text-xs text-slate-200">
                <li className="flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#1C9AD6] shrink-0 mt-0.5" />
                  <span>
                    Grounded strictly in internal TDS, SDS, COA, and formulation
                    spreadsheets
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#1C9AD6] shrink-0 mt-0.5" />
                  <span>
                    Role-based access control: Owner-managed repository with
                    read-only team links
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#1C9AD6] shrink-0 mt-0.5" />
                  <span>
                    Zero training on uploaded company files (Your Files, Your Data)
                  </span>
                </li>
              </ul>
            </div>

            <div className="mt-8 pt-4 border-t border-white/10 text-[11px] text-slate-400">
              Scitra Internal Engineering &amp; Formulation Systems
            </div>
          </div>

          {/* Authentication Controls */}
          <div className="p-8 flex flex-col justify-center space-y-6">
            <div>
              <h2 className="text-lg font-bold text-[#051336]">
                Workspace Authorization
              </h2>
              <p className="text-xs text-slate-600 mt-1">
                Sign in with your corporate Google account (Owner / R&amp;D Team)
                or enter a shared R&amp;D workspace link.
              </p>
            </div>

            {authError && (
              <div className="border border-[#D41D26]/40 bg-red-50 text-[#D41D26] p-3 rounded text-xs flex items-start justify-between gap-2">
                <span>{authError}</span>
                <button
                  type="button"
                  onClick={clearAuthError}
                  className="text-[#D41D26] shrink-0"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={signInWithGoogle}
              className="w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336] transition-colors"
            >
              <ShieldCheck className="h-4 w-4" />
              Sign In with Google (Owner / Team)
            </button>

            <div className="relative flex items-center">
              <div className="flex-grow border-t border-slate-200" />
              <span className="px-3 text-[11px] text-slate-400">
                Or open with shared link
              </span>
              <div className="flex-grow border-t border-slate-200" />
            </div>

            <form onSubmit={handleJoinShare} className="space-y-2.5">
              <label className="block text-xs font-semibold text-[#051336]">
                Shared R&amp;D Access Link or Token
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <KeyRound className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={shareInput}
                    onChange={(e) => setShareInput(e.target.value)}
                    placeholder="Paste ?share=... link or token"
                    className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0076BA]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={joiningShare || !shareInput.trim()}
                  className="px-4 py-2 text-xs font-semibold border border-[#0076BA] text-[#0076BA] rounded hover:bg-[#0076BA] hover:text-white disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {joiningShare ? 'Verifying...' : 'Open Link'}
                </button>
              </div>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}

function WorkspaceShell() {
  const { isOwner, isSharedLink, email, displayName, signOut, authFetch } =
    useAuth();
  const [section, setSection] = useState<SectionId>('chat');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const [sessions, setSessions] = useState<ChatSessionRecord[]>([]);
  const [activeSessionUuid, setActiveSessionUuid] = useState<string | null>(
    null
  );
  const [draftPrompt, setDraftPrompt] = useState<{
    text: string;
    mode?: 'general' | 'harmonization' | 'troubleshooting' | 'comparison';
    autoSend?: boolean;
  } | null>(null);
  const [confirmClearHistory, setConfirmClearHistory] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);

  const fetchSessions = useCallback(async () => {
    try {
      const res = await authFetch('/api/chat/sessions');
      if (res.ok) {
        const data = await res.json();
        setSessions(data.sessions || []);
      }
    } catch {
      // ignore transient errors
    }
  }, [authFetch]);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  const handleNewChat = () => {
    setActiveSessionUuid(null);
    setSection('chat');
    setSidebarOpen(false);
  };

  const handleLaunchAnalysis = (
    prompt: string,
    mode: 'harmonization' | 'troubleshooting' | 'comparison'
  ) => {
    setActiveSessionUuid(null);
    setDraftPrompt({ text: prompt, mode, autoSend: true });
    setSection('chat');
  };

  const handleClearAllHistory = async () => {
    if (!isOwner) return;
    setClearingHistory(true);
    try {
      const res = await authFetch('/api/chat/sessions', { method: 'DELETE' });
      if (res.ok) {
        setSessions([]);
        setActiveSessionUuid(null);
        setConfirmClearHistory(false);
      }
    } finally {
      setClearingHistory(false);
    }
  };

  const navItems: Array<{
    id: SectionId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    ownerOnly?: boolean;
  }> = [
    { id: 'chat', label: 'R&D Assistant', icon: MessageSquare },
    { id: 'knowledge', label: 'Knowledge Base', icon: BookOpen },
    { id: 'harmonization', label: 'Material Harmonization', icon: Layers },
    {
      id: 'troubleshooting',
      label: 'Formulation Troubleshooting',
      icon: FlaskConical,
    },
    {
      id: 'admin',
      label: 'Document Management',
      icon: FolderCog,
      ownerOnly: true,
    },
  ];

  const accessBadgeLabel = isOwner
    ? 'Owner (Admin)'
    : isSharedLink
    ? 'Shared-Link User (Read-Only)'
    : 'R&D Team Member (Read-Only)';

  return (
    <div className="flex h-screen w-full overflow-hidden bg-white text-[#051336]">
      {/* Mobile Sidebar Backdrop */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-[#051336]/50 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar (#051336 Navy) */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[264px] bg-[#051336] text-white flex flex-col border-r border-slate-800 transition-transform duration-150 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between">
          <ScitraLogo variant="light" />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="lg:hidden text-slate-300 hover:text-white"
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-3">
          <button
            type="button"
            onClick={handleNewChat}
            className="w-full inline-flex items-center justify-center gap-2 px-3.5 py-2.5 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#1C9AD6] transition-colors"
          >
            <Plus className="h-4 w-4" />
            New Chat
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="px-3 space-y-1">
          {navItems
            .filter((item) => !item.ownerOnly || isOwner)
            .map((item) => {
              const Icon = item.icon;
              const isActive = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSection(item.id);
                    setSidebarOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded transition-colors text-left ${
                    isActive
                      ? 'bg-[#0076BA] text-white'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
        </nav>

        {/* Chat History */}
        <div className="mt-5 flex-1 flex flex-col min-h-0 border-t border-white/10 pt-3">
          <div className="px-4 pb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold text-slate-400">
              Chat History
            </span>
            {isOwner && sessions.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearHistory(true)}
                className="text-[11px] text-slate-400 hover:text-[#D41D26] inline-flex items-center gap-1"
                title="Clear all conversation history"
              >
                <Trash2 className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto px-3 space-y-1 pb-3">
            {sessions.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-slate-500">
                No previous sessions
              </div>
            ) : (
              sessions.map((s) => {
                const isSelected =
                  section === 'chat' && activeSessionUuid === s.sessionUuid;
                return (
                  <button
                    key={s.sessionUuid}
                    type="button"
                    onClick={() => {
                      setActiveSessionUuid(s.sessionUuid);
                      setSection('chat');
                      setSidebarOpen(false);
                    }}
                    className={`w-full text-left px-2.5 py-2 rounded text-xs transition-colors ${
                      isSelected
                        ? 'bg-white/15 text-white font-medium'
                        : 'text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <div className="truncate">{s.title}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                      {s.mode} · {new Date(s.updatedAt).toLocaleDateString()}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Privacy Statement Footer */}
        <div className="border-t border-white/10 p-3.5 text-[11px] text-slate-300 bg-[#040F2B]">
          <div className="font-semibold text-white flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#1C9AD6]" />
            Your Files, Your Data
          </div>
          <p className="text-[10px] text-slate-400 mt-1 leading-relaxed">
            Private storage &amp; RBAC enforced. Company documents are never
            used for AI model training.
          </p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-screen">
        {/* Top Header */}
        <header className="h-14 border-b border-slate-200 bg-white px-5 flex items-center justify-between gap-8 shrink-0">
          {/* Zone 1: Title & Section */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-1.5 text-[#051336] hover:bg-slate-100 rounded"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="font-bold text-[#051336] whitespace-nowrap shrink-0">
                Scitra R&amp;D Platform
              </span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="text-slate-600 font-medium truncate">
                {SECTION_LABELS[section]}
              </span>
            </div>
          </div>

          {/* Zone 2: User Access Indicator & Sign Out */}
          <div className="flex items-center gap-4 shrink-0">
            <div className="hidden sm:flex items-center gap-2 text-xs text-slate-600 whitespace-nowrap">
              <span
                className={`font-semibold ${
                  isOwner ? 'text-[#0076BA]' : 'text-[#051336]'
                }`}
              >
                {accessBadgeLabel}
              </span>
              {(email || displayName) && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-500 max-w-[180px] truncate">
                    {email || displayName}
                  </span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={signOut}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-300 text-[#051336] rounded hover:border-[#0076BA] whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
        </header>

        {/* Active Section Viewport */}
        <main className="flex-1 min-h-0 overflow-y-auto bg-white">
          {section === 'chat' && (
            <ChatWorkspace
              sessionUuid={activeSessionUuid}
              initialDraftPrompt={draftPrompt}
              onClearInitialDraft={() => setDraftPrompt(null)}
              onSessionCreated={(uuid) => {
                setActiveSessionUuid(uuid);
                fetchSessions();
              }}
            />
          )}
          {section === 'knowledge' && <KnowledgeBaseView adminMode={false} />}
          {section === 'harmonization' && (
            <HarmonizationView onLaunchAnalysis={handleLaunchAnalysis} />
          )}
          {section === 'troubleshooting' && (
            <TroubleshootingView onLaunchAnalysis={handleLaunchAnalysis} />
          )}
          {section === 'admin' && isOwner && (
            <KnowledgeBaseView adminMode={true} />
          )}
        </main>
      </div>

      {/* Owner-Only Clear Chat History Confirmation */}
      {isOwner && confirmClearHistory && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#051336]/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-white border border-slate-300 rounded shadow-xl overflow-hidden">
            <div className="bg-[#D41D26] px-5 py-3 text-white flex items-center justify-between">
              <h2 className="text-sm font-semibold">
                Clear All Conversation History
              </h2>
              <button
                type="button"
                onClick={() => setConfirmClearHistory(false)}
                className="text-white/80 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-slate-700">
              Permanently delete all {sessions.length} saved R&amp;D conversation
              threads? Uploaded Knowledge Base documents will not be affected.
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <button
                type="button"
                onClick={() => setConfirmClearHistory(false)}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded bg-white"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleClearAllHistory}
                disabled={clearingHistory}
                className="px-4 py-2 text-xs font-semibold bg-[#D41D26] text-white rounded hover:bg-red-700 disabled:opacity-50"
              >
                {clearingHistory ? 'Clearing...' : 'Clear All History'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function AppRouter() {
  const { loading, authenticated } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen bg-white flex items-center justify-center">
        <div className="text-center space-y-3">
          <ScitraLogo variant="dark" />
          <div className="text-xs text-slate-500">
            Verifying workspace authorization...
          </div>
        </div>
      </div>
    );
  }

  return authenticated ? <WorkspaceShell /> : <AccessGate />;
}

export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
    </AuthProvider>
  );
}
