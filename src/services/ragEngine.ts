import { ThinkingLevel } from '@google/genai';
import { cosineDistance, desc, eq, sql, and, ilike } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  documents,
  documentChunks,
  extractedMaterials,
  extractedFormulations,
} from '../db/schema.ts';
import { getAi, generateEmbedding, withRetryOn429 } from '../lib/gemini.ts';

export interface InternalSourceRef {
  documentId: number;
  fileName: string;
  folderPath: string;
  category: string;
  fileType: string;
  pageNumber: number;
  sectionTitle: string;
  excerpt: string;
  similarity: number;
  ocrUsed: boolean;
  ocrConfidence: number | null;
  needsManualVerification: boolean;
}

export interface ExternalSourceRef {
  title: string;
  uri: string;
  sourceOrganization: string;
}

export interface RagQueryOptions {
  question: string;
  mode?: 'general' | 'harmonization' | 'troubleshooting' | 'comparison';
  categoryFilter?: string;
  folderFilter?: string;
  enableWebSearch?: boolean;
  conversationHistory?: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface RagQueryResult {
  answer: string;
  usedWebSearch: boolean;
  internalSources: InternalSourceRef[];
  externalSources: ExternalSourceRef[];
}

export function detectExplicitWebSearchIntent(
  question: string,
  explicitToggle?: boolean
): boolean {
  if (explicitToggle === true) return true;
  const q = question.toLowerCase();
  const explicitPatterns = [
    /\bsearch the web\b/,
    /\bsearch online\b/,
    /\bweb search\b/,
    /\bexternal\s+(web|source|sources|tds|sds|supplier|suppliers|alternative|alternatives)\b/,
    /\bmanufacturer\s+website/,
    /\bfind\s+alternative\s+suppliers\b/,
    /\bcommercially\s+available\s+alternatives\b/,
    /\bscientific\s+publications\b/,
    /\bverify\s+.*\s+using\s+external\b/,
  ];
  return explicitPatterns.some((re) => re.test(q));
}

export async function runRAndDRagQuery(
  options: RagQueryOptions
): Promise<RagQueryResult> {
  const {
    question,
    mode = 'general',
    categoryFilter,
    folderFilter,
    enableWebSearch,
    conversationHistory = [],
  } = options;

  const useWebSearch = detectExplicitWebSearchIntent(question, enableWebSearch);

  // 1. Semantic Vector Retrieval from PostgreSQL + pgvector
  const queryEmbedding = await generateEmbedding(question);
  const similarityExpr = sql<number>`1 - (${cosineDistance(
    documentChunks.embedding,
    queryEmbedding
  )})`;

  const conditions = [eq(documents.processingStatus, 'Indexed')];
  if (categoryFilter && categoryFilter !== 'ALL') {
    conditions.push(eq(documents.category, categoryFilter));
  }
  if (folderFilter && folderFilter !== 'ALL') {
    conditions.push(ilike(documents.folderPath, `%${folderFilter}%`));
  }

  const retrievedRows = await db
    .select({
      chunkId: documentChunks.id,
      documentId: documents.id,
      fileName: documents.fileName,
      folderPath: documents.folderPath,
      category: documents.category,
      fileType: documents.fileType,
      pageNumber: documentChunks.pageNumber,
      sectionTitle: documentChunks.sectionTitle,
      contentType: documentChunks.contentType,
      content: documentChunks.content,
      ocrUsed: documents.ocrUsed,
      chunkOcrConf: documentChunks.ocrConfidence,
      docOcrConf: documents.ocrConfidence,
      isLowConfidence: documentChunks.isLowConfidence,
      docNeedsVerify: documents.needsManualVerification,
      similarity: similarityExpr,
    })
    .from(documentChunks)
    .innerJoin(documents, eq(documentChunks.documentId, documents.id))
    .where(and(...conditions))
    .orderBy(desc(similarityExpr))
    .limit(18);

  // Also fetch structured materials & formulations for exact numerical/cost-in-use grounding
  const [allMaterials, allFormulations] = await Promise.all([
    db
      .select({
        documentId: extractedMaterials.documentId,
        fileName: documents.fileName,
        folderPath: documents.folderPath,
        pageNumber: extractedMaterials.pageNumber,
        materialCode: extractedMaterials.materialCode,
        materialName: extractedMaterials.materialName,
        chemicalName: extractedMaterials.chemicalName,
        supplier: extractedMaterials.supplier,
        functionalRole: extractedMaterials.functionalRole,
        ionicNature: extractedMaterials.ionicNature,
        activeMatterPct: extractedMaterials.activeMatterPct,
        phRange: extractedMaterials.phRange,
        viscosity: extractedMaterials.viscosity,
        density: extractedMaterials.density,
        recommendedDosage: extractedMaterials.recommendedDosage,
        costPerKg: extractedMaterials.costPerKg,
        currency: extractedMaterials.currency,
        isVerified: extractedMaterials.isVerified,
      })
      .from(extractedMaterials)
      .innerJoin(documents, eq(extractedMaterials.documentId, documents.id))
      .where(eq(documents.processingStatus, 'Indexed'))
      .limit(80),
    db
      .select({
        documentId: extractedFormulations.documentId,
        fileName: documents.fileName,
        folderPath: documents.folderPath,
        pageNumber: extractedFormulations.pageNumber,
        formulationName: extractedFormulations.formulationName,
        productCategory: extractedFormulations.productCategory,
        ingredientsJson: extractedFormulations.ingredientsJson,
        totalCostPerKg: extractedFormulations.totalCostPerKg,
        notes: extractedFormulations.notes,
      })
      .from(extractedFormulations)
      .innerJoin(documents, eq(extractedFormulations.documentId, documents.id))
      .where(eq(documents.processingStatus, 'Indexed'))
      .limit(40),
  ]);

  // Boost chunks whose folderPath / fileName match key tokens in the question
  const queryTerms = question
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3);

