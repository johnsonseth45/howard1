import Imap from 'imap';
import { simpleParser, ParsedMail } from 'mailparser';
import nodemailer, { Transporter } from 'nodemailer';
import { v4 as uuid } from 'uuid';
import {
  Conversation,
  Contact,
  MessageQuery,
  Platform,
  ProviderConfig,
  ProviderStatus,
  SendMessageOptions,
  UnifiedMessage,
} from '../types';
import { BaseProvider } from './base-provider';

export interface EmailProviderConfig extends ProviderConfig {
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  user: string;
  password: string;
  tls?: boolean;
}

export class EmailProvider extends BaseProvider {
  readonly platform = Platform.Email;
  private imap: Imap | null = null;
  private smtp: Transporter | null = null;
  private emailConfig: EmailProviderConfig;

  constructor(config: EmailProviderConfig) {
    super(config);
    this.emailConfig = config;
  }

  async connect(): Promise<void> {
    this.setStatus(ProviderStatus.Connecting);

    try {
      // Set up IMAP for receiving
      this.imap = new Imap({
        user: this.emailConfig.user,
        password: this.emailConfig.password,
        host: this.emailConfig.imapHost,
        port: this.emailConfig.imapPort,
        tls: this.emailConfig.tls ?? true,
        tlsOptions: { rejectUnauthorized: false },
      });

      await new Promise<void>((resolve, reject) => {
        this.imap!.once('ready', resolve);
        this.imap!.once('error', reject);
        this.imap!.connect();
      });

      // Set up SMTP for sending
      this.smtp = nodemailer.createTransport({
        host: this.emailConfig.smtpHost,
        port: this.emailConfig.smtpPort,
        secure: this.emailConfig.smtpPort === 465,
        auth: {
          user: this.emailConfig.user,
          pass: this.emailConfig.password,
        },
      });

      await this.smtp.verify();

      // Start listening for new emails
      this.startIdleListener();

      this.setStatus(ProviderStatus.Connected);
    } catch (error) {
      this.emitError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.imap) {
      this.imap.end();
      this.imap = null;
    }
    if (this.smtp) {
      this.smtp.close();
      this.smtp = null;
    }
    this.setStatus(ProviderStatus.Disconnected);
  }

  async getConversations(limit = 20, _offset = 0): Promise<Conversation[]> {
    this.ensureConnected();

    return new Promise((resolve, reject) => {
      this.imap!.openBox('INBOX', true, (err) => {
        if (err) return reject(err);

        // Search for recent messages grouped by thread
        this.imap!.search(['ALL'], (searchErr, uids) => {
          if (searchErr) return reject(searchErr);

          const recentUids = uids.slice(-limit);
          if (recentUids.length === 0) return resolve([]);

          const conversations: Conversation[] = [];
          const fetch = this.imap!.fetch(recentUids, { bodies: 'HEADER.FIELDS (FROM TO SUBJECT DATE MESSAGE-ID IN-REPLY-TO)', struct: true });

          fetch.on('message', (msg) => {
            msg.on('body', (stream) => {
              let buffer = '';
              stream.on('data', (chunk: Buffer) => { buffer += chunk.toString('utf8'); });
              stream.on('end', () => {
                const header = Imap.parseHeader(buffer);
                const from = header.from?.[0] ?? 'Unknown';
                const subject = header.subject?.[0] ?? '(no subject)';
                const date = header.date?.[0] ? new Date(header.date[0]) : new Date();

                conversations.push({
                  id: header['message-id']?.[0] ?? uuid(),
                  platform: Platform.Email,
                  title: subject,
                  participants: [
                    { id: from, name: from, handle: from, platform: Platform.Email },
                  ],
                  lastMessageAt: date,
                  unreadCount: 0,
                });
              });
            });
          });

          fetch.once('end', () => {
            conversations.sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
            resolve(conversations);
          });

          fetch.once('error', reject);
        });
      });
    });
  }

