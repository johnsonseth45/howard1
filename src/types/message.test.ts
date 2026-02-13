import { Platform, UnifiedMessage, Conversation, Contact, Attachment } from './message';

describe('Message types', () => {
  describe('Platform enum', () => {
    it('should have all expected platforms', () => {
      expect(Platform.Email).toBe('email');
      expect(Platform.Slack).toBe('slack');
      expect(Platform.GoogleChat).toBe('google_chat');
      expect(Platform.IMessage).toBe('imessage');
      expect(Platform.WhatsApp).toBe('whatsapp');
    });

    it('should have exactly 5 platforms', () => {
      expect(Object.values(Platform)).toHaveLength(5);
    });
  });

  describe('UnifiedMessage structure', () => {
    it('should accept a fully populated message', () => {
      const msg: UnifiedMessage = {
        id: 'msg-1',
        platform: Platform.Email,
        conversationId: 'conv-1',
        sender: {
          id: 'user-1',
          name: 'Alice',
          handle: 'alice@example.com',
          platform: Platform.Email,
        },
        recipients: [{
          id: 'user-2',
          name: 'Bob',
          handle: 'bob@example.com',
          platform: Platform.Email,
        }],
        subject: 'Test Subject',
        body: 'Hello, world!',
        htmlBody: '<p>Hello, world!</p>',
        attachments: [{
          id: 'att-1',
          filename: 'doc.pdf',
          mimeType: 'application/pdf',
          size: 1024,
        }],
        timestamp: new Date('2025-01-01T00:00:00Z'),
        isRead: false,
        isFromMe: false,
        replyToId: 'msg-0',
        threadId: 'thread-1',
        metadata: { importance: 'high' },
      };

      expect(msg.id).toBe('msg-1');
      expect(msg.platform).toBe(Platform.Email);
      expect(msg.sender.name).toBe('Alice');
      expect(msg.recipients).toHaveLength(1);
      expect(msg.attachments).toHaveLength(1);
      expect(msg.subject).toBe('Test Subject');
    });

    it('should accept a minimal message', () => {
      const msg: UnifiedMessage = {
        id: 'msg-2',
        platform: Platform.Slack,
        conversationId: 'C12345',
        sender: { id: 'u1', name: 'Bot', handle: 'bot', platform: Platform.Slack },
        recipients: [],
        body: 'Simple message',
        attachments: [],
        timestamp: new Date(),
        isRead: true,
        isFromMe: true,
      };

      expect(msg.subject).toBeUndefined();
      expect(msg.htmlBody).toBeUndefined();
      expect(msg.replyToId).toBeUndefined();
    });
  });

  describe('Conversation structure', () => {
    it('should accept a conversation with multiple participants', () => {
      const convo: Conversation = {
        id: 'conv-1',
        platform: Platform.WhatsApp,
        title: 'Group Chat',
        participants: [
          { id: 'u1', name: 'Alice', handle: '+1234567890', platform: Platform.WhatsApp },
          { id: 'u2', name: 'Bob', handle: '+0987654321', platform: Platform.WhatsApp },
        ],
        lastMessageAt: new Date(),
        unreadCount: 5,
      };

      expect(convo.participants).toHaveLength(2);
      expect(convo.unreadCount).toBe(5);
    });
  });

  describe('Contact structure', () => {
    it('should accept a contact with avatar', () => {
      const contact: Contact = {
        id: 'u1',
        name: 'Alice',
        handle: 'alice@example.com',
        platform: Platform.GoogleChat,
        avatarUrl: 'https://example.com/avatar.png',
      };

      expect(contact.avatarUrl).toBeDefined();
    });
  });

  describe('Attachment structure', () => {
    it('should accept an attachment with content', () => {
      const att: Attachment = {
        id: 'att-1',
        filename: 'image.png',
        mimeType: 'image/png',
        size: 2048,
        url: 'https://example.com/image.png',
        content: Buffer.from('fake-image-data'),
      };

      expect(att.content).toBeDefined();
      expect(att.url).toBeDefined();
    });
  });
});
