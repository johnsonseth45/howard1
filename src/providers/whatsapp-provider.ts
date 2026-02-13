import { Client, LocalAuth, Message as WAMessage } from 'whatsapp-web.js';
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

export interface WhatsAppProviderConfig extends ProviderConfig {
  /** Directory to store session data */
  sessionDataPath?: string;
  /** Callback for QR code display (for initial authentication) */
  onQrCode?: (qr: string) => void;
}

export class WhatsAppProvider extends BaseProvider {
  readonly platform = Platform.WhatsApp;
  private client: Client | null = null;
  private waConfig: WhatsAppProviderConfig;

  constructor(config: WhatsAppProviderConfig) {
    super(config);
    this.waConfig = config;
  }

  async connect(): Promise<void> {
    this.setStatus(ProviderStatus.Connecting);

    try {
      this.client = new Client({
        authStrategy: new LocalAuth({
          dataPath: this.waConfig.sessionDataPath ?? './data/whatsapp-session',
        }),
        puppeteer: {
          headless: true,
          args: ['--no-sandbox', '--disable-setuid-sandbox'],
        },
      });

      // Handle QR code for authentication
      this.client.on('qr', (qr) => {
        if (this.waConfig.onQrCode) {
          this.waConfig.onQrCode(qr);
        }
      });

      // Listen for incoming messages
      this.client.on('message', async (msg: WAMessage) => {
        const unified = await this.convertWhatsAppMessage(msg);
        this.events.emit('message', unified);
      });

      this.client.on('disconnected', (reason) => {
        this.setStatus(ProviderStatus.Disconnected);
        this.events.emit('disconnected', new Error(reason));
      });

      // Wait for client to be ready
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error('WhatsApp connection timed out')), 120000);
        this.client!.on('ready', () => {
          clearTimeout(timeout);
          resolve();
        });
        this.client!.on('auth_failure', (msg) => {
          clearTimeout(timeout);
          reject(new Error(`WhatsApp auth failed: ${msg}`));
        });
        this.client!.initialize();
      });

      this.setStatus(ProviderStatus.Connected);
    } catch (error) {
      this.emitError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      await this.client.destroy();
      this.client = null;
    }
    this.setStatus(ProviderStatus.Disconnected);
  }

  async getConversations(limit = 20, _offset = 0): Promise<Conversation[]> {
    this.ensureConnected();

    const chats = await this.client!.getChats();
    const conversations: Conversation[] = [];

    for (const chat of chats.slice(0, limit)) {
      const contact = await chat.getContact();

      conversations.push({
        id: chat.id._serialized,
        platform: Platform.WhatsApp,
        title: chat.name || contact.pushname || contact.number || chat.id._serialized,
        participants: [{
          id: contact.id._serialized,
          name: contact.pushname || contact.name || contact.number || 'Unknown',
          handle: contact.number || contact.id._serialized,
          platform: Platform.WhatsApp,
          avatarUrl: await contact.getProfilePicUrl() || undefined,
        }],
        lastMessageAt: new Date(chat.timestamp * 1000),
        unreadCount: chat.unreadCount,
        metadata: {
          isGroup: chat.isGroup,
          isMuted: chat.isMuted,
        },
      });
    }

    return conversations.sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
  }

  async getMessages(query: MessageQuery): Promise<UnifiedMessage[]> {
    this.ensureConnected();

    if (!query.conversationId) {
      throw new Error('WhatsApp requires a conversationId (chat ID) to fetch messages');
    }

    const chat = await this.client!.getChatById(query.conversationId);
    const messages = await chat.fetchMessages({ limit: query.limit ?? 50 });

    const unified: UnifiedMessage[] = [];
    for (const msg of messages) {
      const converted = await this.convertWhatsAppMessage(msg);

      // Apply filters
      if (query.after && converted.timestamp < query.after) continue;
      if (query.before && converted.timestamp > query.before) continue;
      if (query.searchText && !converted.body.toLowerCase().includes(query.searchText.toLowerCase())) continue;

      unified.push(converted);
    }

    return unified;
  }

  async sendMessage(options: SendMessageOptions): Promise<UnifiedMessage> {
    this.ensureConnected();

    const msg = await this.client!.sendMessage(options.conversationId, options.body);

    return this.convertWhatsAppMessage(msg);
  }

  async markAsRead(messageId: string): Promise<void> {
    // WhatsApp Web doesn't directly support marking individual messages as read
    // through whatsapp-web.js. The chat is marked as read when opened.
  }

  private async convertWhatsAppMessage(msg: WAMessage): Promise<UnifiedMessage> {
    const contact = await msg.getContact();
    const chat = await msg.getChat();
    const isFromMe = msg.fromMe;

    const sender: Contact = {
      id: contact.id._serialized,
      name: contact.pushname || contact.name || contact.number || 'Unknown',
      handle: contact.number || contact.id._serialized,
      platform: Platform.WhatsApp,
    };

    return {
      id: msg.id._serialized,
      platform: Platform.WhatsApp,
      conversationId: chat.id._serialized,
      sender,
      recipients: [],
      body: msg.body,
      attachments: msg.hasMedia ? [{
        id: uuid(),
        filename: 'media',
        mimeType: msg.type,
        size: 0,
      }] : [],
      timestamp: new Date(msg.timestamp * 1000),
      isRead: true,
      isFromMe,
      metadata: {
        hasMedia: msg.hasMedia,
        isForwarded: msg.isForwarded,
        isStarred: msg.isStarred,
      },
    };
  }

  private ensureConnected(): void {
    if (this._status !== ProviderStatus.Connected || !this.client) {
      throw new Error('WhatsApp provider is not connected');
    }
  }
}
