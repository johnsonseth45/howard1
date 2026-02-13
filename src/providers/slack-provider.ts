import { WebClient } from '@slack/web-api';
import { SocketModeClient } from '@slack/socket-mode';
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

export interface SlackProviderConfig extends ProviderConfig {
  botToken: string;
  appToken: string;
}

export class SlackProvider extends BaseProvider {
  readonly platform = Platform.Slack;
  private web: WebClient | null = null;
  private socket: SocketModeClient | null = null;
  private slackConfig: SlackProviderConfig;
  private botUserId: string = '';

  constructor(config: SlackProviderConfig) {
    super(config);
    this.slackConfig = config;
  }

  async connect(): Promise<void> {
    this.setStatus(ProviderStatus.Connecting);

    try {
      this.web = new WebClient(this.slackConfig.botToken);

      // Get bot user info
      const authResult = await this.web.auth.test();
      this.botUserId = authResult.user_id as string;

      // Set up Socket Mode for real-time events
      this.socket = new SocketModeClient({ appToken: this.slackConfig.appToken });

      this.socket.on('message', async ({ event, ack }) => {
        await ack();
        if (event.type === 'message' && !event.subtype) {
          const message = await this.convertSlackMessage(event);
          this.events.emit('message', message);
        }
      });

      await this.socket.start();
      this.setStatus(ProviderStatus.Connected);
    } catch (error) {
      this.emitError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.socket) {
      await this.socket.disconnect();
      this.socket = null;
    }
    this.web = null;
    this.setStatus(ProviderStatus.Disconnected);
  }

  async getConversations(limit = 20, _offset = 0): Promise<Conversation[]> {
    this.ensureConnected();

    const result = await this.web!.conversations.list({
      limit,
      types: 'public_channel,private_channel,im,mpim',
    });

    const conversations: Conversation[] = [];

    for (const channel of result.channels ?? []) {
      const members = await this.getChannelMembers(channel.id!);

      conversations.push({
        id: channel.id!,
        platform: Platform.Slack,
        title: channel.name ?? channel.id!,
        participants: members,
        lastMessageAt: new Date(Number(channel.updated ?? 0) * 1000),
        unreadCount: (channel as any).unread_count ?? 0,
        metadata: {
          isChannel: channel.is_channel,
          isIm: channel.is_im,
          isMpim: channel.is_mpim,
          topic: (channel as any).topic?.value,
        },
      });
    }

    return conversations.sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime());
  }

  async getMessages(query: MessageQuery): Promise<UnifiedMessage[]> {
    this.ensureConnected();

    if (!query.conversationId) {
      throw new Error('Slack requires a conversationId (channel ID) to fetch messages');
    }

    const historyParams = {
      channel: query.conversationId,
      limit: query.limit ?? 50,
      ...(query.before && { latest: String(query.before.getTime() / 1000) }),
      ...(query.after && { oldest: String(query.after.getTime() / 1000) }),
    };

    const result = await this.web!.conversations.history(historyParams);

    const messages: UnifiedMessage[] = [];
    for (const msg of result.messages ?? []) {
      messages.push(await this.convertSlackMessage(msg, query.conversationId));
    }

    return messages;
  }

  async sendMessage(options: SendMessageOptions): Promise<UnifiedMessage> {
    this.ensureConnected();

    const result = await this.web!.chat.postMessage({
      channel: options.conversationId,
      text: options.body,
      thread_ts: options.replyToId,
    });

    return {
      id: result.ts as string,
      platform: Platform.Slack,
      conversationId: options.conversationId,
      sender: {
        id: this.botUserId,
        name: 'Bot',
        handle: this.botUserId,
        platform: Platform.Slack,
      },
      recipients: [],
      body: options.body,
      attachments: [],
      timestamp: new Date(Number(result.ts) * 1000),
      isRead: true,
      isFromMe: true,
    };
  }

  async markAsRead(messageId: string): Promise<void> {
    // Slack marks messages as read by updating the read cursor
    // This requires the channel ID, which we'd need from context
    // For now, this is a no-op as Slack handles read state differently
  }

  private async convertSlackMessage(msg: any, channelId?: string): Promise<UnifiedMessage> {
    const userInfo = await this.getUserInfo(msg.user ?? msg.bot_id ?? 'unknown');

    return {
      id: msg.ts ?? uuid(),
      platform: Platform.Slack,
      conversationId: channelId ?? msg.channel ?? '',
      sender: userInfo,
      recipients: [],
      body: msg.text ?? '',
      attachments: (msg.files ?? []).map((f: any) => ({
        id: f.id ?? uuid(),
        filename: f.name ?? 'file',
        mimeType: f.mimetype ?? 'application/octet-stream',
        size: f.size ?? 0,
        url: f.url_private,
      })),
      timestamp: new Date(Number(msg.ts) * 1000),
      isRead: true,
      isFromMe: msg.user === this.botUserId,
      threadId: msg.thread_ts,
      replyToId: msg.thread_ts !== msg.ts ? msg.thread_ts : undefined,
      metadata: {
        reactions: msg.reactions,
        edited: msg.edited,
      },
    };
  }

  private async getUserInfo(userId: string): Promise<Contact> {
    try {
      const result = await this.web!.users.info({ user: userId });
      return {
        id: userId,
        name: result.user?.real_name ?? result.user?.name ?? userId,
        handle: result.user?.name ?? userId,
        platform: Platform.Slack,
        avatarUrl: result.user?.profile?.image_72,
      };
    } catch {
      return { id: userId, name: userId, handle: userId, platform: Platform.Slack };
    }
  }

  private async getChannelMembers(channelId: string): Promise<Contact[]> {
    try {
      const result = await this.web!.conversations.members({ channel: channelId, limit: 100 });
      const contacts: Contact[] = [];
      for (const memberId of result.members ?? []) {
        contacts.push(await this.getUserInfo(memberId));
      }
      return contacts;
    } catch {
      return [];
    }
  }

  private ensureConnected(): void {
    if (this._status !== ProviderStatus.Connected || !this.web) {
      throw new Error('Slack provider is not connected');
    }
  }
}
