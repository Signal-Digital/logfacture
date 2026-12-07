/**
 * Services connectés (application de bureau) : trousseau du système pour les
 * secrets, appels à l'API Claude et à Google Places (clé ajoutée côté natif),
 * envoi SMTP. Les tests utilisent des implémentations simulées.
 */
export type SecretName = 'anthropic_api_key' | 'google_places_api_key' | 'smtp_password';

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
}

export interface ConnectedServices {
  secretSet(name: SecretName, value: string): Promise<void>;
  secretHas(name: SecretName): Promise<boolean>;
  secretDelete(name: SecretName): Promise<void>;
  api(req: ApiRequest): Promise<ApiResponse>;
  smtpSend(message: SmtpMessage): Promise<void>;
}
