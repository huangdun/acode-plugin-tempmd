export interface PreviewFile {
  path: string;
  data: ArrayBuffer;
  size: number;
  contentType: string;
  hash: string;
}

export interface PreviewRecord {
  schemaVersion: 1;
  tempId: string;
  canonicalUrl: string;
  updateToken: string;
  expiresAt: string | null;
  updatedAt: string;
  claimLink?: string;
}

export interface ProjectRoot {
  key: string;
  title: string;
  url: string;
}

export interface ScanResult {
  files: PreviewFile[];
  totalBytes: number;
  excluded: string[];
}

export type PreviewRecords = Record<string, PreviewRecord>;
