import { EventEmitter } from 'eventemitter3';
import { UnifiedInbox } from './unified-inbox';
import {
  Conversation,
  IMessagingProvider,
  MessageQuery,
  Platform,
  ProviderEvents,
  ProviderStatus,
  SendMessageOptions,
  UnifiedMessage,
  Contact,
} from '../types';

/** Creates a mock provider for testing */
function createMockProvider(
  platform: Platform,
  overrides: Partial<IMessagingProvider> = {}
): IMessagingProvider {
  const events = new EventEmitter<ProviderEvents>();
  let status = ProviderStatus.Disconnected;

  return {
    platform,
    get status() { return status; },
    events,
    connect: jest.fn(async () => {
      status = ProviderStatus.Connected;
      events.emit('connected');
    }),
    disconnect: jest.fn(async () => {
      status = ProviderStatus.Disconnected;
      events.emit('disconnected');
    }),
    getConversations: jest.fn(async () => []),
    getMessages: jest.fn(async () => []),
    sendMessage: jest.fn(async (opts: SendMessageOptions) => createMockMessage(platform, opts)),
    markAsRead: jest.fn(async () => {}),
    ...overrides,
  };
}

function createMockContact(platform: Platform): Contact {
  return {
    id: 'user-1',
    name: 'Test User',
    handle: 'test@example.com',
    platform,
  };
}

function createMockMessage(platform: Platform, opts?: Partial<SendMessageOptions>): UnifiedMessage {
  return {
    id: `msg-${Date.now()}`,
    platform,
    conversationId: opts?.conversationId ?? 'conv-1',
    sender: createMockContact(platform),
    recipients: [createMockContact(platform)],
    body: opts?.body ?? 'Hello, world!',
    attachments: [],
    timestamp: new Date(),
    isRead: false,
    isFromMe: false,
  };
}

function createMockConversation(platform: Platform, id: string, daysAgo: number): Conversation {
  const date = new Date();
  date.setDate(date.getDate() - daysAgo);

  return {
    id,
    platform,
    title: `Conversation ${id}`,
    participants: [createMockContact(platform)],
    lastMessageAt: date,
    unreadCount: 2,
  };
}

