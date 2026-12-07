import type { Db } from '@/lib/db';
import type { FileStore } from '@/lib/files';
import type { NetClient } from '@/lib/net';
import type { ConnectedServices } from '@/lib/services';

/** Contexte partagé par tous les services métier. */
export interface Ctx {
  db: Db;
  files: FileStore;
  /** Conversion DOCX → PDF (LibreOffice ou Word) ; absente si aucun convertisseur. */
  convertDocx?: (docx: Uint8Array) => Promise<Uint8Array>;
  /** Accès réseau de l'agent de prospection (application de bureau uniquement). */
  net?: NetClient;
  /** Trousseau, API Claude / Google Places, envoi SMTP (application de bureau uniquement). */
  services?: ConnectedServices;
}

/** Erreur métier : message destiné à l'utilisateur, sans détail technique. */
export class BusinessError extends Error {
  constructor(message: string, public readonly details?: string[]) {
    super(message);
    this.name = 'BusinessError';
  }
}

export function assert(cond: unknown, message: string): asserts cond {
  if (!cond) throw new BusinessError(message);
}
