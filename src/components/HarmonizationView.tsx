import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  Eye,
  Layers,
  Search,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ExtractedMaterialRecord } from '../types';
import { DocumentViewerModal } from './DocumentViewerModal';

interface HarmonizationViewProps {
  onLaunchAnalysis: (
    prompt: string,
    mode: 'harmonization' | 'comparison'
  ) => void;
}

export function HarmonizationView({
  onLaunchAnalysis,
}: HarmonizationViewProps) {
  const { authFetch } = useAuth();
  const [materials, setMaterials] = useState<ExtractedMaterialRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [viewerTarget, setViewerTarget] = useState<{
    documentId: number;
    pageNumber: number;
  } | null>(null);

  // Interactive Cost-in-Use Calculator state
  const [calcCostA, setCalcCostA] = useState('2.85');
  const [calcActiveA, setCalcActiveA] = useState('70');
  const [calcDosageA, setCalcDosageA] = useState('12');
  const [calcCostB, setCalcCostB] = useState('2.40');
  const [calcActiveB, setCalcActiveB] = useState('50');

  useEffect(() => {
    setLoading(true);
    authFetch('/api/materials')
      .then((r) => (r.ok ? r.json() : { materials: [] }))
      .then((data) => setMaterials(data.materials || []))
      .finally(() => setLoading(false));
  }, [authFetch]);

  const functionalRoles = useMemo(() => {
    const s = new Set<string>();
    materials.forEach((m) => {
      if (m.functionalRole) s.add(m.functionalRole);
    });
    return Array.from(s).sort();
  }, [materials]);

  const filtered = useMemo(() => {
    return materials.filter((m) => {
      if (roleFilter !== 'ALL' && m.functionalRole !== roleFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${m.materialCode || ''} ${m.materialName} ${
          m.chemicalName || ''
        } ${m.supplier || ''} ${m.functionalRole || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [materials, roleFilter, search]);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCompareSelected = () => {
    const chosen = materials.filter((m) => selectedIds.includes(m.id));
    const names = chosen
      .map((m) => `${m.materialName}${m.materialCode ? ` (${m.materialCode})` : ''}`)
      .join(', ');
    onLaunchAnalysis(
      `Evaluate material harmonization and alternative substitution across these internal raw materials: ${names}. Compare chemical composition, active matter %, ionic nature, compatibility, cost per kg active matter, cost-in-use, technical risks, and classify suitability with required lab validation.`,
      'harmonization'
    );
  };

  // Cost-in-use engineering math
  const costA = parseFloat(calcCostA) || 0;
  const activeA = (parseFloat(calcActiveA) || 0) / 100;
  const dosageA = (parseFloat(calcDosageA) || 0) / 100;
  const costB = parseFloat(calcCostB) || 0;
  const activeB = (parseFloat(calcActiveB) || 0) / 100;

  const costActiveA = activeA > 0 ? costA / activeA : null;
  const costActiveB = activeB > 0 ? costB / activeB : null;
  const equivalentDosageB =
    activeA > 0 && activeB > 0 ? (dosageA * activeA) / activeB : null;
  const contributionA = dosageA * costA;
  const contributionB =
    equivalentDosageB !== null ? equivalentDosageB * costB : null;
  const deltaPct =
    contributionA > 0 && contributionB !== null
      ? ((contributionA - contributionB) / contributionA) * 100
      : null;

  return (
    <div className="flex flex-col gap-6 p-6 max-w-[1400px] mx-auto w-full">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-bold text-[#051336] tracking-tight">
            Material Harmonization &amp; Cost Optimization
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Standardize raw material portfolios across formulations, compare
            active-matter unit economics, and evaluate technical compatibility.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {selectedIds.length >= 2 && (
            <button
              type="button"
              onClick={handleCompareSelected}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#1C9AD6] text-white rounded hover:bg-[#0076BA] transition-colors whitespace-nowrap"
            >
              Compare Selected ({selectedIds.length})
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              onLaunchAnalysis(
                'Analyze all indexed formulations and raw materials in the Scitra Knowledge Base to identify top material harmonization opportunities, duplicated functionalities, active-matter standardized replacements, estimated cost savings, and technical/regulatory risks.',
                'harmonization'
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336] transition-colors whitespace-nowrap"
          >
            <Layers className="h-4 w-4" />
            Run Full Harmonization Audit
          </button>
        </div>
      </div>

      {/* Interactive Active Matter & Cost-in-Use Calculator */}
      <div className="border border-slate-200 rounded bg-slate-50/70 p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#051336] mb-3">
          <Calculator className="h-4 w-4 text-[#0076BA]" />
          Active Matter &amp; Cost-in-Use Quick Calculator
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          <div className="bg-white border border-slate-200 rounded p-3.5 space-y-2.5">
            <div className="font-semibold text-[#051336]">
              Current Material (A)
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Price ($/kg)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={calcCostA}
                  onChange={(e) => setCalcCostA(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Active (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={calcActiveA}
                  onChange={(e) => setCalcActiveA(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Dosage (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={calcDosageA}
                  onChange={(e) => setCalcDosageA(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono tabular-nums"
                />
              </div>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded p-3.5 space-y-2.5">
            <div className="font-semibold text-[#051336]">
              Proposed Alternative (B)
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Price ($/kg)
                </label>
                <input
                  type="number"
                  step="0.01"
                  value={calcCostB}
                  onChange={(e) => setCalcCostB(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 mb-1">
                  Active (%)
                </label>
                <input
                  type="number"
                  step="0.1"
                  value={calcActiveB}
                  onChange={(e) => setCalcActiveB(e.target.value)}
                  className="w-full px-2 py-1.5 border border-slate-300 rounded font-mono tabular-nums"
                />
              </div>
            </div>
            <div className="text-[11px] text-slate-500">
              Equivalent active-matched dosage:{' '}
              <span className="font-mono font-semibold text-[#051336] tabular-nums">
                {equivalentDosageB !== null
                  ? `${(equivalentDosageB * 100).toFixed(2)}%`
                  : '—'}
              </span>
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded p-3.5 flex flex-col justify-between">
            <div className="font-semibold text-[#051336]">
              Unit Economics Output
            </div>
            <div className="grid grid-cols-2 gap-2 my-2 font-mono tabular-nums">
              <div>
                <div className="text-[11px] font-sans text-slate-500">
                  A $/kg Active
                </div>
                <div className="text-sm font-semibold text-[#051336]">
                  {costActiveA !== null ? `$${costActiveA.toFixed(3)}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">
                  B $/kg Active
                </div>
                <div className="text-sm font-semibold text-[#0076BA]">
                  {costActiveB !== null ? `$${costActiveB.toFixed(3)}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">
                  Cost-in-Use A vs B
                </div>
                <div className="text-xs text-slate-700">
                  ${contributionA.toFixed(4)} vs{' '}
                  {contributionB !== null ? `$${contributionB.toFixed(4)}` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-sans text-slate-500">
                  Estimated Impact
                </div>
                <div
                  className={`text-sm font-semibold ${
                    deltaPct !== null && deltaPct < 0
                      ? 'text-[#D41D26]'
                      : 'text-[#0076BA]'
                  }`}
                >
                  {deltaPct !== null
                    ? `${deltaPct >= 0 ? 'Save ' : 'Increase '}${Math.abs(
                        deltaPct
                      ).toFixed(1)}%`
                    : '—'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter extracted materials by code, chemical name, or supplier..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0076BA]"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="px-3 py-2 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0076BA]"
        >
          <option value="ALL">All Functional Roles</option>
          {functionalRoles.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
      </div>

      {/* Extracted Materials Comparison Matrix */}
      <div className="border border-slate-200 rounded bg-white overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#051336] text-white">
              <th className="px-3 py-3 w-10">Select</th>
              <th className="px-3 py-3 font-semibold">Code</th>
              <th className="px-3 py-3 font-semibold">Material / Chemical</th>
              <th className="px-3 py-3 font-semibold">Role &amp; Ionicity</th>
              <th className="px-3 py-3 font-semibold text-right">Active %</th>
              <th className="px-3 py-3 font-semibold text-right">Cost / kg</th>
              <th className="px-3 py-3 font-semibold text-right">
                $/kg Active
              </th>
              <th className="px-3 py-3 font-semibold">Source</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {loading ? (
              <tr>
                <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                  Loading extracted raw material specifications...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                  No structured raw materials extracted yet. Upload TDS, COA, or
                  Excel specification sheets in the Knowledge Base to populate
                  this matrix.
                </td>
              </tr>
            ) : (
              filtered.map((m) => {
                const costPerActive =
                  m.costPerKg !== null &&
                  m.activeMatterPct !== null &&
                  m.activeMatterPct > 0
                    ? m.costPerKg / (m.activeMatterPct / 100)
                    : null;

                return (
                  <tr key={m.id} className="hover:bg-slate-50">
                    <td className="px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={selectedIds.includes(m.id)}
                        onChange={() => toggleSelect(m.id)}
                        className="accent-[#0076BA]"
                        aria-label={`Select ${m.materialName}`}
                      />
                    </td>
                    <td className="px-3 py-2.5 font-mono text-slate-700">
                      {m.materialCode || '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-[#051336] flex items-center gap-1.5">
                        <span>{m.materialName}</span>
                        {!m.isVerified && (
                          <span
                            className="inline-flex items-center gap-0.5 text-[11px] text-[#D41D26]"
                            title="Low OCR confidence - verify source"
                          >
                            <AlertTriangle className="h-3 w-3" />
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {[m.chemicalName, m.supplier].filter(Boolean).join(' · ')}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-slate-700">
                      {[m.functionalRole, m.ionicNature]
                        .filter(Boolean)
                        .join(' · ') || '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {m.activeMatterPct !== null
                        ? `${m.activeMatterPct}%`
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                      {m.costPerKg !== null
                        ? `${m.currency || 'USD'} ${m.costPerKg.toFixed(2)}`
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono tabular-nums font-semibold text-[#0076BA]">
                      {costPerActive !== null
                        ? `$${costPerActive.toFixed(2)}`
                        : '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          setViewerTarget({
                            documentId: m.documentId,
                            pageNumber: m.pageNumber,
                          })
                        }
                        className="inline-flex items-center gap-1 text-[#0076BA] hover:underline font-medium"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        {m.fileName || `Doc #${m.documentId}`} (p.{m.pageNumber})
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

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
