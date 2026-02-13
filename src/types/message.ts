/**
 * Unified message types that normalize messages across all providers
 * into a single consistent format.
 */

export enum Platform {
  Email = 'email',
  Slack = 'slack',
  GoogleChat = 'google_chat',
  IMessage = 'imessage',
  WhatsApp = 'whatsapp',
}

export interface Attachment {
  id: string;
  filename: string;
  mimeType: string;
  size: number;
  url?: string;
  /** Raw content as a Buffer, available when downloaded */
  content?: Buffer;
}

export interface Contact {
  id: string;
  name: string;
  handle: string; // email address, phone number, slack user id, etc.
  platform: Platform;
  avatarUrl?: string;
}

export interface Conversation {
  id: string;
  platform: Platform;
  title?: string;
  participants: Contact[];
  lastMessageAt: Date;
  unreadCount: number;
  /** Platform-specific metadata */
  metadata?: Record<string, unknown>;
}

export interface UnifiedMessage {
  id: string;
  platform: Platform;
  conversationId: string;
  sender: Contact;
  recipients: Contact[];
  subject?: string; // Primarily for email
  body: string;
  htmlBody?: string;
  attachments: Attachment[];
  timestamp: Date;
  isRead: boolean;
  isFromMe: boolean;
  replyToId?: string;
  threadId?: string;
  /** Platform-specific metadata (e.g., Slack reaction counts, email headers) */
  metadata?: Record<string, unknown>;
}

export interface SendMessageOptions {
  conversationId: string;
  body: string;
  htmlBody?: string;
  attachments?: Attachment[];
  replyToId?: string;
  subject?: string;
}

export interface MessageQuery {
  conversationId?: string;
  limit?: number;
  before?: Date;
  after?: Date;
  unreadOnly?: boolean;
  searchText?: string;
}
