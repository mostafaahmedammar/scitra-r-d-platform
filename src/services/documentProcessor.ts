import fs from 'fs';
import path from 'path';
import { eq } from 'drizzle-orm';
import * as XLSX from 'xlsx';
import mammoth from 'mammoth';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { db } from '../db/index.ts';
import {
  documents,
  documentChunks,
  extractedMaterials,
  extractedFormulations,
} from '../db/schema.ts';
import {
  generateEmbedding,
  runMultimodalOcr,
  extractStructuredRAndDData,
  formatGeminiError,
} from '../lib/gemini.ts';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export const STORAGE_DIR = path.resolve(process.cwd(), 'storage', 'documents');

export function ensureStorageDir(): void {
  if (!fs.existsSync(STORAGE_DIR)) {
    fs.mkdirSync(STORAGE_DIR, { recursive: true });
  }
}

export function resolveSafeStoragePath(storedFileKey: string): string {
  ensureStorageDir();
  const safeKey = path.basename(storedFileKey);
  const resolved = path.resolve(STORAGE_DIR, safeKey);
  if (!resolved.startsWith(STORAGE_DIR + path.sep)) {
    throw new Error('Invalid storage path boundary.');
  }
  return resolved;
}

export function detectFileType(
  fileName: string,
  mimeType: string
): 'PDF' | 'DOCX' | 'TXT' | 'XLSX' | 'XLS' | 'JPG' | 'PNG' | null {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === '.pdf' || mimeType === 'application/pdf') return 'PDF';
  if (
    ext === '.docx' ||
    mimeType ===
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return 'DOCX';
  }
  if (ext === '.txt' || mimeType === 'text/plain') return 'TXT';
  if (
    ext === '.xlsx' ||
    mimeType ===
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ) {
    return 'XLSX';
  }
  if (ext === '.xls' || mimeType === 'application/vnd.ms-excel') return 'XLS';
  if (ext === '.jpg' || ext === '.jpeg' || mimeType === 'image/jpeg') {
    return 'JPG';
  }
  if (ext === '.png' || mimeType === 'image/png') return 'PNG';
  return null;
}

interface PreparedChunk {
  pageNumber: number;
  sectionTitle: string;
  contentType: 'text' | 'table' | 'ocr_text' | 'ocr_table' | 'spreadsheet_sheet';
  ocrConfidence: number | null;
  isLowConfidence: boolean;
  content: string;
  structuredData: Record<string, unknown> | null;
}

function splitLongText(
  text: string,
  maxChars = 2600,
  overlap = 220
): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  if (normalized.length <= maxChars) return [normalized];

  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(start + maxChars, normalized.length);
    if (end < normalized.length) {
      const lastBreak = Math.max(
        normalized.lastIndexOf('\n\n', end),
        normalized.lastIndexOf('\n', end),
        normalized.lastIndexOf('. ', end)
      );
      if (lastBreak > start + maxChars * 0.45) {
        end = lastBreak + 1;
      }
    }
    const slice = normalized.slice(start, end).trim();
    if (slice) chunks.push(slice);
    if (end >= normalized.length) break;
    start = Math.max(end - overlap, start + 1);
  }
  return chunks;
}

