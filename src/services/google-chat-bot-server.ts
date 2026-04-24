import express, { Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { ClaudeChatService, ClaudeChatConfig } from './claude-chat-service';

export interface GoogleChatBotConfig {
  claude: ClaudeChatConfig;
  port?: number;
  /** Google Chat project number for verifying incoming requests */
  googleProjectNumber?: string;
}

interface GoogleChatEvent {
  type: 'MESSAGE' | 'ADDED_TO_SPACE' | 'REMOVED_FROM_SPACE' | 'CARD_CLICKED';
  eventTime?: string;
  message?: {
    name: string;
    sender: { name: string; displayName: string; type: string };
    createTime: string;
    text: string;
    thread: { name: string };
    space: { name: string; type: string; displayName?: string };
    argumentText?: string;
  };
  space?: { name: string; type: string; displayName?: string };
  user?: { name: string; displayName: string; type: string };
}

export class GoogleChatBotServer {
  private app: express.Application;
  private claudeService: ClaudeChatService;
  private config: GoogleChatBotConfig;
  private authClient: OAuth2Client;
  private server: ReturnType<express.Application['listen']> | null = null;

  constructor(config: GoogleChatBotConfig) {
    this.config = config;
    this.claudeService = new ClaudeChatService(config.claude);
    this.authClient = new OAuth2Client();
    this.app = express();
    this.app.use(express.json());
    this.app.post('/', (req, res) => this.handleEvent(req, res));
    this.app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  }

  start(): Promise<void> {
    const port = this.config.port ?? 3000;
    return new Promise((resolve) => {
      this.server = this.app.listen(port, () => {
        console.log(`Google Chat bot server listening on port ${port}`);
        resolve();
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.server) {
        resolve();
        return;
      }
      this.server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }

  private async handleEvent(req: Request, res: Response): Promise<void> {
    try {
      if (this.config.googleProjectNumber) {
        const verified = await this.verifyRequest(req);
        if (!verified) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
      }

      const event: GoogleChatEvent = req.body;

      switch (event.type) {
        case 'ADDED_TO_SPACE':
          res.json({ text: this.buildWelcomeText(event) });
          return;

        case 'REMOVED_FROM_SPACE':
          res.status(200).send();
          return;

        case 'MESSAGE': {
          const reply = await this.handleMessage(event);
          res.json({ text: reply });
          return;
        }

        default:
          res.status(200).send();
      }
    } catch (err) {
      console.error('Error handling Google Chat event:', err);
      res.json({ text: 'Sorry, I ran into an error. Please try again.' });
    }
  }

  private async handleMessage(event: GoogleChatEvent): Promise<string> {
    const msg = event.message;
    if (!msg) return 'I received an empty message.';

    // Use argumentText (strips the @mention prefix) when available
    const userText = (msg.argumentText ?? msg.text).trim();
    const conversationId = msg.space.name;
    const senderName = msg.sender.displayName;

    // Built-in commands
    if (userText.toLowerCase() === '/clear') {
      this.claudeService.clearHistory(conversationId);
      return 'Conversation history cleared.';
    }

    if (userText.toLowerCase() === '/help') {
      return this.buildHelpText();
    }

    return this.claudeService.chat(conversationId, userText, senderName);
  }

  private buildWelcomeText(event: GoogleChatEvent): string {
    const spaceName = event.space?.displayName ?? event.space?.name ?? 'this space';
    const isDm = event.space?.type === 'DM';

    if (isDm) {
      return [
        "Hi! I'm Claude, your AI assistant. Ask me anything — questions, analysis,",
        'code help, writing, research, or just a conversation.',
        '\n\nUseful commands:\n• `/clear` — start a fresh conversation\n• `/help` — show this help',
      ].join(' ');
    }

    return [
      `Thanks for adding me to *${spaceName}*! I'm Claude, your AI assistant.`,
      'Mention me with @Claude followed by your question or task.',
      '\n\nUseful commands:\n• `@Claude /clear` — start a fresh conversation\n• `@Claude /help` — show help',
    ].join(' ');
  }

  private buildHelpText(): string {
    return [
      '*Claude — AI Assistant*\n\n',
      'I can help with:\n',
      '• Answering questions and research\n',
      '• Writing, editing, and summarizing\n',
      '• Code help and debugging\n',
      '• Analysis and brainstorming\n',
      '• Anything else you need!\n\n',
      '*Commands*\n',
      '• `/clear` — clear conversation history (start fresh)\n',
      '• `/help` — show this help message\n\n',
      'Just send me a message to get started.',
    ].join('');
  }

  private async verifyRequest(req: Request): Promise<boolean> {
    const authHeader = req.headers.authorization;
    if (!authHeader?.startsWith('Bearer ')) return false;

    const token = authHeader.slice(7);
    try {
      const ticket = await this.authClient.verifyIdToken({
        idToken: token,
        audience: this.config.googleProjectNumber!,
      });
      const payload = ticket.getPayload();
      return payload?.email === 'chat@system.gserviceaccount.com';
    } catch {
      return false;
    }
  }
}
