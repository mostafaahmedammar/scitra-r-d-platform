export type WorkspaceRole = 'owner' | 'member' | 'shared_user';

export interface AuthState {
  loading: boolean;
  authenticated: boolean;
  role: WorkspaceRole | null;
  isOwner: boolean;
  isSharedLink: boolean;
  email: string | null;
  displayName: string | null;
  shareToken: string | null;
}

export interface DocumentRecord {
  id: number;
  fileName: string;
  mimeType: string;
  fileType: string;
  fileSize: number;
  folderPath: string;
  category: string;
  processingStatus: 'Pending' | 'Processing' | 'Indexed' | 'Failed';
  processingError: string | null;
  ocrUsed: boolean;
  ocrConfidence: number | null;
  needsManualVerification: boolean;
  verificationNotes: string | null;
  pageCount: number;
  summary: string | null;
  extractedStructuredJson: {
    materialsCount?: number;
    formulationsCount?: number;
  } | null;
  uploadedAt: string;
  updatedAt: string;
}

export interface DocumentChunkRecord {
  id: number;
  chunkIndex: number;
  pageNumber: number;
  sectionTitle: string | null;
  contentType: string;
  ocrConfidence: number | null;
  isLowConfidence: boolean;
  content: string;
  structuredData: Record<string, unknown> | null;
}

export interface ExtractedMaterialRecord {
  id: number;
  documentId: number;
  fileName?: string;
  folderPath?: string;
  pageNumber: number;
  materialCode: string | null;
  materialName: string;
  chemicalName: string | null;
  supplier: string | null;
  functionalRole: string | null;
  ionicNature: string | null;
  activeMatterPct: number | null;
  phRange: string | null;
  viscosity: string | null;
  density: string | null;
  recommendedDosage: string | null;
  costPerKg: number | null;
  currency: string | null;
  ocrConfidence: number | null;
  isVerified: boolean;
}

export interface FormulationIngredient {
  materialCode: string;
  materialName: string;
  dosagePct: number | null;
  functionalRole: string;
  activeMatterPct: number | null;
  costPerKg: number | null;
}

export interface ExtractedFormulationRecord {
  id: number;
  documentId: number;
  fileName?: string;
  folderPath?: string;
  pageNumber: number;
  formulationName: string;
  productCategory: string | null;
  ingredientsJson: FormulationIngredient[];
  totalCostPerKg: number | null;
  notes: string | null;
}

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

export interface ChatSessionRecord {
  id: number;
  sessionUuid: string;
  title: string;
  mode: 'general' | 'harmonization' | 'troubleshooting' | 'comparison';
  createdByLabel: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessageRecord {
  id: number;
  sessionId: number;
  role: 'user' | 'assistant';
  content: string;
  usedWebSearch: boolean;
  internalSources: InternalSourceRef[] | null;
  externalSources: ExternalSourceRef[] | null;
  createdAt: string;
}
