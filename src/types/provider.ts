import { EventEmitter } from 'eventemitter3';
import {
  Conversation,
  MessageQuery,
  Platform,
  SendMessageOptions,
  UnifiedMessage,
} from './message';

export interface ProviderConfig {
  enabled: boolean;
  [key: string]: unknown;
}

export interface ProviderEvents {
  message: (message: UnifiedMessage) => void;
  connected: () => void;
  disconnected: (error?: Error) => void;
  error: (error: Error) => void;
}

export enum ProviderStatus {
  Disconnected = 'disconnected',
  Connecting = 'connecting',
  Connected = 'connected',
  Error = 'error',
}

/**
 * Base interface that every messaging provider must implement.
 * Provides a unified contract for connecting, fetching, and sending
 * messages regardless of the underlying platform.
 */
export interface IMessagingProvider {
  readonly platform: Platform;
  readonly status: ProviderStatus;
  readonly events: EventEmitter<ProviderEvents>;

  /** Establish connection to the messaging service */
  connect(): Promise<void>;

  /** Gracefully disconnect */
  disconnect(): Promise<void>;

  /** List conversations (channels, threads, inboxes) */
  getConversations(limit?: number, offset?: number): Promise<Conversation[]>;

  /** Fetch messages matching the given query */
  getMessages(query: MessageQuery): Promise<UnifiedMessage[]>;

  /** Send a message */
  sendMessage(options: SendMessageOptions): Promise<UnifiedMessage>;

  /** Mark a message as read */
  markAsRead(messageId: string): Promise<void>;
}
