#!/usr/bin/env node

export { UnifiedInbox } from './services/unified-inbox';
export { ClaudeChatService, GoogleChatBotServer } from './services';
export type { ClaudeChatConfig, GoogleChatBotConfig } from './services';
export {
  EmailProvider,
  SlackProvider,
  GoogleChatProvider,
  IMessageProvider,
  WhatsAppProvider,
} from './providers';
export * from './types';
export { loadConfig, getConfiguredPlatforms } from './config';

import { buildCli } from './cli';

// Run CLI when executed directly
if (require.main === module) {
  const program = buildCli();
  program.parseAsync(process.argv).catch((err) => {
    console.error('Fatal error:', err.message);
    process.exit(1);
  });
}
