import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

let _aiClient: GoogleGenAI | null = null;

export function getAi(): GoogleGenAI {
  if (!_aiClient) {
    _aiClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return _aiClient;
}

export const EMBEDDING_DIM = 768;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function isRateLimitError(error: unknown): boolean {
  if (!error) return false;
  const anyErr = error as { status?: number; code?: number; message?: string };
  if (anyErr.status === 429 || anyErr.code === 429) return true;
  const msg = String(anyErr.message || error);
  return msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('quota');
}

export function formatGeminiError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error || 'AI service error');
  if (isRateLimitError(error)) {
    return 'Gemini API rate limit or quota reached (429). Wait a few seconds and retry (or Reprocess the document), or configure a billing-enabled API key in Settings > Secrets for higher throughput.';
  }
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED')) {
    return 'Gemini API authentication error. Please verify your API key in Settings > Secrets.';
  }
  return raw;
}

export async function withRetryOn429<T>(
  fn: () => Promise<T>,
  maxRetries = 3
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      if (!isRateLimitError(error) || attempt >= maxRetries) {
        throw error;
      }
      const baseMs = 2000 * Math.pow(2, attempt);
      const jitterMs = Math.floor(Math.random() * 600);
      attempt++;
      await sleep(baseMs + jitterMs);
    }
  }
}

function normalizeVector(values: number[], targetDim = EMBEDDING_DIM): number[] {
  const sliced = values.slice(0, targetDim);
  while (sliced.length < targetDim) {
    sliced.push(0);
  }
  let norm = 0;
  for (let i = 0; i < sliced.length; i++) {
    norm += sliced[i] * sliced[i];
  }
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < sliced.length; i++) {
      sliced[i] = sliced[i] / norm;
    }
  }
  return sliced;
}

export async function generateEmbedding(text: string): Promise<number[]> {
  const cleanText = text.trim();
  if (!cleanText) {
    return new Array(EMBEDDING_DIM).fill(0);
  }

  const result = await withRetryOn429(() =>
    getAi().models.embedContent({
      model: 'gemini-embedding-2',
      contents: cleanText.slice(0, 8000),
      config: {
        outputDimensionality: EMBEDDING_DIM,
      },
    })
  );

  const rawValues = result.embeddings?.[0]?.values;
  if (!rawValues || !Array.isArray(rawValues) || rawValues.length === 0) {
    throw new Error('Embedding service returned an empty vector.');
  }
  return normalizeVector(rawValues, EMBEDDING_DIM);
}

export interface OcrPageExtraction {
  pageNumber: number;
  sectionTitle: string;
  extractedText: string;
  tables: Array<{
    tableTitle: string;
    headers: string[];
    rows: string[][];
  }>;
  confidence: number;
  uncertainFields: string[];
}

export interface OcrDocumentResult {
  overallConfidence: number;
  needsManualVerification: boolean;
  verificationNotes: string;
  pages: OcrPageExtraction[];
}

export async function runMultimodalOcr(
  fileBuffer: Buffer,
  mimeType: string,
  fileName: string,
  targetPages?: number[]
): Promise<OcrDocumentResult> {
  const base64Data = fileBuffer.toString('base64');

  const prompt = [
    `You are a strict, high-precision industrial R&D document OCR & table extraction engine for Scitra.`,
    `Document filename: ${fileName}`,
    targetPages && targetPages.length > 0
      ? `Extract accurately for these scanned/image page numbers: ${targetPages.join(', ')}. Preserve exact 1-indexed page numbers.`
      : '',
    `Extract ALL technical text, headings, tables, chemical names, material codes, active matter percentages, pH values, viscosity values, density, dosage levels, temperatures, measurement units, shelf life, and stability results.`,
    `CRITICAL ACCURACY RULES:`,
    `1. NEVER silently correct, guess, or reinterpret illegible or blurry technical values or digits.`,
    `2. Preserve exact units (%, cP, mPa·s, g/cm³, °C, kg, $/kg) and table header-to-value relationships.`,
    `3. For each page, rate OCR confidence honestly between 0.0 and 1.0. If any digit, unit, table cell, or chemical name is blurry, faded, skewed, or ambiguous, lower the confidence below 0.75 and list the exact uncertain fields in uncertainFields.`,
    `4. Set needsManualVerification to true if overallConfidence < 0.75 or any page has uncertainFields.`,
  ]
    .filter(Boolean)
    .join('\n');

  const response = await withRetryOn429(() =>
    getAi().models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallConfidence: { type: Type.NUMBER },
            needsManualVerification: { type: Type.BOOLEAN },
            verificationNotes: { type: Type.STRING },
            pages: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  pageNumber: { type: Type.INTEGER },
                  sectionTitle: { type: Type.STRING },
                  extractedText: { type: Type.STRING },
                  tables: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        tableTitle: { type: Type.STRING },
                        headers: {
                          type: Type.ARRAY,
                          items: { type: Type.STRING },
                        },
                        rows: {
                          type: Type.ARRAY,
                          items: {
                            type: Type.ARRAY,
                            items: { type: Type.STRING },
                          },
                        },
                      },
                    },
                  },
                  confidence: { type: Type.NUMBER },
                  uncertainFields: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      },
    })
  );

  const jsonStr = (response.text ?? '{}').trim();
  const parsed = JSON.parse(jsonStr) as OcrDocumentResult;
  const overallConfidence =
    typeof parsed.overallConfidence === 'number' ? parsed.overallConfidence : 0.7;
  const pages = Array.isArray(parsed.pages) ? parsed.pages : [];
  const hasUncertain = pages.some(
    (p) => (p.confidence ?? 1) < 0.75 || (p.uncertainFields && p.uncertainFields.length > 0)
  );

  return {
    overallConfidence,
    needsManualVerification:
      Boolean(parsed.needsManualVerification) || overallConfidence < 0.75 || hasUncertain,
    verificationNotes:
      parsed.verificationNotes ||
      (hasUncertain
        ? 'One or more technical parameters had reduced OCR clarity and require manual verification.'
        : 'OCR extraction completed with clear readability.'),
    pages,
  };
}

