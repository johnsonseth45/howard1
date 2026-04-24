import Anthropic from '@anthropic-ai/sdk';

export interface ClaudeChatConfig {
  apiKey: string;
  model?: string;
  maxTokens?: number;
  systemPrompt?: string;
  /** Max messages to retain per conversation before pruning oldest */
  maxHistoryLength?: number;
}

interface ConversationMessage {
  role: 'user' | 'assistant';
  content: string;
}

export class ClaudeChatService {
  private client: Anthropic;
  private model: string;
  private maxTokens: number;
  private systemPrompt: string;
  private maxHistoryLength: number;
  private conversationHistory: Map<string, ConversationMessage[]> = new Map();

  constructor(config: ClaudeChatConfig) {
    this.client = new Anthropic({ apiKey: config.apiKey });
    this.model = config.model ?? 'claude-opus-4-7';
    this.maxTokens = config.maxTokens ?? 1024;
    this.systemPrompt = config.systemPrompt ?? [
      'You are Claude, an AI assistant integrated into Howard\'s Google Chat.',
      'You help team members with questions, tasks, analysis, writing, code, and anything else they need.',
      'Be concise and practical. Format responses clearly for a chat interface.',
      'When helping with code or technical work, provide working examples.',
    ].join(' ');
    this.maxHistoryLength = config.maxHistoryLength ?? 40;
  }

  async chat(conversationId: string, userMessage: string, senderName?: string): Promise<string> {
    const history = this.getHistory(conversationId);

    const userContent = senderName
      ? `[${senderName}]: ${userMessage}`
      : userMessage;

    history.push({ role: 'user', content: userContent });

    const response = await this.client.messages.create({
      model: this.model,
      max_tokens: this.maxTokens,
      system: this.systemPrompt,
      messages: history,
    });

    const assistantText = response.content
      .filter(block => block.type === 'text')
      .map(block => (block as { type: 'text'; text: string }).text)
      .join('');

    history.push({ role: 'assistant', content: assistantText });
    this.trimHistory(conversationId);

    return assistantText;
  }

  clearHistory(conversationId: string): void {
    this.conversationHistory.delete(conversationId);
  }

  clearAllHistory(): void {
    this.conversationHistory.clear();
  }

  getHistoryLength(conversationId: string): number {
    return this.conversationHistory.get(conversationId)?.length ?? 0;
  }

  private getHistory(conversationId: string): ConversationMessage[] {
    if (!this.conversationHistory.has(conversationId)) {
      this.conversationHistory.set(conversationId, []);
    }
    return this.conversationHistory.get(conversationId)!;
  }

  private trimHistory(conversationId: string): void {
    const history = this.conversationHistory.get(conversationId);
    if (history && history.length > this.maxHistoryLength) {
      history.splice(0, history.length - this.maxHistoryLength);
    }
  }
}