  async getMessages(query: MessageQuery): Promise<UnifiedMessage[]> {
    this.ensureConnected();

    return new Promise((resolve, reject) => {
      this.imap!.openBox('INBOX', true, (err) => {
        if (err) return reject(err);

        const searchCriteria: any[] = ['ALL'];
        if (query.after) searchCriteria.push(['SINCE', query.after]);
        if (query.before) searchCriteria.push(['BEFORE', query.before]);
        if (query.unreadOnly) searchCriteria.push('UNSEEN');
        if (query.searchText) searchCriteria.push(['TEXT', query.searchText]);

        this.imap!.search(searchCriteria, (searchErr, uids) => {
          if (searchErr) return reject(searchErr);

          const limitedUids = uids.slice(-(query.limit ?? 50));
          if (limitedUids.length === 0) return resolve([]);

          const messages: UnifiedMessage[] = [];
          const fetch = this.imap!.fetch(limitedUids, { bodies: '', struct: true });

          fetch.on('message', (msg, seqno) => {
            msg.on('body', (stream) => {
              simpleParser(stream as any, (parseErr: Error | null, parsed: ParsedMail) => {
                if (parseErr) return;

                const sender: Contact = {
                  id: parsed.from?.value[0]?.address ?? 'unknown',
                  name: parsed.from?.value[0]?.name ?? parsed.from?.value[0]?.address ?? 'Unknown',
                  handle: parsed.from?.value[0]?.address ?? 'unknown',
                  platform: Platform.Email,
                };

                const recipients: Contact[] = (parsed.to ? (Array.isArray(parsed.to) ? parsed.to : [parsed.to]) : [])
                  .flatMap(addr => addr.value)
                  .map(v => ({
                    id: v.address ?? 'unknown',
                    name: v.name ?? v.address ?? 'Unknown',
                    handle: v.address ?? 'unknown',
                    platform: Platform.Email,
                  }));

                messages.push({
                  id: parsed.messageId ?? `email-${seqno}`,
                  platform: Platform.Email,
                  conversationId: parsed.references?.[0] ?? parsed.messageId ?? `email-${seqno}`,
                  sender,
                  recipients,
                  subject: parsed.subject,
                  body: parsed.text ?? '',
                  htmlBody: parsed.html || undefined,
                  attachments: (parsed.attachments ?? []).map(att => ({
                    id: att.checksum ?? uuid(),
                    filename: att.filename ?? 'attachment',
                    mimeType: att.contentType,
                    size: att.size,
                    content: att.content,
                  })),
                  timestamp: parsed.date ?? new Date(),
                  isRead: false,
                  isFromMe: sender.handle === this.emailConfig.user,
                  replyToId: parsed.inReplyTo,
                  threadId: parsed.references?.[0],
                  metadata: {
                    headers: Object.fromEntries(parsed.headers),
                  },
                });
              });
            });
          });

          fetch.once('end', () => {
            messages.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
            resolve(messages);
          });

          fetch.once('error', reject);
        });
      });
    });
  }

  async sendMessage(options: SendMessageOptions): Promise<UnifiedMessage> {
    this.ensureConnected();

    const info = await this.smtp!.sendMail({
      from: this.emailConfig.user,
      to: options.conversationId, // For email, conversationId is the recipient address
      subject: options.subject ?? 'Re: ',
      text: options.body,
      html: options.htmlBody,
      inReplyTo: options.replyToId,
    });

    const me: Contact = {
      id: this.emailConfig.user,
      name: this.emailConfig.user,
      handle: this.emailConfig.user,
      platform: Platform.Email,
    };

    return {
      id: info.messageId,
      platform: Platform.Email,
      conversationId: options.conversationId,
      sender: me,
      recipients: [{ id: options.conversationId, name: options.conversationId, handle: options.conversationId, platform: Platform.Email }],
      subject: options.subject,
      body: options.body,
      attachments: [],
      timestamp: new Date(),
      isRead: true,
      isFromMe: true,
    };
  }

  async markAsRead(messageId: string): Promise<void> {
    this.ensureConnected();

    return new Promise((resolve, reject) => {
      this.imap!.openBox('INBOX', false, (err) => {
        if (err) return reject(err);
        this.imap!.search([['HEADER', 'MESSAGE-ID', messageId]], (searchErr, uids) => {
          if (searchErr) return reject(searchErr);
          if (uids.length === 0) return resolve();
          this.imap!.addFlags(uids, ['\\Seen'], (flagErr) => {
            if (flagErr) return reject(flagErr);
            resolve();
          });
        });
      });
    });
  }

  private startIdleListener(): void {
    this.imap!.openBox('INBOX', true, (err) => {
      if (err) return;

      this.imap!.on('mail', () => {
        // Fetch the newest message and emit it
        this.getMessages({ limit: 1 }).then(msgs => {
          if (msgs.length > 0) {
            this.events.emit('message', msgs[0]);
          }
        }).catch(e => this.emitError(e));
      });
    });
  }

  private ensureConnected(): void {
    if (this._status !== ProviderStatus.Connected || !this.imap) {
      throw new Error('Email provider is not connected');
    }
  }
}
