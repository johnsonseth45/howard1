import { EventEmitter } from 'eventemitter3';
import {
  Conversation,
  IMessagingProvider,
  MessageQuery,
  Platform,
  ProviderConfig,
  ProviderEvents,
  ProviderStatus,
  SendMessageOptions,
  UnifiedMessage,
} from '../types';

/**
 * Abstract base class for messaging providers.
 * Handles common event emission and status management.
 */
export abstract class BaseProvider implements IMessagingProvider {
  abstract readonly platform: Platform;

  protected _status: ProviderStatus = ProviderStatus.Disconnected;
  readonly events = new EventEmitter<ProviderEvents>();

  constructor(protected config: ProviderConfig) {}

  get status(): ProviderStatus {
    return this._status;
  }

  protected setStatus(status: ProviderStatus): void {
    this._status = status;
    if (status === ProviderStatus.Connected) {
      this.events.emit('connected');
    } else if (status === ProviderStatus.Disconnected) {
      this.events.emit('disconnected');
    }
  }

  protected emitError(error: Error): void {
    this._status = ProviderStatus.Error;
    this.events.emit('error', error);
  }

  abstract connect(): Promise<void>;
  abstract disconnect(): Promise<void>;
  abstract getConversations(limit?: number, offset?: number): Promise<Conversation[]>;
  abstract getMessages(query: MessageQuery): Promise<UnifiedMessage[]>;
  abstract sendMessage(options: SendMessageOptions): Promise<UnifiedMessage>;
  abstract markAsRead(messageId: string): Promise<void>;
}