describe('UnifiedInbox', () => {
  let inbox: UnifiedInbox;

  beforeEach(() => {
    inbox = new UnifiedInbox();
  });

  describe('registerProvider', () => {
    it('should register a provider', () => {
      const provider = createMockProvider(Platform.Slack);
      inbox.registerProvider(provider);

      expect(inbox.getRegisteredPlatforms()).toEqual([Platform.Slack]);
    });

    it('should register multiple providers', () => {
      inbox.registerProvider(createMockProvider(Platform.Slack));
      inbox.registerProvider(createMockProvider(Platform.Email));

      expect(inbox.getRegisteredPlatforms()).toContain(Platform.Slack);
      expect(inbox.getRegisteredPlatforms()).toContain(Platform.Email);
    });

    it('should forward message events from providers', () => {
      const provider = createMockProvider(Platform.Slack);
      inbox.registerProvider(provider);

      const listener = jest.fn();
      inbox.events.on('message', listener);

      const msg = createMockMessage(Platform.Slack);
      provider.events.emit('message', msg);

      expect(listener).toHaveBeenCalledWith(msg);
    });

    it('should forward connected events', () => {
      const provider = createMockProvider(Platform.Email);
      inbox.registerProvider(provider);

      const listener = jest.fn();
      inbox.events.on('providerConnected', listener);

      provider.events.emit('connected');

      expect(listener).toHaveBeenCalledWith(Platform.Email);
    });

    it('should forward error events', () => {
      const provider = createMockProvider(Platform.WhatsApp);
      inbox.registerProvider(provider);

      const listener = jest.fn();
      inbox.events.on('providerError', listener);

      const error = new Error('Connection lost');
      provider.events.emit('error', error);

      expect(listener).toHaveBeenCalledWith(Platform.WhatsApp, error);
    });
  });

  describe('connectAll', () => {
    it('should connect all registered providers', async () => {
      const slack = createMockProvider(Platform.Slack);
      const email = createMockProvider(Platform.Email);
      inbox.registerProvider(slack);
      inbox.registerProvider(email);

      const results = await inbox.connectAll();

      expect(slack.connect).toHaveBeenCalled();
      expect(email.connect).toHaveBeenCalled();
      expect(results.get(Platform.Slack)).toBeNull();
      expect(results.get(Platform.Email)).toBeNull();
    });

    it('should capture errors from failing providers without blocking others', async () => {
      const failError = new Error('Auth failed');
      const slack = createMockProvider(Platform.Slack, {
        connect: jest.fn(async () => { throw failError; }),
      });
      const email = createMockProvider(Platform.Email);

      inbox.registerProvider(slack);
      inbox.registerProvider(email);

      const results = await inbox.connectAll();

      expect(results.get(Platform.Slack)).toEqual(failError);
      expect(results.get(Platform.Email)).toBeNull();
      expect(email.connect).toHaveBeenCalled();
    });
  });

  describe('disconnectAll', () => {
    it('should disconnect all providers', async () => {
      const slack = createMockProvider(Platform.Slack);
      const email = createMockProvider(Platform.Email);
      inbox.registerProvider(slack);
      inbox.registerProvider(email);

      await inbox.connectAll();
      await inbox.disconnectAll();

      expect(slack.disconnect).toHaveBeenCalled();
      expect(email.disconnect).toHaveBeenCalled();
    });
  });

  describe('getAllConversations', () => {
    it('should merge and sort conversations from all connected providers', async () => {
      const slackConvos = [createMockConversation(Platform.Slack, 'slack-1', 0)];
      const emailConvos = [createMockConversation(Platform.Email, 'email-1', 2)];
      const waConvos = [createMockConversation(Platform.WhatsApp, 'wa-1', 1)];

      const slack = createMockProvider(Platform.Slack, {
        getConversations: jest.fn(async () => slackConvos),
      });
      const email = createMockProvider(Platform.Email, {
        getConversations: jest.fn(async () => emailConvos),
      });
      const wa = createMockProvider(Platform.WhatsApp, {
        getConversations: jest.fn(async () => waConvos),
      });

      inbox.registerProvider(slack);
      inbox.registerProvider(email);
      inbox.registerProvider(wa);

      await inbox.connectAll();
      const conversations = await inbox.getAllConversations();

      expect(conversations).toHaveLength(3);
      // Should be sorted by most recent first
      expect(conversations[0].id).toBe('slack-1');
      expect(conversations[1].id).toBe('wa-1');
      expect(conversations[2].id).toBe('email-1');
    });

    it('should skip providers that are not connected', async () => {
      const connected = createMockProvider(Platform.Slack, {
        getConversations: jest.fn(async () => [createMockConversation(Platform.Slack, 's1', 0)]),
      });
      const disconnected = createMockProvider(Platform.Email);

      inbox.registerProvider(connected);
      inbox.registerProvider(disconnected);

      // Only connect slack
      await inbox.connect(Platform.Slack);

      const convos = await inbox.getAllConversations();
      expect(convos).toHaveLength(1);
      expect(convos[0].platform).toBe(Platform.Slack);
    });
  });

  describe('getAllMessages', () => {
    it('should merge messages from all connected providers sorted by time', async () => {
      const now = new Date();
      const oneHourAgo = new Date(now.getTime() - 3600000);
      const twoHoursAgo = new Date(now.getTime() - 7200000);

      const slack = createMockProvider(Platform.Slack, {
        getMessages: jest.fn(async () => [
          { ...createMockMessage(Platform.Slack), id: 'slack-msg', timestamp: oneHourAgo },
        ]),
      });

      const email = createMockProvider(Platform.Email, {
        getMessages: jest.fn(async () => [
          { ...createMockMessage(Platform.Email), id: 'email-msg', timestamp: now },
          { ...createMockMessage(Platform.Email), id: 'email-msg-2', timestamp: twoHoursAgo },
        ]),
      });

      inbox.registerProvider(slack);
      inbox.registerProvider(email);
      await inbox.connectAll();

      const messages = await inbox.getAllMessages();

      expect(messages).toHaveLength(3);
      expect(messages[0].id).toBe('email-msg');     // most recent
      expect(messages[1].id).toBe('slack-msg');      // middle
      expect(messages[2].id).toBe('email-msg-2');    // oldest
    });
  });

  describe('sendMessage', () => {
    it('should route messages to the correct provider', async () => {
      const slack = createMockProvider(Platform.Slack);
      const email = createMockProvider(Platform.Email);
      inbox.registerProvider(slack);
      inbox.registerProvider(email);
      await inbox.connectAll();

      await inbox.sendMessage(Platform.Slack, {
        conversationId: 'C12345',
        body: 'Hello Slack!',
      });

      expect(slack.sendMessage).toHaveBeenCalledWith({
        conversationId: 'C12345',
        body: 'Hello Slack!',
      });
      expect(email.sendMessage).not.toHaveBeenCalled();
    });

    it('should throw when sending to an unregistered platform', async () => {
      await expect(
        inbox.sendMessage(Platform.Slack, { conversationId: 'x', body: 'y' })
      ).rejects.toThrow('No provider registered for platform: slack');
    });
  });

  describe('markAsRead', () => {
    it('should route to the correct provider', async () => {
      const email = createMockProvider(Platform.Email);
      inbox.registerProvider(email);
      await inbox.connectAll();

      await inbox.markAsRead(Platform.Email, 'msg-123');
      expect(email.markAsRead).toHaveBeenCalledWith('msg-123');
    });
  });

  describe('getStatus', () => {
    it('should return status of all providers', async () => {
      const slack = createMockProvider(Platform.Slack);
      const email = createMockProvider(Platform.Email);
      inbox.registerProvider(slack);
      inbox.registerProvider(email);

      let status = inbox.getStatus();
      expect(status.get(Platform.Slack)).toBe(ProviderStatus.Disconnected);
      expect(status.get(Platform.Email)).toBe(ProviderStatus.Disconnected);

      await inbox.connectAll();

      status = inbox.getStatus();
      expect(status.get(Platform.Slack)).toBe(ProviderStatus.Connected);
      expect(status.get(Platform.Email)).toBe(ProviderStatus.Connected);
    });
  });

  describe('getConnectedPlatforms', () => {
    it('should return only connected platforms', async () => {
      const slack = createMockProvider(Platform.Slack);
      const email = createMockProvider(Platform.Email);
      inbox.registerProvider(slack);
      inbox.registerProvider(email);

      await inbox.connect(Platform.Slack);

      const connected = inbox.getConnectedPlatforms();
      expect(connected).toEqual([Platform.Slack]);
    });
  });
});
