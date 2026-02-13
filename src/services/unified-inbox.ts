import { EventEmitter } from 'eventemitter3';
import {
  Conversation,
  IMessagingProvider,
  MessageQuery,
  Platform,
  ProviderStatus,
  SendMessageOptions,
  UnifiedMessage,
} from '../types';

interface UnifiedInboxEvents {
  message: (message: UnifiedMessage) => void;
  providerConnected: (platform: Platform) => void;
  providerDisconnected: (platform: Platform, error?: Error) => void;
  providerError: (platform: Platform, error: Error) => void;
}

/**
 * The core orchestration service. Aggregates all messaging providers
 * into a single unified inbox, normalizing conversations and messages
 * across platforms.
 */
export class UnifiedInbox {
  private providers = new Map<Platform, IMessagingProvider>();
  readonly events = new EventEmitter<UnifiedInboxEvents>();

  /** Register a messaging provider */
  registerProvider(provider: IMessagingProvider): void {
    this.providers.set(provider.platform, provider);

    // Forward provider events to unified events
    provider.events.on('message', (msg) => {
      this.events.emit('message', msg);
    });

    provider.events.on('connected', () => {
      this.events.emit('providerConnected', provider.platform);
    });

    provider.events.on('disconnected', (error) => {
      this.events.emit('providerDisconnected', provider.platform, error);
    });

    provider.events.on('error', (error) => {
      this.events.emit('providerError', provider.platform, error);
    });
  }

  /** Connect all registered providers */
  async connectAll(): Promise<Map<Platform, Error | null>> {
    const results = new Map<Platform, Error | null>();

    const promises = Array.from(this.providers.entries()).map(
      async ([platform, provider]) => {
        try {
          await provider.connect();
          results.set(platform, null);
        } catch (error) {
          results.set(platform, error instanceof Error ? error : new Error(String(error)));
        }
      }
    );

    await Promise.allSettled(promises);
    return results;
  }

  /** Connect a specific provider */
  async connect(platform: Platform): Promise<void> {
    const provider = this.getProvider(platform);
    await provider.connect();
  }

  /** Disconnect all providers */
  async disconnectAll(): Promise<void> {
    const promises = Array.from(this.providers.values()).map(p => p.disconnect());
    await Promise.allSettled(promises);
  }

  /** Disconnect a specific provider */
  async disconnect(platform: Platform): Promise<void> {
    const provider = this.getProvider(platform);
    await provider.disconnect();
  }

  /**
   * Get all conversations across all connected providers,
   * sorted by most recent message.
   */
  async getAllConversations(limit = 50): Promise<Conversation[]> {
    const allConversations: Conversation[] = [];

    const promises = Array.from(this.providers.entries())
      .filter(([, p]) => p.status === ProviderStatus.Connected)
      .map(async ([, provider]) => {
        try {
          const convos = await provider.getConversations(limit);
          allConversations.push(...convos);
        } catch {
          // Skip failed providers
        }
      });

    await Promise.allSettled(promises);

    return allConversations.sort(
      (a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime()
    );
  }

  /** Get conversations for a specific platform */
  async getConversations(platform: Platform, limit = 50): Promise<Conversation[]> {
    const provider = this.getProvider(platform);
    return provider.getConversations(limit);
  }

  /**
   * Get messages across all connected providers, merged and
   * sorted chronologically.
   */
  async getAllMessages(query: MessageQuery = {}): Promise<UnifiedMessage[]> {
    const allMessages: UnifiedMessage[] = [];

    const promises = Array.from(this.providers.entries())
      .filter(([, p]) => p.status === ProviderStatus.Connected)
      .map(async ([, provider]) => {
        try {
          const msgs = await provider.getMessages(query);
          allMessages.push(...msgs);
        } catch {
          // Skip failed providers
        }
      });

    await Promise.allSettled(promises);

    return allMessages.sort(
      (a, b) => b.timestamp.getTime() - a.timestamp.getTime()
    );
  }

  /** Get messages for a specific platform */
  async getMessages(platform: Platform, query: MessageQuery): Promise<UnifiedMessage[]> {
    const provider = this.getProvider(platform);
    return provider.getMessages(query);
  }

  /** Send a message through the specified platform */
  async sendMessage(platform: Platform, options: SendMessageOptions): Promise<UnifiedMessage> {
    const provider = this.getProvider(platform);
    return provider.sendMessage(options);
  }

  /** Mark a message as read on the appropriate platform */
  async markAsRead(platform: Platform, messageId: string): Promise<void> {
    const provider = this.getProvider(platform);
    await provider.markAsRead(messageId);
  }

  /** Get status of all registered providers */
  getStatus(): Map<Platform, ProviderStatus> {
    const status = new Map<Platform, ProviderStatus>();
    for (const [platform, provider] of this.providers) {
      status.set(platform, provider.status);
    }
    return status;
  }

  /** Get a list of all registered platforms */
  getRegisteredPlatforms(): Platform[] {
    return Array.from(this.providers.keys());
  }

  /** Get a list of all connected platforms */
  getConnectedPlatforms(): Platform[] {
    return Array.from(this.providers.entries())
      .filter(([, p]) => p.status === ProviderStatus.Connected)
      .map(([platform]) => platform);
  }

  private getProvider(platform: Platform): IMessagingProvider {
    const provider = this.providers.get(platform);
    if (!provider) {
      throw new Error(`No provider registered for platform: ${platform}`);
    }
    return provider;
  }
}
