import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
  vector,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  role: text('role').notNull().default('member'), // 'owner' | 'member'
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const shareLinks = pgTable('share_links', {
  id: serial('id').primaryKey(),
  token: text('token').notNull().unique(),
  label: text('label').notNull().default('Scitra R&D Team Access'),
  isActive: boolean('is_active').notNull().default(true),
  createdByUid: text('created_by_uid').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documents = pgTable('documents', {
  id: serial('id').primaryKey(),
  fileName: text('file_name').notNull(),
  storedFileKey: text('stored_file_key').notNull(),
  mimeType: text('mime_type').notNull(),
  fileType: text('file_type').notNull(), // PDF, DOCX, TXT, XLSX, XLS, JPG, PNG
  fileSize: integer('file_size').notNull(),
  folderPath: text('folder_path').notNull(),
  category: text('category').notNull(), // TDS, SDS, COA, Formulation, Specification, etc.
  processingStatus: text('processing_status').notNull().default('Pending'), // Pending, Processing, Indexed, Failed
  processingError: text('processing_error'),
  ocrUsed: boolean('ocr_used').notNull().default(false),
  ocrConfidence: real('ocr_confidence'),
  needsManualVerification: boolean('needs_manual_verification').notNull().default(false),
  verificationNotes: text('verification_notes'),
  pageCount: integer('page_count').notNull().default(1),
  summary: text('summary'),
  extractedStructuredJson: jsonb('extracted_structured_json'),
  uploadedByUid: text('uploaded_by_uid').notNull(),
  uploadedAt: timestamp('uploaded_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const documentChunks = pgTable('document_chunks', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull(),
  chunkIndex: integer('chunk_index').notNull(),
  pageNumber: integer('page_number').notNull().default(1),
  sectionTitle: text('section_title'),
  contentType: text('content_type').notNull().default('text'), // text, table, ocr_text, ocr_table, spreadsheet_sheet
  ocrConfidence: real('ocr_confidence'),
  isLowConfidence: boolean('is_low_confidence').notNull().default(false),
  content: text('content').notNull(),
  structuredData: jsonb('structured_data'),
  embedding: vector('embedding', { dimensions: 768 }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const extractedMaterials = pgTable('extracted_materials', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull(),
  pageNumber: integer('page_number').notNull().default(1),
  materialCode: text('material_code'),
  materialName: text('material_name').notNull(),
  chemicalName: text('chemical_name'),
  supplier: text('supplier'),
  functionalRole: text('functional_role'),
  ionicNature: text('ionic_nature'),
  activeMatterPct: real('active_matter_pct'),
  phRange: text('ph_range'),
  viscosity: text('viscosity'),
  density: text('density'),
  recommendedDosage: text('recommended_dosage'),
  costPerKg: real('cost_per_kg'),
  currency: text('currency').default('USD'),
  specificationsJson: jsonb('specifications_json'),
  ocrConfidence: real('ocr_confidence'),
  isVerified: boolean('is_verified').notNull().default(true),
});

export const extractedFormulations = pgTable('extracted_formulations', {
  id: serial('id').primaryKey(),
  documentId: integer('document_id')
    .references(() => documents.id, { onDelete: 'cascade' })
    .notNull(),
  pageNumber: integer('page_number').notNull().default(1),
  formulationName: text('formulation_name').notNull(),
  productCategory: text('product_category'),
  ingredientsJson: jsonb('ingredients_json').notNull(),
  totalCostPerKg: real('total_cost_per_kg'),
  targetSpecsJson: jsonb('target_specs_json'),
  notes: text('notes'),
});

export const chatSessions = pgTable('chat_sessions', {
  id: serial('id').primaryKey(),
  sessionUuid: text('session_uuid').notNull().unique(),
  title: text('title').notNull(),
  mode: text('mode').notNull().default('general'), // general, harmonization, troubleshooting, comparison
  createdByUid: text('created_by_uid').notNull(),
  createdByLabel: text('created_by_label').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const chatMessages = pgTable('chat_messages', {
  id: serial('id').primaryKey(),
  sessionId: integer('session_id')
    .references(() => chatSessions.id, { onDelete: 'cascade' })
    .notNull(),
  role: text('role').notNull(), // 'user' | 'assistant'
  content: text('content').notNull(),
  usedWebSearch: boolean('used_web_search').notNull().default(false),
  internalSources: jsonb('internal_sources'),
  externalSources: jsonb('external_sources'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const documentsRelations = relations(documents, ({ many }) => ({
  chunks: many(documentChunks),
  materials: many(extractedMaterials),
  formulations: many(extractedFormulations),
}));

export const documentChunksRelations = relations(documentChunks, ({ one }) => ({
  document: one(documents, {
    fields: [documentChunks.documentId],
    references: [documents.id],
  }),
}));

export const extractedMaterialsRelations = relations(extractedMaterials, ({ one }) => ({
  document: one(documents, {
    fields: [extractedMaterials.documentId],
    references: [documents.id],
  }),
}));

export const extractedFormulationsRelations = relations(extractedFormulations, ({ one }) => ({
  document: one(documents, {
    fields: [extractedFormulations.documentId],
    references: [documents.id],
  }),
}));

export const chatSessionsRelations = relations(chatSessions, ({ many }) => ({
  messages: many(chatMessages),
}));

export const chatMessagesRelations = relations(chatMessages, ({ one }) => ({
  session: one(chatSessions, {
    fields: [chatMessages.sessionId],
    references: [chatSessions.id],
  }),
}));
