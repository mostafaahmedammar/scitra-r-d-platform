import 'dotenv/config';
import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import multer from 'multer';
import { createServer as createViteServer } from 'vite';
import { and, desc, eq, ilike, or } from 'drizzle-orm';
import { db } from './src/db/index.ts';
import {
  documents,
  documentChunks,
  extractedMaterials,
  extractedFormulations,
  chatSessions,
  chatMessages,
  shareLinks,
} from './src/db/schema.ts';
import {
  AuthRequest,
  requireOwner,
  requireWorkspaceAccess,
  resolveAuthFromRequest,
} from './src/middleware/auth.ts';
import {
  detectFileType,
  ensureStorageDir,
  processDocumentPipeline,
  resolveSafeStoragePath,
} from './src/services/documentProcessor.ts';
import { runRAndDRagQuery, semanticKbSearch } from './src/services/ragEngine.ts';
import { formatGeminiError, isRateLimitError } from './src/lib/gemini.ts';

ensureStorageDir();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '4mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 25 * 1024 * 1024, // 25MB max per technical document
    files: 10,
  },
});

function sanitizeDocumentRow(doc: typeof documents.$inferSelect) {
  return {
    id: doc.id,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    fileType: doc.fileType,
    fileSize: doc.fileSize,
    folderPath: doc.folderPath,
    category: doc.category,
    processingStatus: doc.processingStatus,
    processingError: doc.processingError,
    ocrUsed: doc.ocrUsed,
    ocrConfidence: doc.ocrConfidence,
    needsManualVerification: doc.needsManualVerification,
    verificationNotes: doc.verificationNotes,
    pageCount: doc.pageCount,
    summary: doc.summary,
    extractedStructuredJson: doc.extractedStructuredJson,
    uploadedAt: doc.uploadedAt,
    updatedAt: doc.updatedAt,
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

// Resolve current user's role & session permissions
app.get('/api/auth/me', async (req: AuthRequest, res) => {
  try {
    if (req.headers.authorization?.startsWith('Bearer ')) {
      try {
        const ok = await resolveAuthFromRequest(req);
        if (ok && req.dbUser) {
          return res.json({
            authenticated: true,
            role: req.workspaceRole,
            isOwner: req.workspaceRole === 'owner',
            isSharedLink: false,
            email: req.dbUser.email,
            displayName: req.dbUser.displayName,
          });
        }
      } catch {
        return res.status(401).json({
          authenticated: false,
          error: 'Invalid or expired authentication token.',
        });
      }
    }

    const rawShareToken =
      (req.headers['x-share-token'] as string | undefined) ||
      (typeof req.query.share === 'string' ? req.query.share : undefined);

    if (rawShareToken && rawShareToken.trim().length >= 16) {
      const rows = await db
        .select()
        .from(shareLinks)
        .where(
          and(
            eq(shareLinks.token, rawShareToken.trim()),
            eq(shareLinks.isActive, true)
          )
        )
        .limit(1);

      if (rows.length > 0) {
        return res.json({
          authenticated: true,
          role: 'shared_user',
          isOwner: false,
          isSharedLink: true,
          email: null,
          displayName: rows[0].label,
        });
      }
    }

    return res.json({
      authenticated: false,
      role: null,
      isOwner: false,
      isSharedLink: false,
      email: null,
      displayName: null,
    });
  } catch (error) {
    console.error('Auth status check failed:', error);
    return res.status(500).json({ error: 'Failed to check access status.' });
  }
});

// Owner-only: retrieve or generate active share link for R&D team members
app.get('/api/share-links', requireOwner, async (req: AuthRequest, res) => {
  try {
    let activeLinks = await db
      .select({
        id: shareLinks.id,
        token: shareLinks.token,
        label: shareLinks.label,
        isActive: shareLinks.isActive,
        createdAt: shareLinks.createdAt,
      })
      .from(shareLinks)
      .where(eq(shareLinks.isActive, true))
      .orderBy(desc(shareLinks.createdAt))
      .limit(1);

    if (activeLinks.length === 0) {
      const token = crypto.randomBytes(24).toString('hex');
      const inserted = await db
        .insert(shareLinks)
        .values({
          token,
          label: 'Scitra R&D Team Access',
          isActive: true,
          createdByUid: req.actorUid!,
        })
        .returning({
          id: shareLinks.id,
          token: shareLinks.token,
          label: shareLinks.label,
          isActive: shareLinks.isActive,
          createdAt: shareLinks.createdAt,
        });
      activeLinks = inserted;
    }

    res.json({ shareLink: activeLinks[0] });
  } catch (error) {
    console.error('Failed to get share link:', error);
    res.status(500).json({ error: 'Failed to load share link configuration.' });
  }
});

// Owner-only: rotate share link token
app.post('/api/share-links/rotate', requireOwner, async (req: AuthRequest, res) => {
  try {
    await db.update(shareLinks).set({ isActive: false });
    const token = crypto.randomBytes(24).toString('hex');
    const inserted = await db
      .insert(shareLinks)
      .values({
        token,
        label:
          typeof req.body?.label === 'string' && req.body.label.trim()
            ? req.body.label.trim().slice(0, 80)
            : 'Scitra R&D Team Access',
        isActive: true,
        createdByUid: req.actorUid!,
      })
      .returning({
        id: shareLinks.id,
        token: shareLinks.token,
        label: shareLinks.label,
        isActive: shareLinks.isActive,
        createdAt: shareLinks.createdAt,
      });

    res.json({ shareLink: inserted[0] });
  } catch (error) {
    console.error('Failed to rotate share link:', error);
    res.status(500).json({ error: 'Failed to rotate share link.' });
  }
});

// List & search Knowledge Base documents (read-only metadata for authorized workspace users)
app.get('/api/documents', requireWorkspaceAccess, async (req: AuthRequest, res) => {
  try {
    const search =
      typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const category =
      typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const fileType =
      typeof req.query.fileType === 'string' ? req.query.fileType.trim() : '';
    const folderPath =
      typeof req.query.folderPath === 'string'
        ? req.query.folderPath.trim()
        : '';
    const status =
      typeof req.query.status === 'string' ? req.query.status.trim() : '';

    const conditions = [];
    if (search) {
      conditions.push(
        or(
          ilike(documents.fileName, `%${search}%`),
          ilike(documents.folderPath, `%${search}%`),
          ilike(documents.summary, `%${search}%`)
        )
      );
    }
    if (category && category !== 'ALL') {
      conditions.push(eq(documents.category, category));
    }
    if (fileType && fileType !== 'ALL') {
      conditions.push(eq(documents.fileType, fileType));
    }
    if (folderPath && folderPath !== 'ALL') {
      conditions.push(ilike(documents.folderPath, `%${folderPath}%`));
    }
    if (status && status !== 'ALL') {
      conditions.push(eq(documents.processingStatus, status));
    }

    const rows =
      conditions.length > 0
        ? await db
            .select()
            .from(documents)
            .where(and(...conditions))
            .orderBy(desc(documents.uploadedAt))
        : await db
            .select()
            .from(documents)
            .orderBy(desc(documents.uploadedAt));

    res.json({
      documents: rows.map(sanitizeDocumentRow),
    });
  } catch (error) {
    console.error('Failed to list documents:', error);
    res.status(500).json({ error: 'Failed to retrieve Knowledge Base documents.' });
  }
});

// Workspace-accessible: semantic vector search across Knowledge Base content & tables
app.get('/api/kb/search', requireWorkspaceAccess, async (req: AuthRequest, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (!q) {
      return res.json({ results: [] });
    }
    const category =
      typeof req.query.category === 'string' ? req.query.category.trim() : undefined;
    const folderPath =
      typeof req.query.folderPath === 'string'
        ? req.query.folderPath.trim()
        : undefined;

    const results = await semanticKbSearch(q, category, folderPath);
    res.json({ results });
  } catch (error) {
    console.error('Semantic KB search error:', error);
    const status = isRateLimitError(error) ? 429 : 500;
    res.status(status).json({ error: formatGeminiError(error) });
  }
});

// Owner-only: upload documents & run intelligent processing + OCR + RAG indexing
app.post(
  '/api/documents/upload',
  requireOwner,
  upload.array('files', 10),
  async (req: AuthRequest, res) => {
    try {
      const files = req.files as Express.Multer.File[] | undefined;
      if (!files || files.length === 0) {
        return res.status(400).json({ error: 'No files provided for upload.' });
      }

      const rawFolderPath =
        typeof req.body?.folderPath === 'string'
          ? req.body.folderPath.trim()
          : '';
      const folderPath = rawFolderPath || 'R&D / Uncategorized';
      const category =
        typeof req.body?.category === 'string' && req.body.category.trim()
          ? req.body.category.trim()
          : 'Specification';

      const createdDocs = [];

      for (const file of files) {
        const detectedType = detectFileType(file.originalname, file.mimetype);
        if (!detectedType) {
          return res.status(400).json({
            error: `Unsupported file format for "${file.originalname}". Supported formats: PDF, DOCX, TXT, XLSX, XLS, JPG, PNG.`,
          });
        }

        const ext = path.extname(file.originalname).toLowerCase() || '';
        const storedFileKey = `${crypto.randomUUID()}${ext}`;
        const destPath = resolveSafeStoragePath(storedFileKey);
        fs.writeFileSync(destPath, file.buffer);

        const [inserted] = await db
          .insert(documents)
          .values({
            fileName: path.basename(file.originalname),
            storedFileKey,
            mimeType: file.mimetype || 'application/octet-stream',
            fileType: detectedType,
            fileSize: file.size,
            folderPath,
            category,
            processingStatus: 'Pending',
            uploadedByUid: req.actorUid!,
          })
          .returning();

        createdDocs.push(sanitizeDocumentRow(inserted));

        // Trigger async processing pipeline (extraction, OCR, structured R&D extraction, embeddings)
        setImmediate(() => {
          processDocumentPipeline(inserted.id).catch((err) => {
            console.error(`Async processing error for doc ${inserted.id}:`, err);
          });
        });
      }

      res.status(201).json({
        documents: createdDocs,
        message: `${createdDocs.length} document(s) uploaded and queued for processing.`,
      });
    } catch (error) {
      console.error('Upload error:', error);
      res.status(500).json({ error: 'Failed to upload document(s).' });
    }
  }
);

// Owner-only: update folder path, category, or manual OCR verification status
app.patch('/api/documents/:id', requireOwner, async (req: AuthRequest, res) => {
  try {
    const docId = Number(req.params.id);
    if (!Number.isInteger(docId) || docId <= 0) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }

    const existing = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    if (!existing.length) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const updates: Partial<typeof documents.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (typeof req.body?.folderPath === 'string' && req.body.folderPath.trim()) {
      updates.folderPath = req.body.folderPath.trim();
    }
    if (typeof req.body?.category === 'string' && req.body.category.trim()) {
      updates.category = req.body.category.trim();
    }
    if (typeof req.body?.needsManualVerification === 'boolean') {
      updates.needsManualVerification = req.body.needsManualVerification;
      if (req.body.needsManualVerification === false) {
        await db
          .update(documentChunks)
          .set({ isLowConfidence: false })
          .where(eq(documentChunks.documentId, docId));
        await db
          .update(extractedMaterials)
          .set({ isVerified: true })
          .where(eq(extractedMaterials.documentId, docId));
      }
    }
    if (typeof req.body?.verificationNotes === 'string') {
      updates.verificationNotes = req.body.verificationNotes.trim();
    }

    const [updated] = await db
      .update(documents)
      .set(updates)
      .where(eq(documents.id, docId))
      .returning();

    res.json({ document: sanitizeDocumentRow(updated) });
  } catch (error) {
    console.error('Document update error:', error);
    res.status(500).json({ error: 'Failed to update document metadata.' });
  }
});

