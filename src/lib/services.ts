/**
 * Services connectés (application de bureau) : trousseau du système pour les
 * secrets, appels à l'API Claude et à Google Places (clé ajoutée côté natif),
 * envoi SMTP. Les tests utilisent des implémentations simulées.
 */
export type SecretName = 'anthropic_api_key' | 'google_places_api_key' | 'smtp_password' | 'pagespeed_api_key';

export interface ApiRequest {
  service: 'anthropic' | 'places';
  body: unknown;
  field_mask?: string;
  beta?: string;
}

export interface ApiResponse {
  status: number;
  body: any;
}

export interface SmtpMessage {
  host: string;
  port: number;
  security: 'tls' | 'starttls';
  username: string;
  from_name: string;
  from_email: string;
  to: string;
  subject: string;
  body: string;
  bcc_self?: boolean;
  attachments?: { filename: string; content_b64: string; mime: string }[];
  /** Serveur IMAP où ranger une copie dans « Envoyés ». */
  sent_copy?: { host: string; port: number } | null;
  /** Identifiant de l'email (« <…@domaine> »). */
  message_id?: string | null;
  /** Relance : identifiant du premier email (même conversation). */
  in_reply_to?: string | null;
}

export interface SmtpSendReport {
  sent_copy: string | null;
  sent_copy_error: string | null;
}

export interface DnsAnswer {
  records: string[];
  status: 'ok' | 'absent';
}

export interface InboxQuery {
  host: string;
  port: number;
  username: string;
  since: string;
  max?: number;
}

export interface InboxMessage {
  uid: number;
  message_id: string;
  from: string;
  subject: string;
  date: string;
  in_reply_to: string;
  references: string;
  auto_submitted: string;
  content_type: string;
  text: string;
  /** Partie technique d'un avis de non-distribution (Status, Final-Recipient, Diagnostic-Code) et en-têtes d'origine. */
  dsn?: string;
  /** Dossier lu (INBOX ou indésirables). */
  folder?: string;
}

export interface ConnectedServices {
  secretSet(name: SecretName, value: string): Promise<void>;
  secretHas(name: SecretName): Promise<boolean>;
  secretDelete(name: SecretName): Promise<void>;
  /**
   * V2 (lot 2) : relit directement le trousseau et indique si la valeur enregistrée
   * est exactement `value` (la valeur n'est jamais renvoyée). Absent : vérification impossible.
   */
  secretVerify?(name: SecretName, value: string): Promise<boolean>;
  /** V2 (lot 2) : requête PageSpeed Insights, clé du trousseau ajoutée côté natif. */
  pageSpeedFetch?(req: import('./net').NetRequest): Promise<import('./net').NetResponse>;
  api(req: ApiRequest): Promise<ApiResponse>;
  smtpSend(message: SmtpMessage): Promise<SmtpSendReport | void>;
  dnsLookup(name: string, rtype: 'MX' | 'TXT' | 'A'): Promise<DnsAnswer>;
  inboxFetch(query: InboxQuery): Promise<InboxMessage[]>;
}
