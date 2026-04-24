import * as dotenv from 'dotenv';
import { Platform } from './types';
import { EmailProviderConfig } from './providers/email-provider';
import { SlackProviderConfig } from './providers/slack-provider';
import { GoogleChatProviderConfig } from './providers/google-chat-provider';
import { IMessageProviderConfig } from './providers/imessage-provider';
import { WhatsAppProviderConfig } from './providers/whatsapp-provider';
import { ClaudeChatConfig } from './services/claude-chat-service';

dotenv.config();

export interface ClaudeBotConfig {
  claude: ClaudeChatConfig;
  port: number;
  googleProjectNumber?: string;
}

export interface AppConfig {
  email?: EmailProviderConfig;
  slack?: SlackProviderConfig;
  googleChat?: GoogleChatProviderConfig;
  imessage?: IMessageProviderConfig;
  whatsapp?: WhatsAppProviderConfig;
  claudeBot?: ClaudeBotConfig;
}

/** Build configuration from environment variables */
export function loadConfig(): AppConfig {
  const config: AppConfig = {};

  // Email
  if (process.env.EMAIL_USER && process.env.EMAIL_PASSWORD) {
    config.email = {
      enabled: true,
      imapHost: process.env.EMAIL_IMAP_HOST ?? 'imap.gmail.com',
      imapPort: Number(process.env.EMAIL_IMAP_PORT) || 993,
      smtpHost: process.env.EMAIL_SMTP_HOST ?? 'smtp.gmail.com',
      smtpPort: Number(process.env.EMAIL_SMTP_PORT) || 587,
      user: process.env.EMAIL_USER,
      password: process.env.EMAIL_PASSWORD,
      tls: process.env.EMAIL_TLS !== 'false',
    };
  }

  // Slack
  if (process.env.SLACK_BOT_TOKEN && process.env.SLACK_APP_TOKEN) {
    config.slack = {
      enabled: true,
      botToken: process.env.SLACK_BOT_TOKEN,
      appToken: process.env.SLACK_APP_TOKEN,
    };
  }

  // Google Chat
  if (process.env.GOOGLE_CHAT_CREDENTIALS_PATH) {
    config.googleChat = {
      enabled: true,
      credentialsPath: process.env.GOOGLE_CHAT_CREDENTIALS_PATH,
      subject: process.env.GOOGLE_CHAT_SUBJECT,
    };
  }

  // iMessage (macOS only)
  if (process.platform === 'darwin') {
    config.imessage = {
      enabled: process.env.IMESSAGE_ENABLED !== 'false',
      dbPath: process.env.IMESSAGE_DB_PATH,
    };
  }

  // WhatsApp
  if (process.env.WHATSAPP_ENABLED !== 'false') {
    config.whatsapp = {
      enabled: true,
      sessionDataPath: process.env.WHATSAPP_SESSION_DATA_PATH,
    };
  }

  // Claude bot for Google Chat
  if (process.env.ANTHROPIC_API_KEY) {
    config.claudeBot = {
      claude: {
        apiKey: process.env.ANTHROPIC_API_KEY,
        model: process.env.CLAUDE_MODEL ?? 'claude-opus-4-7',
        maxTokens: Number(process.env.CLAUDE_MAX_TOKENS) || 1024,
        systemPrompt: process.env.CLAUDE_SYSTEM_PROMPT,
        maxHistoryLength: Number(process.env.CLAUDE_MAX_HISTORY) || 40,
      },
      port: Number(process.env.BOT_PORT) || 3000,
      googleProjectNumber: process.env.GOOGLE_CHAT_PROJECT_NUMBER,
    };
  }

  return config;
}

/** Get the list of platforms that have configuration present */
export function getConfiguredPlatforms(config: AppConfig): Platform[] {
  const platforms: Platform[] = [];
  if (config.email?.enabled) platforms.push(Platform.Email);
  if (config.slack?.enabled) platforms.push(Platform.Slack);
  if (config.googleChat?.enabled) platforms.push(Platform.GoogleChat);
  if (config.imessage?.enabled) platforms.push(Platform.IMessage);
  if (config.whatsapp?.enabled) platforms.push(Platform.WhatsApp);
  return platforms;
}