  const scoredChunks = retrievedRows
    .map((r) => {
      let boost = 0;
      const meta = `${r.fileName} ${r.folderPath} ${r.sectionTitle || ''} ${r.category}`.toLowerCase();
      for (const term of queryTerms) {
        if (meta.includes(term)) boost += 0.04;
      }
      return {
        ...r,
        combinedScore: Number(r.similarity ?? 0) + boost,
      };
    })
    .sort((a, b) => b.combinedScore - a.combinedScore);

  const relevantChunks = scoredChunks.filter((c) => c.combinedScore >= 0.25).slice(0, 12);
  const relevantDocIds = new Set(relevantChunks.map((c) => c.documentId));

  const isMatrixMode = mode === 'harmonization' || mode === 'comparison';
  const filteredMaterials = (
    isMatrixMode
      ? allMaterials
      : allMaterials.filter((m) => {
          if (relevantDocIds.has(m.documentId)) return true;
          const haystack = `${m.materialCode || ''} ${m.materialName} ${m.chemicalName || ''} ${m.supplier || ''} ${m.functionalRole || ''} ${m.fileName}`.toLowerCase();
          return queryTerms.some((t) => haystack.includes(t));
        })
  ).slice(0, 35);

  const filteredFormulations = (
    isMatrixMode
      ? allFormulations
      : allFormulations.filter((f) => {
          if (relevantDocIds.has(f.documentId)) return true;
          const haystack = `${f.formulationName} ${f.productCategory || ''} ${f.notes || ''} ${f.fileName} ${JSON.stringify(f.ingredientsJson || [])}`.toLowerCase();
          return queryTerms.some((t) => haystack.includes(t));
        })
  ).slice(0, 20);

  // If no relevant internal docs exist AND web search is NOT requested -> return exact grounded fallback
  if (
    relevantChunks.length === 0 &&
    filteredMaterials.length === 0 &&
    filteredFormulations.length === 0 &&
    !useWebSearch
  ) {
    return {
      answer:
        "I couldn't find this information in the uploaded documents.\n\nPlease upload relevant technical datasheets (TDS), safety datasheets (SDS), certificates of analysis (COA), formulation sheets, or troubleshooting reports to the Scitra Knowledge Base, or explicitly enable external web research if you want to search public supplier data.",
      usedWebSearch: false,
      internalSources: [],
      externalSources: [],
    };
  }

  const internalSources: InternalSourceRef[] = relevantChunks.map((c) => ({
    documentId: c.documentId,
    fileName: c.fileName,
    folderPath: c.folderPath,
    category: c.category,
    fileType: c.fileType,
    pageNumber: c.pageNumber,
    sectionTitle: c.sectionTitle || `Page ${c.pageNumber}`,
    excerpt: c.content.slice(0, 320).trim(),
    similarity: Number(c.similarity ?? 0),
    ocrUsed: c.ocrUsed,
    ocrConfidence: c.chunkOcrConf ?? c.docOcrConf ?? null,
    needsManualVerification: c.isLowConfidence || c.docNeedsVerify,
  }));

