import type { ApiRequest, ConnectedServices, DnsAnswer, InboxMessage, InboxQuery, SecretName, SmtpMessage } from '@/lib/services';

/** Services connectés simulés : trousseau, API, SMTP, DNS, boîte de réception. */
export function fakeServices(handler: (req: ApiRequest) => { status: number; body: any } = () => ({ status: 200, body: {} })) {
  const secrets = new Map<SecretName, string>();
  const calls: ApiRequest[] = [];
  const mails: SmtpMessage[] = [];
  const dns = new Map<string, DnsAnswer>();
  const inbox: InboxMessage[] = [];
  const inboxQueries: InboxQuery[] = [];
  const s: ConnectedServices & { sentCopyError: string | null; calls: ApiRequest[]; mails: SmtpMessage[]; secrets: Map<SecretName, string>; dns: Map<string, DnsAnswer>; inbox: InboxMessage[]; inboxQueries: InboxQuery[] } = {
    sentCopyError: null, calls, mails, secrets, dns, inbox, inboxQueries,
    async secretSet(n, v) { secrets.set(n, v); },
    async secretHas(n) { return secrets.has(n); },
    async secretDelete(n) { secrets.delete(n); },
    async secretVerify(n, v) { return secrets.get(n) === v.trim(); },
    async api(req) { calls.push(req); return handler(req); },
    async smtpSend(m) {
      mails.push(m);
      if (!m.sent_copy) return { sent_copy: null, sent_copy_error: null };
      return s.sentCopyError ? { sent_copy: null, sent_copy_error: s.sentCopyError } : { sent_copy: 'Éléments envoyés', sent_copy_error: null };
    },
    async dnsLookup(name, rtype) { return dns.get(`${rtype} ${name}`) ?? { records: [], status: 'absent' }; },
    async inboxFetch(q) { inboxQueries.push(q); return [...inbox]; },
  };
  return s;
}

export function mail(over: Partial<InboxMessage>): InboxMessage {
  return { uid: 1, message_id: '<m@x>', from: '', subject: '', date: '', in_reply_to: '', references: '', auto_submitted: '', content_type: 'text/plain', text: '', ...over };
}