function formatTableAsMarkdown(headers: string[], rows: string[][]): string {
  if (!headers.length && !rows.length) return '';
  const safeHeaders = headers.length
    ? headers.map((h) => String(h || '').replace(/\|/g, '\\|').trim())
    : rows[0]?.map((_, idx) => `Column ${idx + 1}`) || [];
  const separator = safeHeaders.map(() => '---');
  const lines = [
    `| ${safeHeaders.join(' | ')} |`,
    `| ${separator.join(' | ')} |`,
  ];
  for (const row of rows) {
    const padded = safeHeaders.map((_, idx) =>
      String(row[idx] ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ').trim()
    );
    lines.push(`| ${padded.join(' | ')} |`);
  }
  return lines.join('\n');
}

function parseExcelBuffer(buffer: Buffer): {
  chunks: PreparedChunk[];
  pageCount: number;
  assembledText: string;
} {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const chunks: PreparedChunk[] = [];
  const textParts: string[] = [];

  workbook.SheetNames.forEach((sheetName, sheetIdx) => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return;
    const rawRows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      defval: '',
      raw: false,
    });
    const nonEmptyRows = rawRows
      .map((r) => (Array.isArray(r) ? r.map((c) => String(c ?? '').trim()) : []))
      .filter((r) => r.some((cell) => cell.length > 0));

    if (nonEmptyRows.length === 0) return;

    // Locate header row (first row with >= 2 non-empty cells, else row 0)
    let headerIdx = nonEmptyRows.findIndex(
      (r) => r.filter((c) => c.length > 0).length >= 2
    );
    if (headerIdx === -1) headerIdx = 0;

    const preambleRows = nonEmptyRows.slice(0, headerIdx);
    const headers = nonEmptyRows[headerIdx];
    const dataRows = nonEmptyRows.slice(headerIdx + 1);

    const preambleText = preambleRows
      .map((r) => r.filter(Boolean).join(' | '))
      .filter(Boolean)
      .join('\n');

    // Chunk spreadsheet in 65-row windows, preserving headers on every chunk
    const windowSize = 65;
    if (dataRows.length === 0) {
      const md = [
        preambleText,
        formatTableAsMarkdown(headers, []),
      ]
        .filter(Boolean)
        .join('\n\n');
      chunks.push({
        pageNumber: sheetIdx + 1,
        sectionTitle: `Sheet: ${sheetName}`,
        contentType: 'spreadsheet_sheet',
        ocrConfidence: null,
        isLowConfidence: false,
        content: md,
        structuredData: { sheetName, headers, rows: [] },
      });
      textParts.push(`## Sheet: ${sheetName}\n${md}`);
    } else {
      for (let i = 0; i < dataRows.length; i += windowSize) {
        const rowSlice = dataRows.slice(i, i + windowSize);
        const mdTable = formatTableAsMarkdown(headers, rowSlice);
        const content = [
          preambleText && i === 0 ? `Sheet Header Notes:\n${preambleText}` : '',
          `Spreadsheet: ${sheetName} (Rows ${i + 1}–${i + rowSlice.length})`,
          mdTable,
        ]
          .filter(Boolean)
          .join('\n\n');

        chunks.push({
          pageNumber: sheetIdx + 1,
          sectionTitle: `Sheet: ${sheetName} (Rows ${i + 1}-${i + rowSlice.length})`,
          contentType: 'spreadsheet_sheet',
          ocrConfidence: null,
          isLowConfidence: false,
          content,
          structuredData: {
            sheetName,
            rowStart: i + 1,
            rowEnd: i + rowSlice.length,
            headers,
            rows: rowSlice,
          },
        });
        textParts.push(content);
      }
    }
  });

  return {
    chunks,
    pageCount: Math.max(workbook.SheetNames.length, 1),
    assembledText: textParts.join('\n\n'),
  };
}