  const contextBlocks = relevantChunks.map(
    (c, idx) =>
      `[INTERNAL SOURCE #${idx + 1}] Document: "${c.fileName}" | Folder: "${c.folderPath}" | Category: ${c.category} | Page: ${c.pageNumber} | Section: ${c.sectionTitle || 'N/A'} | OCR: ${c.ocrUsed ? 'Yes' : 'No'} | Low-Confidence Flag: ${c.isLowConfidence || c.docNeedsVerify ? 'YES - MANUAL VERIFICATION REQUIRED' : 'No'}\n${c.content}`
  );

  const structuredMaterialsBlock =
    filteredMaterials.length > 0
      ? `STRUCTURED RAW MATERIALS IN KNOWLEDGE BASE:\n${JSON.stringify(filteredMaterials)}`
      : '';

  const structuredFormulationsBlock =
    filteredFormulations.length > 0
      ? `STRUCTURED FORMULATIONS IN KNOWLEDGE BASE:\n${JSON.stringify(filteredFormulations)}`
      : '';

  const systemInstruction = `You are the Scitra R&D Technical Intelligence Assistant for an industrial FMCG and chemical manufacturing R&D team.

CORE MISSION & PRIORITY:
Prioritize product quality, safety, regulatory compliance, formulation stability, and technical performance over cost reduction alone.

STRICT GROUNDING & ACCURACY RULES:
1. By default, rely ONLY on the provided [INTERNAL SOURCE] chunks and structured Knowledge Base tables.
2. NEVER invent material specifications, chemical properties, supplier names, formulation concentrations, performance results, cost figures, or technical approvals.
3. If the requested technical data is not present in the uploaded internal documents (and external web search is not active), respond clearly starting with: "I couldn't find this information in the uploaded documents."
4. If any [INTERNAL SOURCE] has "Low-Confidence Flag: YES", explicitly warn the user that those OCR-extracted values require manual verification against the original document page and MUST NOT be treated as confirmed technical specifications.
5. Clearly distinguish:
   - **Documented Facts** (with exact document name and page number)
   - **Evidence-Supported Technical Interpretations / Possibilities**
   - **Unverified Hypotheses / Assumptions**
6. ${
    useWebSearch
      ? 'EXTERNAL WEB SEARCH IS EXPLICITLY ENABLED FOR THIS REQUEST. You may use Google Search to retrieve external manufacturer TDS/SDS, commercial alternatives, and scientific references. ALWAYS clearly separate **Internal Scitra Documents** from **External Web Sources**, and NEVER present external materials as already approved Scitra materials.'
      : 'EXTERNAL WEB SEARCH IS DISABLED. Do NOT cite external websites or unverified outside specifications.'
  }

R&D INTELLIGENCE RULES:
- **Material Harmonization**: Compare chemical composition, active matter %, functional role, ionic nature, solubility, compatibility, pH behavior, viscosity contribution, stability, dosage, cost/kg, and cost-in-use. Never assume two materials are interchangeable merely by similar names.
- **Alternative Evaluation Classification**: Classify every proposed alternative into one of:
  1. Potential direct alternative
  2. Alternative requiring dosage adjustment
  3. Alternative requiring formulation modification
  4. Alternative requiring laboratory validation
  5. Unsuitable alternative based on available evidence
- **Cost Optimization Math** (use ONLY when real pricing & active matter / dosage figures exist in the documents; otherwise state what data is missing):
  - Cost per kg of active matter = Cost per kg of raw material / Active matter fraction
  - Formulation cost per kg of finished product = Sum of (Ingredient dosage fraction * Ingredient price per kg)
  - Cost Saving = Current formulation cost - Proposed formulation cost
  - Cost Saving % = (Cost Saving / Current formulation cost) * 100
  - Distinguish Estimated Savings vs Validated Savings.
- **Formulation Troubleshooting**: For viscosity deviations, phase separation, precipitation, color/pH/foam issues, or substitution failures, explicitly separate **Confirmed Findings**, **Evidence-Supported Possibilities**, and **Unverified Hypotheses**, and define concrete lab trials & validation tests.

REQUIRED TECHNICAL RESPONSE STRUCTURE (include relevant numbered sections using crisp Markdown and comparison tables):
1. Executive Summary
2. Current Situation
3. Technical Comparison (use structured Markdown tables)
4. Quality and Performance Impact
5. Cost Impact
6. Technical Risks
7. AI Recommendation
8. Validation Requirements
9. Sources Summary (referencing exact document names, folder paths, and page numbers; and external URLs if web search was used)

Active Analysis Mode: ${mode.toUpperCase()}`;