// Owner-only: reprocess a document (OCR + chunking + embeddings)
app.post(
  '/api/documents/:id/reprocess',
  requireOwner,
  async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!Number.isInteger(docId) || docId <= 0) {
        return res.status(400).json({ error: 'Invalid document ID.' });
      }

      const existing = await db
        .select()
        .from(documents)
        .where(eq(documents.id, docId))
        .limit(1);
      if (!existing.length) {
        return res.status(404).json({ error: 'Document not found.' });
      }

      await db
        .update(documents)
        .set({
          processingStatus: 'Pending',
          processingError: null,
          updatedAt: new Date(),
        })
        .where(eq(documents.id, docId));

      setImmediate(() => {
        processDocumentPipeline(docId).catch((err) => {
          console.error(`Reprocess error for doc ${docId}:`, err);
        });
      });

      res.json({ ok: true, message: 'Document queued for reprocessing.' });
    } catch (error) {
      console.error('Reprocess error:', error);
      res.status(500).json({ error: 'Failed to reprocess document.' });
    }
  }
);

// Owner-only: delete single document
app.delete('/api/documents/:id', requireOwner, async (req: AuthRequest, res) => {
  try {
    const docId = Number(req.params.id);
    if (!Number.isInteger(docId) || docId <= 0) {
      return res.status(400).json({ error: 'Invalid document ID.' });
    }

    const existing = await db
      .select()
      .from(documents)
      .where(eq(documents.id, docId))
      .limit(1);
    if (!existing.length) {
      return res.status(404).json({ error: 'Document not found.' });
    }

    const doc = existing[0];
    try {
      const filePath = resolveSafeStoragePath(doc.storedFileKey);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (fsErr) {
      console.error('Failed removing file from private storage:', fsErr);
    }

    await db.delete(documents).where(eq(documents.id, docId));
    res.json({ ok: true, deletedId: docId });
  } catch (error) {
    console.error('Delete document error:', error);
    res.status(500).json({ error: 'Failed to delete document.' });
  }
});

// Owner-only: delete ALL documents (requires explicit confirmation payload)
app.delete('/api/documents', requireOwner, async (req: AuthRequest, res) => {
  try {
    if (req.body?.confirmDeleteAll !== true) {
      return res.status(400).json({
        error: 'Confirmation required to delete all Knowledge Base documents.',
      });
    }

    const allDocs = await db.select().from(documents);
    for (const doc of allDocs) {
      try {
        const filePath = resolveSafeStoragePath(doc.storedFileKey);
        if (fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch (fsErr) {
        console.error('Failed removing file from private storage:', fsErr);
      }
    }

    await db.delete(documents);
    res.json({ ok: true, deletedCount: allDocs.length });
  } catch (error) {
    console.error('Delete all documents error:', error);
    res.status(500).json({ error: 'Failed to delete all documents.' });
  }
});

// Workspace-accessible: view extracted chunks, OCR flags, materials, and formulations for a document
app.get(
  '/api/documents/:id/details',
  requireWorkspaceAccess,
  async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!Number.isInteger(docId) || docId <= 0) {
        return res.status(400).json({ error: 'Invalid document ID.' });
      }

      const docRows = await db
        .select()
        .from(documents)
        .where(eq(documents.id, docId))
        .limit(1);
      if (!docRows.length) {
        return res.status(404).json({ error: 'Document not found.' });
      }

      const [chunks, materials, formulations] = await Promise.all([
        db
          .select({
            id: documentChunks.id,
            chunkIndex: documentChunks.chunkIndex,
            pageNumber: documentChunks.pageNumber,
            sectionTitle: documentChunks.sectionTitle,
            contentType: documentChunks.contentType,
            ocrConfidence: documentChunks.ocrConfidence,
            isLowConfidence: documentChunks.isLowConfidence,
            content: documentChunks.content,
            structuredData: documentChunks.structuredData,
          })
          .from(documentChunks)
          .where(eq(documentChunks.documentId, docId))
          .orderBy(documentChunks.chunkIndex),
        db
          .select()
          .from(extractedMaterials)
          .where(eq(extractedMaterials.documentId, docId)),
        db
          .select()
          .from(extractedFormulations)
          .where(eq(extractedFormulations.documentId, docId)),
      ]);

      res.json({
        document: sanitizeDocumentRow(docRows[0]),
        chunks,
        materials,
        formulations,
      });
    } catch (error) {
      console.error('Failed to fetch document details:', error);
      res.status(500).json({ error: 'Failed to load document details.' });
    }
  }
);