export interface StructuredTechnicalExtraction {
  summary: string;
  materials: Array<{
    pageNumber: number;
    materialCode: string;
    materialName: string;
    chemicalName: string;
    supplier: string;
    functionalRole: string;
    ionicNature: string;
    activeMatterPct: number | null;
    phRange: string;
    viscosity: string;
    density: string;
    recommendedDosage: string;
    costPerKg: number | null;
    currency: string;
    specificationsNote: string;
  }>;
  formulations: Array<{
    pageNumber: number;
    formulationName: string;
    productCategory: string;
    totalCostPerKg: number | null;
    notes: string;
    ingredients: Array<{
      materialCode: string;
      materialName: string;
      dosagePct: number | null;
      functionalRole: string;
      activeMatterPct: number | null;
      costPerKg: number | null;
    }>;
  }>;
}

export async function extractStructuredRAndDData(
  fullText: string,
  fileName: string,
  folderPath: string,
  category: string
): Promise<StructuredTechnicalExtraction> {
  const truncated = fullText.slice(0, 45000);
  const prompt = [
    `Analyze the following internal Scitra R&D document text and extract structured raw material specifications and formulation recipes ONLY if explicitly documented in the text.`,
    `Document: ${fileName} | Folder: ${folderPath} | Category: ${category}`,
    `STRICT RULES:`,
    `- NEVER invent, estimate, or fill in missing numbers (e.g., if costPerKg or activeMatterPct is not explicitly stated, set it to null).`,
    `- Preserve exact chemical names, material codes, active matter %, pH, viscosity, density, dosage percentages, and costs.`,
    `- Provide a concise 2-3 sentence technical summary of the document.`,
    ``,
    `DOCUMENT CONTENT:`,
    truncated,
  ].join('\n');

  const response = await withRetryOn429(() =>
    getAi().models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: { type: Type.STRING },
            materials: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  pageNumber: { type: Type.INTEGER },
                  materialCode: { type: Type.STRING },
                  materialName: { type: Type.STRING },
                  chemicalName: { type: Type.STRING },
                  supplier: { type: Type.STRING },
                  functionalRole: { type: Type.STRING },
                  ionicNature: { type: Type.STRING },
                  activeMatterPct: { type: Type.NUMBER, nullable: true },
                  phRange: { type: Type.STRING },
                  viscosity: { type: Type.STRING },
                  density: { type: Type.STRING },
                  recommendedDosage: { type: Type.STRING },
                  costPerKg: { type: Type.NUMBER, nullable: true },
                  currency: { type: Type.STRING },
                  specificationsNote: { type: Type.STRING },
                },
              },
            },
            formulations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  pageNumber: { type: Type.INTEGER },
                  formulationName: { type: Type.STRING },
                  productCategory: { type: Type.STRING },
                  totalCostPerKg: { type: Type.NUMBER, nullable: true },
                  notes: { type: Type.STRING },
                  ingredients: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        materialCode: { type: Type.STRING },
                        materialName: { type: Type.STRING },
                        dosagePct: { type: Type.NUMBER, nullable: true },
                        functionalRole: { type: Type.STRING },
                        activeMatterPct: { type: Type.NUMBER, nullable: true },
                        costPerKg: { type: Type.NUMBER, nullable: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    })
  );

  const jsonStr = (response.text ?? '{}').trim();
  const parsed = JSON.parse(jsonStr) as Partial<StructuredTechnicalExtraction>;
  return {
    summary: parsed.summary || 'Technical document indexed.',
    materials: Array.isArray(parsed.materials) ? parsed.materials : [],
    formulations: Array.isArray(parsed.formulations) ? parsed.formulations : [],
  };
}