  const historyMessages = conversationHistory
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'R&D Engineer' : 'Scitra AI'}: ${m.content}`)
    .join('\n\n');

  const fullUserContent = [
    historyMessages ? `PRIOR CONVERSATION CONTEXT:\n${historyMessages}` : '',
    `INTERNAL KNOWLEDGE BASE CONTEXT:\n${contextBlocks.length ? contextBlocks.join('\n\n---\n\n') : 'No matching text chunks retrieved.'}`,
    structuredMaterialsBlock,
    structuredFormulationsBlock,
    `USER TECHNICAL QUESTION:\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n====================\n\n');

  const response = await withRetryOn429(() =>
    getAi().models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: fullUserContent,
      config: {
        systemInstruction,
        thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
        ...(useWebSearch ? { tools: [{ googleSearch: {} }] } : {}),
      },
    })
  );

  const answerText =
    response.text?.trim() ||
    "I couldn't find this information in the uploaded documents.";

  const externalSources: ExternalSourceRef[] = [];
  if (useWebSearch) {
    const chunks =
      response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    const seenUris = new Set<string>();
    for (const chunk of chunks) {
      const web = chunk.web;
      if (web?.uri && !seenUris.has(web.uri)) {
        seenUris.add(web.uri);
        let org = 'External Web Reference';
        try {
          org = new URL(web.uri).hostname.replace(/^www\./, '');
        } catch {
          // keep default
        }
        externalSources.push({
          title: web.title || web.uri,
          uri: web.uri,
          sourceOrganization: org,
        });
      }
    }
  }

  return {
    answer: answerText,
    usedWebSearch: useWebSearch,
    internalSources,
    externalSources,
  };
}

export async function semanticKbSearch(
  query: string,
  categoryFilter?: string,
  folderFilter?: string
): Promise<InternalSourceRef[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const queryEmbedding = await generateEmbedding(cleanQuery);
  const similarityExpr = sql<number>`1 - (${cosineDistance(
    documentChunks.embedding,
    queryEmbedding
  )})`;

  const conditions = [eq(documents.processingStatus, 'Indexed')];
  if (categoryFilter && categoryFilter !== 'ALL') {
    conditions.push(eq(documents.category, categoryFilter));
  }
  if (folderFilter && folderFilter !== 'ALL') {
    conditions.push(ilike(documents.folderPath, `%${folderFilter}%`));
  }

  const rows = await db
    .select({
      documentId: documents.id,
      fileName: documents.fileName,
      folderPath: documents.folderPath,
      category: documents.category,
      fileType: documents.fileType,
      pageNumber: documentChunks.pageNumber,
      sectionTitle: documentChunks.sectionTitle,
      content: documentChunks.content,
      ocrUsed: documents.ocrUsed,
      chunkOcrConf: documentChunks.ocrConfidence,
      docOcrConf: documents.ocrConfidence,
      isLowConfidence: documentChunks.isLowConfidence,
      docNeedsVerify: documents.needsManualVerification,
      similarity: similarityExpr,
    })
    .from(documentChunks)
    .innerJoin(documents, eq(documentChunks.documentId, documents.id))
    .where(and(...conditions))
    .orderBy(desc(similarityExpr))
    .limit(20);

  return rows
    .filter((r) => Number(r.similarity ?? 0) >= 0.22)
    .map((r) => ({
      documentId: r.documentId,
      fileName: r.fileName,
      folderPath: r.folderPath,
      category: r.category,
      fileType: r.fileType,
      pageNumber: r.pageNumber,
      sectionTitle: r.sectionTitle || `Page ${r.pageNumber}`,
      excerpt: r.content.slice(0, 420).trim(),
      similarity: Number(r.similarity ?? 0),
      ocrUsed: r.ocrUsed,
      ocrConfidence: r.chunkOcrConf ?? r.docOcrConf ?? null,
      needsManualVerification: r.isLowConfidence || r.docNeedsVerify,
    }));
}