// Workspace-accessible: stream original document securely (never exposes storage path)
app.get(
  '/api/documents/:id/content',
  requireWorkspaceAccess,
  async (req: AuthRequest, res) => {
    try {
      const docId = Number(req.params.id);
      if (!Number.isInteger(docId) || docId <= 0) {
        return res.status(400).json({ error: 'Invalid document ID.' });
      }

      const docRows = await db
        .select()
        .from(documents)
        .where(eq(documents.id, docId))
        .limit(1);
      if (!docRows.length) {
        return res.status(404).json({ error: 'Document not found.' });
      }

      const doc = docRows[0];
      const filePath = resolveSafeStoragePath(doc.storedFileKey);
      if (!fs.existsSync(filePath)) {
        return res
          .status(404)
          .json({ error: 'Original file binary is not available.' });
      }

      res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${encodeURIComponent(doc.fileName)}"`
      );
      fs.createReadStream(filePath).pipe(res);
    } catch (error) {
      console.error('Document content stream error:', error);
      res.status(500).json({ error: 'Failed to stream document content.' });
    }
  }
);

// Workspace-accessible: list extracted materials for Material Harmonization & Cost-in-Use Workbench
app.get('/api/materials', requireWorkspaceAccess, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: extractedMaterials.id,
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
        ocrConfidence: extractedMaterials.ocrConfidence,
        isVerified: extractedMaterials.isVerified,
      })
      .from(extractedMaterials)
      .innerJoin(documents, eq(extractedMaterials.documentId, documents.id))
      .where(eq(documents.processingStatus, 'Indexed'))
      .orderBy(extractedMaterials.materialName);

    res.json({ materials: rows });
  } catch (error) {
    console.error('Failed to fetch extracted materials:', error);
    res.status(500).json({ error: 'Failed to load extracted materials.' });
  }
});

