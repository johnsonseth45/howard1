import { google, chat_v1 } from 'googleapis';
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

export interface GoogleChatProviderConfig extends ProviderConfig {
  credentialsPath: string;
  /** Service account subject (user to impersonate) */
  subject?: string;
}

export class GoogleChatProvider extends BaseProvider {
  readonly platform = Platform.GoogleChat;
  private chat: chat_v1.Chat | null = null;
  private gchatConfig: GoogleChatProviderConfig;
  private currentUser: string = '';

  constructor(config: GoogleChatProviderConfig) {
    super(config);
    this.gchatConfig = config;
  }

  async connect(): Promise<void> {
    this.setStatus(ProviderStatus.Connecting);

    try {
      const auth = new google.auth.GoogleAuth({
        keyFile: this.gchatConfig.credentialsPath,
        scopes: [
          'https://www.googleapis.com/auth/chat.spaces',
          'https://www.googleapis.com/auth/chat.messages',
          'https://www.googleapis.com/auth/chat.memberships',
        ],
        clientOptions: this.gchatConfig.subject
          ? { subject: this.gchatConfig.subject }
          : undefined,
      });

      this.chat = google.chat({ version: 'v1', auth });

      // Verify connection by listing spaces
      await this.chat.spaces.list({ pageSize: 1 });

      this.setStatus(ProviderStatus.Connected);
    } catch (error) {
      this.emitError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    this.chat = null;
    this.setStatus(ProviderStatus.Disconnected);
  }

  async getConversations(limit = 20, _offset = 0): Promise<Conversation[]> {
    this.ensureConnected();

    const result = await this.chat!.spaces.list({ pageSize: limit });
    const conversations: Conversation[] = [];

    for (const space of result.data.spaces ?? []) {
      const members = await this.getSpaceMembers(space.name!);

      conversations.push({
        id: space.name!,
        platform: Platform.GoogleChat,
        title: space.displayName ?? space.name!,
        participants: members,
        lastMessageAt: new Date(), // Google Chat API doesn't expose this directly
        unreadCount: 0,
        metadata: {
          spaceType: space.type,
          threaded: space.threaded,
        },
      });
    }

    return conversations;
  }

  async getMessages(query: MessageQuery): Promise<UnifiedMessage[]> {
    this.ensureConnected();

    if (!query.conversationId) {
      throw new Error('Google Chat requires a conversationId (space name) to fetch messages');
    }

    const params: chat_v1.Params$Resource$Spaces$Messages$List = {
      parent: query.conversationId,
      pageSize: query.limit ?? 50,
    };

    if (query.searchText) {
      params.filter = `text = "${query.searchText}"`;
    }

    const result = await this.chat!.spaces.messages.list(params);

    return (result.data.messages ?? []).map(msg => this.convertGoogleChatMessage(msg, query.conversationId!));
  }

  async sendMessage(options: SendMessageOptions): Promise<UnifiedMessage> {
    this.ensureConnected();

    const params: chat_v1.Params$Resource$Spaces$Messages$Create = {
      parent: options.conversationId,
      requestBody: {
        text: options.body,
      },
    };

    if (options.replyToId) {
      params.requestBody!.thread = {
        name: options.replyToId,
      };
    }

    const result = await this.chat!.spaces.messages.create(params);

    return this.convertGoogleChatMessage(result.data, options.conversationId);
  }

  async markAsRead(_messageId: string): Promise<void> {
    // Google Chat doesn't have a direct "mark as read" API for bots
  }

  private convertGoogleChatMessage(msg: chat_v1.Schema$Message, spaceId: string): UnifiedMessage {
    const senderName = msg.sender?.displayName ?? 'Unknown';
    const senderHandle = msg.sender?.name ?? 'unknown';

    return {
      id: msg.name ?? uuid(),
      platform: Platform.GoogleChat,
      conversationId: spaceId,
      sender: {
        id: senderHandle,
        name: senderName,
        handle: senderHandle,
        platform: Platform.GoogleChat,
        avatarUrl: (msg.sender as any)?.avatarUrl ?? undefined,
      },
      recipients: [],
      body: msg.text ?? '',
      attachments: (msg.attachment ?? []).map(att => ({
        id: att.name ?? uuid(),
        filename: att.contentName ?? 'attachment',
        mimeType: att.contentType ?? 'application/octet-stream',
        size: 0,
        url: att.downloadUri ?? undefined,
      })),
      timestamp: msg.createTime ? new Date(msg.createTime) : new Date(),
      isRead: true,
      isFromMe: msg.sender?.name === this.currentUser,
      threadId: msg.thread?.name ?? undefined,
      metadata: {
        spaceName: msg.space?.name,
        annotations: msg.annotations,
      },
    };
  }

  private async getSpaceMembers(spaceName: string): Promise<Contact[]> {
    try {
      const result = await this.chat!.spaces.members.list({ parent: spaceName, pageSize: 100 });
      return (result.data.memberships ?? []).map(m => ({
        id: m.member?.name ?? uuid(),
        name: m.member?.displayName ?? 'Unknown',
        handle: m.member?.name ?? 'unknown',
        platform: Platform.GoogleChat,
      }));
    } catch {
      return [];
    }
  }

  private ensureConnected(): void {
    if (this._status !== ProviderStatus.Connected || !this.chat) {
      throw new Error('Google Chat provider is not connected');
    }
  }
}