function htmlTablesToMarkdown(html: string): {
  tables: Array<{ headers: string[]; rows: string[][] }>;
} {
  const tables: Array<{ headers: string[]; rows: string[][] }> = [];
  const tableMatches = html.match(/<table[\s\S]*?<\/table>/gi) || [];
  const stripTags = (s: string) =>
    s
      .replace(/<[^>]+>/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  for (const tbl of tableMatches) {
    const rowMatches = tbl.match(/<tr[\s\S]*?<\/tr>/gi) || [];
    const parsedRows: string[][] = [];
    for (const tr of rowMatches) {
      const cellMatches = tr.match(/<(th|td)[\s\S]*?<\/\1>/gi) || [];
      const row = cellMatches.map((c) => stripTags(c));
      if (row.some(Boolean)) parsedRows.push(row);
    }
    if (parsedRows.length > 0) {
      tables.push({
        headers: parsedRows[0],
        rows: parsedRows.slice(1),
      });
    }
  }
  return { tables };
}

async function parseDocxBuffer(buffer: Buffer): Promise<{
  chunks: PreparedChunk[];
  pageCount: number;
  assembledText: string;
}> {
  const [rawResult, htmlResult] = await Promise.all([
    mammoth.extractRawText({ buffer }),
    mammoth.convertToHtml({ buffer }),
  ]);

  const chunks: PreparedChunk[] = [];
  const rawText = rawResult.value.trim();
  const { tables } = htmlTablesToMarkdown(htmlResult.value);

  const textSlices = splitLongText(rawText, 2600, 220);
  textSlices.forEach((slice, idx) => {
    chunks.push({
      pageNumber: 1,
      sectionTitle: `Document Section ${idx + 1}`,
      contentType: 'text',
      ocrConfidence: null,
      isLowConfidence: false,
      content: slice,
      structuredData: null,
    });
  });

  tables.forEach((tbl, idx) => {
    const md = formatTableAsMarkdown(tbl.headers, tbl.rows);
    if (md) {
      chunks.push({
        pageNumber: 1,
        sectionTitle: `Table ${idx + 1}`,
        contentType: 'table',
        ocrConfidence: null,
        isLowConfidence: false,
        content: md,
        structuredData: { headers: tbl.headers, rows: tbl.rows },
      });
    }
  });

  const assembledText = [
    rawText,
    ...tables.map((t, i) => `Table ${i + 1}:\n${formatTableAsMarkdown(t.headers, t.rows)}`),
  ]
    .filter(Boolean)
    .join('\n\n');

  return { chunks, pageCount: 1, assembledText };
}

async function parsePdfBuffer(
  buffer: Buffer,
  fileName: string
): Promise<{
  chunks: PreparedChunk[];
  pageCount: number;
  ocrUsed: boolean;
  ocrConfidence: number | null;
  needsManualVerification: boolean;
  verificationNotes: string | null;
  assembledText: string;
}> {
  const loadingTask = pdfjsLib.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    verbosity: 0,
  });
  const pdfDoc = await loadingTask.promise;
  const numPages = pdfDoc.numPages;

  const pageTexts: Array<{ pageNumber: number; text: string }> = [];
  for (let p = 1; p <= numPages; p++) {
    const page = await pdfDoc.getPage(p);
    const content = await page.getTextContent();
    const strings = content.items
      .map((item) => ('str' in item ? item.str : ''))
      .filter(Boolean);
    pageTexts.push({
      pageNumber: p,
      text: strings.join(' ').replace(/\s+/g, ' ').trim(),
    });
  }

  // OCR Detection: check if whole PDF or any specific page lacks sufficient selectable text
  const pagesNeedingOcr = pageTexts.filter(
    (p) => p.text.replace(/[^a-zA-Z0-9]/g, '').length < 60
  );

  let ocrUsed = false;
  let ocrConfidence: number | null = null;
  let needsManualVerification = false;
  let verificationNotes: string | null = null;
  const chunks: PreparedChunk[] = [];
  const assembledParts: string[] = [];

  if (pagesNeedingOcr.length > 0) {
    ocrUsed = true;
    const ocrResult = await runMultimodalOcr(
      buffer,
      'application/pdf',
      fileName,
      pagesNeedingOcr.map((p) => p.pageNumber)
    );
    ocrConfidence = ocrResult.overallConfidence;
    needsManualVerification = ocrResult.needsManualVerification;
    verificationNotes = ocrResult.verificationNotes;

    const ocrPageMap = new Map<number, (typeof ocrResult.pages)[0]>();
    for (const op of ocrResult.pages) {
      ocrPageMap.set(op.pageNumber, op);
    }

    for (let p = 1; p <= numPages; p++) {
      const selectable = pageTexts.find((x) => x.pageNumber === p)?.text || '';
      const ocrPage = ocrPageMap.get(p);
      const needsPageOcr =
        selectable.replace(/[^a-zA-Z0-9]/g, '').length < 60 && Boolean(ocrPage);

      if (needsPageOcr && ocrPage) {
        const isLowConf =
          (ocrPage.confidence ?? 1) < 0.75 ||
          (ocrPage.uncertainFields && ocrPage.uncertainFields.length > 0);
        const textChunks = splitLongText(ocrPage.extractedText || '', 2600, 220);
        for (const tc of textChunks) {
          chunks.push({
            pageNumber: p,
            sectionTitle: ocrPage.sectionTitle || `Page ${p} (OCR)`,
            contentType: 'ocr_text',
            ocrConfidence: ocrPage.confidence,
            isLowConfidence: isLowConf,
            content: isLowConf
              ? `[LOW OCR CONFIDENCE (${Math.round((ocrPage.confidence ?? 0) * 100)}%) - VERIFY MANUALLY${ocrPage.uncertainFields?.length ? `: ${ocrPage.uncertainFields.join(', ')}` : ''}]\n${tc}`
              : tc,
            structuredData: ocrPage.uncertainFields?.length
              ? { uncertainFields: ocrPage.uncertainFields }
              : null,
          });
          assembledParts.push(`Page ${p}:\n${tc}`);
        }

        for (const tbl of ocrPage.tables || []) {
          const md = formatTableAsMarkdown(tbl.headers || [], tbl.rows || []);
          if (md) {
            chunks.push({
              pageNumber: p,
              sectionTitle: tbl.tableTitle || `Page ${p} Table (OCR)`,
              contentType: 'ocr_table',
              ocrConfidence: ocrPage.confidence,
              isLowConfidence: isLowConf,
              content: md,
              structuredData: {
                tableTitle: tbl.tableTitle,
                headers: tbl.headers,
                rows: tbl.rows,
                uncertainFields: ocrPage.uncertainFields || [],
              },
            });
            assembledParts.push(`Page ${p} Table (${tbl.tableTitle}):\n${md}`);
          }
        }
      } else if (selectable) {
        const textChunks = splitLongText(selectable, 2600, 220);
        textChunks.forEach((tc, idx) => {
          chunks.push({
            pageNumber: p,
            sectionTitle: `Page ${p}${textChunks.length > 1 ? ` (Part ${idx + 1})` : ''}`,
            contentType: 'text',
            ocrConfidence: null,
            isLowConfidence: false,
            content: tc,
            structuredData: null,
          });
        });
        assembledParts.push(`Page ${p}:\n${selectable}`);
      }
    }

    // Include any extra OCR pages if pdfjs reported fewer pages or OCR returned merged pages
    if (chunks.length === 0 && ocrResult.pages.length > 0) {
      for (const op of ocrResult.pages) {
        const isLowConf =
          (op.confidence ?? 1) < 0.75 ||
          (op.uncertainFields && op.uncertainFields.length > 0);
        if (op.extractedText) {
          chunks.push({
            pageNumber: op.pageNumber || 1,
            sectionTitle: op.sectionTitle || `Page ${op.pageNumber || 1} (OCR)`,
            contentType: 'ocr_text',
            ocrConfidence: op.confidence,
            isLowConfidence: isLowConf,
            content: op.extractedText,
            structuredData: op.uncertainFields?.length
              ? { uncertainFields: op.uncertainFields }
              : null,
          });
          assembledParts.push(op.extractedText);
        }
      }
    }
  } else {
    for (const p of pageTexts) {
      const textChunks = splitLongText(p.text, 2600, 220);
      textChunks.forEach((tc, idx) => {
        chunks.push({
          pageNumber: p.pageNumber,
          sectionTitle: `Page ${p.pageNumber}${textChunks.length > 1 ? ` (Part ${idx + 1})` : ''}`,
          contentType: 'text',
          ocrConfidence: null,
          isLowConfidence: false,
          content: tc,
          structuredData: null,
        });
      });
      assembledParts.push(`Page ${p.pageNumber}:\n${p.text}`);
    }
  }

  return {
    chunks,
    pageCount: numPages,
    ocrUsed,
    ocrConfidence,
    needsManualVerification,
    verificationNotes,
    assembledText: assembledParts.join('\n\n'),
  };
}