// Workspace-accessible: list extracted formulations
app.get('/api/formulations', requireWorkspaceAccess, async (_req, res) => {
  try {
    const rows = await db
      .select({
        id: extractedFormulations.id,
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
      .orderBy(extractedFormulations.formulationName);

    res.json({ formulations: rows });
  } catch (error) {
    console.error('Failed to fetch extracted formulations:', error);
    res.status(500).json({ error: 'Failed to load extracted formulations.' });
  }
});

// Workspace-accessible: list conversation sessions
app.get('/api/chat/sessions', requireWorkspaceAccess, async (req: AuthRequest, res) => {
  try {
    const sessions = await db
      .select({
        id: chatSessions.id,
        sessionUuid: chatSessions.sessionUuid,
        title: chatSessions.title,
        mode: chatSessions.mode,
        createdByLabel: chatSessions.createdByLabel,
        createdAt: chatSessions.createdAt,
        updatedAt: chatSessions.updatedAt,
      })
      .from(chatSessions)
      .orderBy(desc(chatSessions.updatedAt))
      .limit(50);

    res.json({ sessions });
  } catch (error) {
    console.error('Failed to list chat sessions:', error);
    res.status(500).json({ error: 'Failed to load conversation history.' });
  }
});

// Workspace-accessible: create new chat session
app.post('/api/chat/sessions', requireWorkspaceAccess, async (req: AuthRequest, res) => {
  try {
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim().slice(0, 120)
        : 'New R&D Investigation';
    const mode =
      typeof req.body?.mode === 'string' ? req.body.mode : 'general';

    const [created] = await db
      .insert(chatSessions)
      .values({
        sessionUuid: crypto.randomUUID(),
        title,
        mode,
        createdByUid: req.actorUid!,
        createdByLabel: req.actorLabel || 'R&D User',
      })
      .returning();

    res.status(201).json({ session: created });
  } catch (error) {
    console.error('Create chat session error:', error);
    res.status(500).json({ error: 'Failed to create chat session.' });
  }
});

// Workspace-accessible: load a session and its messages
app.get(
  '/api/chat/sessions/:uuid',
  requireWorkspaceAccess,
  async (req: AuthRequest, res) => {
    try {
      const uuid = req.params.uuid;
      const sessions = await db
        .select()
        .from(chatSessions)
        .where(eq(chatSessions.sessionUuid, uuid))
        .limit(1);

      if (!sessions.length) {
        return res.status(404).json({ error: 'Chat session not found.' });
      }

      const messages = await db
        .select()
        .from(chatMessages)
        .where(eq(chatMessages.sessionId, sessions[0].id))
        .orderBy(chatMessages.createdAt);

      res.json({ session: sessions[0], messages });
    } catch (error) {
      console.error('Load chat session error:', error);
      res.status(500).json({ error: 'Failed to load conversation.' });
    }
  }
);

// Owner-only: clear all conversation history
app.delete('/api/chat/sessions', requireOwner, async (_req, res) => {
  try {
    await db.delete(chatSessions);
    res.json({ ok: true });
  } catch (error) {
    console.error('Clear chat history error:', error);
    res.status(500).json({ error: 'Failed to clear conversation history.' });
  }
});

// Owner-only: delete single conversation
app.delete('/api/chat/sessions/:uuid', requireOwner, async (req, res) => {
  try {
    await db
      .delete(chatSessions)
      .where(eq(chatSessions.sessionUuid, req.params.uuid));
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete chat session error:', error);
    res.status(500).json({ error: 'Failed to delete conversation.' });
  }
});

// Workspace-accessible: ask technical R&D question via RAG (+ optional explicit web search)
app.post('/api/chat/ask', requireWorkspaceAccess, async (req: AuthRequest, res) => {
  try {
    const question =
      typeof req.body?.question === 'string' ? req.body.question.trim() : '';
    if (!question) {
      return res.status(400).json({ error: 'Technical question cannot be empty.' });
    }

    const mode =
      req.body?.mode === 'harmonization' ||
      req.body?.mode === 'troubleshooting' ||
      req.body?.mode === 'comparison'
        ? req.body.mode
        : 'general';

    const categoryFilter =
      typeof req.body?.categoryFilter === 'string'
        ? req.body.categoryFilter
        : undefined;
    const folderFilter =
      typeof req.body?.folderFilter === 'string'
        ? req.body.folderFilter
        : undefined;
    const enableWebSearch = req.body?.enableWebSearch === true;

    let sessionUuid =
      typeof req.body?.sessionUuid === 'string' ? req.body.sessionUuid.trim() : '';

    let sessionRow: typeof chatSessions.$inferSelect | undefined;
    if (sessionUuid) {
      const found = await db
        .select()
        .from(chatSessions)
        .where(eq(chatSessions.sessionUuid, sessionUuid))
        .limit(1);
      sessionRow = found[0];
    }

    if (!sessionRow) {
      const [created] = await db
        .insert(chatSessions)
        .values({
          sessionUuid: crypto.randomUUID(),
          title: question.slice(0, 72) + (question.length > 72 ? '...' : ''),
          mode,
          createdByUid: req.actorUid!,
          createdByLabel: req.actorLabel || 'R&D User',
        })
        .returning();
      sessionRow = created;
      sessionUuid = created.sessionUuid;
    }

    const priorMessages = await db
      .select({
        role: chatMessages.role,
        content: chatMessages.content,
      })
      .from(chatMessages)
      .where(eq(chatMessages.sessionId, sessionRow.id))
      .orderBy(chatMessages.createdAt);

    // Save user message
    const [savedUserMsg] = await db
      .insert(chatMessages)
      .values({
        sessionId: sessionRow.id,
        role: 'user',
        content: question,
        usedWebSearch: false,
      })
      .returning();

    const ragResult = await runRAndDRagQuery({
      question,
      mode,
      categoryFilter,
      folderFilter,
      enableWebSearch,
      conversationHistory: priorMessages.map((m) => ({
        role: m.role === 'assistant' ? 'assistant' : 'user',
        content: m.content,
      })),
    });

    const [savedAssistantMsg] = await db
      .insert(chatMessages)
      .values({
        sessionId: sessionRow.id,
        role: 'assistant',
        content: ragResult.answer,
        usedWebSearch: ragResult.usedWebSearch,
        internalSources: ragResult.internalSources,
        externalSources: ragResult.externalSources,
      })
      .returning();

    await db
      .update(chatSessions)
      .set({ updatedAt: new Date() })
      .where(eq(chatSessions.id, sessionRow.id));

    res.json({
      session: sessionRow,
      userMessage: savedUserMsg,
      assistantMessage: savedAssistantMsg,
    });
  } catch (error: unknown) {
    console.error('RAG chat error:', error);
    const status = isRateLimitError(error) ? 429 : 500;
    res.status(status).json({ error: formatGeminiError(error) });
  }
});

// Handle multer file size or upload errors cleanly
app.use(
  (
    err: unknown,
    _req: express.Request,
    res: express.Response,
    next: express.NextFunction
  ) => {
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: `Upload error: ${err.message}` });
    }
    next(err);
  }
);

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Scitra R&D Platform listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
