/** Hard limits for untrusted input files (imports, backups). Protect memory on low-end phones. */
export const LIMITS = {
  maxFileBytes: 100 * 1024 * 1024,
  /** Total uncompressed size allowed out of a ZIP/KMZ (zip-bomb guard). */
  maxUnzippedBytes: 500 * 1024 * 1024,
  maxZipEntries: 20_000,
  maxFeatures: 50_000,
  maxPositions: 2_000_000,
  maxStringLength: 10_000,
} as const;

export class ImportError extends Error {
  constructor(
    readonly code: 'too_large' | 'unsupported' | 'invalid' | 'empty' | 'too_complex',
    message: string,
  ) {
    super(message);
    this.name = 'ImportError';
  }
}