export async function processDocumentPipeline(documentId: number): Promise<void> {
  const docRows = await db
    .select()
    .from(documents)
    .where(eq(documents.id, documentId))
    .limit(1);

  if (!docRows.length) {
    throw new Error(`Document ${documentId} not found.`);
  }

  const doc = docRows[0];

  try {
    await db
      .update(documents)
      .set({
        processingStatus: 'Processing',
        processingError: null,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));

    // Clear prior derived records so reprocess is idempotent
    await db
      .delete(documentChunks)
      .where(eq(documentChunks.documentId, documentId));
    await db
      .delete(extractedMaterials)
      .where(eq(extractedMaterials.documentId, documentId));
    await db
      .delete(extractedFormulations)
      .where(eq(extractedFormulations.documentId, documentId));

    const filePath = resolveSafeStoragePath(doc.storedFileKey);
    const buffer = fs.readFileSync(filePath);

    let preparedChunks: PreparedChunk[] = [];
    let pageCount = 1;
    let ocrUsed = false;
    let ocrConfidence: number | null = null;
    let needsManualVerification = false;
    let verificationNotes: string | null = null;
    let assembledText = '';

    if (doc.fileType === 'XLSX' || doc.fileType === 'XLS') {
      const parsed = parseExcelBuffer(buffer);
      preparedChunks = parsed.chunks;
      pageCount = parsed.pageCount;
      assembledText = parsed.assembledText;
    } else if (doc.fileType === 'DOCX') {
      const parsed = await parseDocxBuffer(buffer);
      preparedChunks = parsed.chunks;
      pageCount = parsed.pageCount;
      assembledText = parsed.assembledText;
    } else if (doc.fileType === 'TXT') {
      const rawText = buffer.toString('utf8').trim();
      const slices = splitLongText(rawText, 2600, 220);
      preparedChunks = slices.map((slice, idx) => ({
        pageNumber: 1,
        sectionTitle: `Text Section ${idx + 1}`,
        contentType: 'text',
        ocrConfidence: null,
        isLowConfidence: false,
        content: slice,
        structuredData: null,
      }));
      assembledText = rawText;
    } else if (doc.fileType === 'JPG' || doc.fileType === 'PNG') {
      ocrUsed = true;
      const mime = doc.fileType === 'PNG' ? 'image/png' : 'image/jpeg';
      const ocrResult = await runMultimodalOcr(buffer, mime, doc.fileName, [1]);
      ocrConfidence = ocrResult.overallConfidence;
      needsManualVerification = ocrResult.needsManualVerification;
      verificationNotes = ocrResult.verificationNotes;

      const textParts: string[] = [];
      for (const page of ocrResult.pages) {
        const isLowConf =
          (page.confidence ?? 1) < 0.75 ||
          (page.uncertainFields && page.uncertainFields.length > 0);
        if (page.extractedText) {
          for (const tc of splitLongText(page.extractedText, 2600, 220)) {
            preparedChunks.push({
              pageNumber: page.pageNumber || 1,
              sectionTitle: page.sectionTitle || 'Image OCR Text',
              contentType: 'ocr_text',
              ocrConfidence: page.confidence,
              isLowConfidence: isLowConf,
              content: isLowConf
                ? `[LOW OCR CONFIDENCE (${Math.round((page.confidence ?? 0) * 100)}%) - VERIFY MANUALLY${page.uncertainFields?.length ? `: ${page.uncertainFields.join(', ')}` : ''}]\n${tc}`
                : tc,
              structuredData: page.uncertainFields?.length
                ? { uncertainFields: page.uncertainFields }
                : null,
            });
            textParts.push(tc);
          }
        }
        for (const tbl of page.tables || []) {
          const md = formatTableAsMarkdown(tbl.headers || [], tbl.rows || []);
          if (md) {
            preparedChunks.push({
              pageNumber: page.pageNumber || 1,
              sectionTitle: tbl.tableTitle || 'Image OCR Table',
              contentType: 'ocr_table',
              ocrConfidence: page.confidence,
              isLowConfidence: isLowConf,
              content: md,
              structuredData: {
                tableTitle: tbl.tableTitle,
                headers: tbl.headers,
                rows: tbl.rows,
                uncertainFields: page.uncertainFields || [],
              },
            });
            textParts.push(md);
          }
        }
      }
      assembledText = textParts.join('\n\n');
    } else if (doc.fileType === 'PDF') {
      const parsed = await parsePdfBuffer(buffer, doc.fileName);
      preparedChunks = parsed.chunks;
      pageCount = parsed.pageCount;
      ocrUsed = parsed.ocrUsed;
      ocrConfidence = parsed.ocrConfidence;
      needsManualVerification = parsed.needsManualVerification;
      verificationNotes = parsed.verificationNotes;
      assembledText = parsed.assembledText;
    }

    if (preparedChunks.length === 0) {
      throw new Error(
        'No readable text or tabular content could be extracted from this document.'
      );
    }

    // Structured R&D Data Extraction (Materials & Formulations) - non-fatal on transient rate-limit errors
    let structured: Awaited<ReturnType<typeof extractStructuredRAndDData>> = {
      summary: 'Document indexed for semantic search.',
      materials: [],
      formulations: [],
    };
    try {
      structured = await extractStructuredRAndDData(
        assembledText,
        doc.fileName,
        doc.folderPath,
        doc.category
      );
    } catch (structErr) {
      console.warn(
        `Non-fatal structured extraction failure for document ${documentId}:`,
        formatGeminiError(structErr)
      );
    }

    if (structured.materials.length > 0) {
      await db.insert(extractedMaterials).values(
        structured.materials.map((m) => ({
          documentId,
          pageNumber: m.pageNumber || 1,
          materialCode: m.materialCode || null,
          materialName: m.materialName || 'Unnamed Material',
          chemicalName: m.chemicalName || null,
          supplier: m.supplier || null,
          functionalRole: m.functionalRole || null,
          ionicNature: m.ionicNature || null,
          activeMatterPct:
            typeof m.activeMatterPct === 'number' ? m.activeMatterPct : null,
          phRange: m.phRange || null,
          viscosity: m.viscosity || null,
          density: m.density || null,
          recommendedDosage: m.recommendedDosage || null,
          costPerKg: typeof m.costPerKg === 'number' ? m.costPerKg : null,
          currency: m.currency || 'USD',
          specificationsJson: m.specificationsNote
            ? { note: m.specificationsNote }
            : null,
          ocrConfidence,
          isVerified: !needsManualVerification,
        }))
      );
    }

    if (structured.formulations.length > 0) {
      await db.insert(extractedFormulations).values(
        structured.formulations.map((f) => ({
          documentId,
          pageNumber: f.pageNumber || 1,
          formulationName: f.formulationName || 'Unnamed Formulation',
          productCategory: f.productCategory || null,
          ingredientsJson: f.ingredients || [],
          totalCostPerKg:
            typeof f.totalCostPerKg === 'number' ? f.totalCostPerKg : null,
          targetSpecsJson: null,
          notes: f.notes || null,
        }))
      );
    }

    // Generate embeddings & insert chunks into PostgreSQL + pgvector
    const chunkRowsToInsert: Array<typeof documentChunks.$inferInsert> = [];
    for (let i = 0; i < preparedChunks.length; i++) {
      const ch = preparedChunks[i];
      const textForEmbedding = [
        `Document: ${doc.fileName}`,
        `Folder Path: ${doc.folderPath}`,
        `Category: ${doc.category}`,
        `Section: ${ch.sectionTitle} (Page ${ch.pageNumber})`,
        ch.content,
      ].join('\n');

      if (i > 0) {
        await sleep(300);
      }
      const embedding = await generateEmbedding(textForEmbedding);
      chunkRowsToInsert.push({
        documentId,
        chunkIndex: i,
        pageNumber: ch.pageNumber,
        sectionTitle: ch.sectionTitle,
        contentType: ch.contentType,
        ocrConfidence: ch.ocrConfidence,
        isLowConfidence: ch.isLowConfidence,
        content: ch.content,
        structuredData: ch.structuredData,
        embedding,
      });
    }

    // Batch insert chunks
    const batchSize = 25;
    for (let i = 0; i < chunkRowsToInsert.length; i += batchSize) {
      await db
        .insert(documentChunks)
        .values(chunkRowsToInsert.slice(i, i + batchSize));
    }

    await db
      .update(documents)
      .set({
        processingStatus: 'Indexed',
        processingError: null,
        ocrUsed,
        ocrConfidence,
        needsManualVerification,
        verificationNotes,
        pageCount,
        summary: structured.summary,
        extractedStructuredJson: {
          materialsCount: structured.materials.length,
          formulationsCount: structured.formulations.length,
        },
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));
  } catch (error) {
    console.error(`Failed processing document ${documentId}:`, error);
    const message = formatGeminiError(error);
    await db
      .update(documents)
      .set({
        processingStatus: 'Failed',
        processingError: message,
        updatedAt: new Date(),
      })
      .where(eq(documents.id, documentId));
  }
}
