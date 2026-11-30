import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Eye,
  FlaskConical,
  GitCompare,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { ExtractedFormulationRecord } from '../types';
import { DocumentViewerModal } from './DocumentViewerModal';

const FAILURE_MODES = [
  'Viscosity Deviation',
  'Phase Separation',
  'Precipitation / Haze',
  'Product Instability',
  'Color Deviation',
  'Appearance Change',
  'pH Deviation',
  'Raw Material Incompatibility',
  'Reduced Product Effectiveness',
  'Foam Performance Issue',
  'Processing Difficulty',
  'Unexpected Behavior After Substitution',
];

interface TroubleshootingViewProps {
  onLaunchAnalysis: (
    prompt: string,
    mode: 'troubleshooting' | 'comparison'
  ) => void;
}

export function TroubleshootingView({
  onLaunchAnalysis,
}: TroubleshootingViewProps) {
  const { authFetch } = useAuth();
  const [formulations, setFormulations] = useState<ExtractedFormulationRecord[]>(
    []
  );
  const [loading, setLoading] = useState(true);

  const [failureMode, setFailureMode] = useState(FAILURE_MODES[0]);
  const [affectedFormulation, setAffectedFormulation] = useState('');
  const [symptoms, setSymptoms] = useState('');
  const [selectedCompareIds, setSelectedCompareIds] = useState<number[]>([]);
  const [viewerTarget, setViewerTarget] = useState<{
    documentId: number;
    pageNumber: number;
  } | null>(null);

  useEffect(() => {
    setLoading(true);
    authFetch('/api/formulations')
      .then((r) => (r.ok ? r.json() : { formulations: [] }))
      .then((data) => setFormulations(data.formulations || []))
      .finally(() => setLoading(false));
  }, [authFetch]);

  const handleInvestigateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!symptoms.trim()) return;
    const targetText = affectedFormulation
      ? `Formulation/Product: ${affectedFormulation}. `
      : '';
    onLaunchAnalysis(
      `Investigate a ${failureMode} failure. ${targetText}Observed symptoms and batch context: ${symptoms.trim()}. Retrieve relevant internal formulations and raw material specs, compare against historical/reference formulations, distinguish Confirmed Findings vs Evidence-Supported Possibilities vs Unverified Hypotheses, and recommend corrective actions and laboratory validation trials.`,
      'troubleshooting'
    );
  };

  const toggleCompare = (id: number) => {
    setSelectedCompareIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCompareFormulations = () => {
    const chosen = formulations.filter((f) => selectedCompareIds.includes(f.id));
    const names = chosen.map((f) => f.formulationName).join(' vs ');
    onLaunchAnalysis(
      `Compare these formulations in detail: ${names}. Include ingredient names, material codes, dosage percentages, functional roles, active matter contributions, total formulation cost per kg, potential chemical interactions, stability considerations, and material standardization / cost-saving opportunities.`,
      'comparison'
    );
  };

  return (
    <div className="flex flex-col gap-6 p-6 max-w-[1400px] mx-auto w-full">
      <div className="border-b border-slate-200 pb-4">
        <h1 className="text-xl font-bold text-[#051336] tracking-tight">
          Formulation Troubleshooting &amp; Recipe Comparison
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Investigate root causes of stability, viscosity, pH, or substitution
          failures, and compare formulation recipes side-by-side.
        </p>
      </div>

      {/* Failure Investigation Builder */}
      <form
        onSubmit={handleInvestigateSubmit}
        className="border border-slate-200 rounded bg-white p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-[#051336]">
          <AlertTriangle className="h-4 w-4 text-[#D41D26]" />
          Structured Formulation Failure Investigation
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-semibold text-[#051336] mb-1.5">
              Failure Mode
            </label>
            <select
              value={failureMode}
              onChange={(e) => setFailureMode(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-[#0076BA]"
            >
              {FAILURE_MODES.map((fm) => (
                <option key={fm} value={fm}>
                  {fm}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#051336] mb-1.5">
              Affected Formulation / Product (optional)
            </label>
            <input
              type="text"
              list="scitra-formulations-list"
              value={affectedFormulation}
              onChange={(e) => setAffectedFormulation(e.target.value)}
              placeholder="e.g., Liquid Dishwash Concentrate v2 or Laundry Gel"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0076BA]"
            />
            <datalist id="scitra-formulations-list">
              {formulations.map((f) => (
                <option key={f.id} value={f.formulationName} />
              ))}
            </datalist>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold text-[#051336] mb-1.5">
            Observed Symptoms, Process Conditions &amp; Recent Raw Material Changes
          </label>
          <textarea
            rows={3}
            required
            value={symptoms}
            onChange={(e) => setSymptoms(e.target.value)}
            placeholder="Describe viscosity/pH readings, temperature, time-to-failure, batch mixing order, or raw material lot substitutions..."
            className="w-full px-3 py-2 text-xs border border-slate-300 rounded focus:outline-none focus:border-[#0076BA]"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!symptoms.trim()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#0076BA] text-white rounded hover:bg-[#051336] disabled:opacity-50 transition-colors"
          >
            <FlaskConical className="h-4 w-4" />
            Run Root-Cause Investigation
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </form>

      {/* Extracted Formulations Library */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-semibold text-[#051336]">
            Indexed Formulations ({formulations.length})
          </h2>
          {selectedCompareIds.length >= 2 && (
            <button
              type="button"
              onClick={handleCompareFormulations}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[#1C9AD6] text-white rounded hover:bg-[#0076BA] transition-colors"
            >
              <GitCompare className="h-3.5 w-3.5" />
              Compare Selected Formulations ({selectedCompareIds.length})
            </button>
          )}
        </div>

        {loading ? (
          <div className="p-8 border border-slate-200 rounded text-center text-xs text-slate-500">
            Loading indexed formulation recipes...
          </div>
        ) : formulations.length === 0 ? (
          <div className="p-10 border border-slate-200 rounded text-center text-xs text-slate-500">
            No structured formulation recipes extracted yet. Upload Excel
            formulation sheets or PDF batch sheets to the Knowledge Base.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {formulations.map((f) => (
              <div
                key={f.id}
                className="border border-slate-200 rounded bg-white p-4 flex flex-col gap-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCompareIds.includes(f.id)}
                      onChange={() => toggleCompare(f.id)}
                      className="mt-1 accent-[#0076BA]"
                    />
                    <div>
                      <div className="text-sm font-semibold text-[#051336]">
                        {f.formulationName}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {f.productCategory || 'General Formulation'} ·{' '}
                        {f.ingredientsJson?.length || 0} ingredients
                        {f.totalCostPerKg !== null && (
                          <span className="font-mono text-[#0076BA] font-semibold ml-1.5 tabular-nums">
                            · ${f.totalCostPerKg.toFixed(3)}/kg
                          </span>
                        )}
                      </div>
                    </div>
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      setViewerTarget({
                        documentId: f.documentId,
                        pageNumber: f.pageNumber,
                      })
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0076BA] hover:underline shrink-0"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    {f.fileName || `Doc #${f.documentId}`} (p.{f.pageNumber})
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-200 rounded">
                  <table className="w-full text-left border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 text-[#051336]">
                        <th className="px-2.5 py-1.5 font-semibold">Ingredient</th>
                        <th className="px-2.5 py-1.5 font-semibold">Role</th>
                        <th className="px-2.5 py-1.5 font-semibold text-right">
                          Dosage %
                        </th>
                        <th className="px-2.5 py-1.5 font-semibold text-right">
                          Cost/kg
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {(f.ingredientsJson || []).slice(0, 8).map((ing, i) => (
                        <tr key={i}>
                          <td className="px-2.5 py-1.5 font-medium text-[#051336]">
                            {ing.materialName}
                          </td>
                          <td className="px-2.5 py-1.5 text-slate-600">
                            {ing.functionalRole || '—'}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
                            {ing.dosagePct !== null ? `${ing.dosagePct}%` : '—'}
                          </td>
                          <td className="px-2.5 py-1.5 text-right font-mono tabular-nums">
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
