import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { UnifiedInbox } from './services/unified-inbox';
import { GoogleChatBotServer } from './services/google-chat-bot-server';
import { loadConfig, getConfiguredPlatforms } from './config';
import {
  EmailProvider,
  SlackProvider,
  GoogleChatProvider,
  IMessageProvider,
  WhatsAppProvider,
} from './providers';
import { Platform, ProviderStatus, UnifiedMessage, Conversation } from './types';

dayjs.extend(relativeTime);

const PLATFORM_COLORS: Record<Platform, (text: string) => string> = {
  [Platform.Email]: chalk.blue,
  [Platform.Slack]: chalk.magenta,
  [Platform.GoogleChat]: chalk.green,
  [Platform.IMessage]: chalk.cyan,
  [Platform.WhatsApp]: chalk.hex('#25D366'),
};

const PLATFORM_LABELS: Record<Platform, string> = {
  [Platform.Email]: 'Email',
  [Platform.Slack]: 'Slack',
  [Platform.GoogleChat]: 'Google Chat',
  [Platform.IMessage]: 'iMessage',
  [Platform.WhatsApp]: 'WhatsApp',
};

function createInbox(): UnifiedInbox {
  const config = loadConfig();
  const inbox = new UnifiedInbox();

  if (config.email?.enabled) inbox.registerProvider(new EmailProvider(config.email));
  if (config.slack?.enabled) inbox.registerProvider(new SlackProvider(config.slack));
  if (config.googleChat?.enabled) inbox.registerProvider(new GoogleChatProvider(config.googleChat));
  if (config.imessage?.enabled) inbox.registerProvider(new IMessageProvider(config.imessage));
  if (config.whatsapp?.enabled) inbox.registerProvider(new WhatsAppProvider(config.whatsapp));

  return inbox;
}

function formatPlatformTag(platform: Platform): string {
  const color = PLATFORM_COLORS[platform];
  const label = PLATFORM_LABELS[platform];
  return color(`[${label}]`);
}

function formatMessage(msg: UnifiedMessage): string {
  const time = dayjs(msg.timestamp).fromNow();
  const tag = formatPlatformTag(msg.platform);
  const sender = msg.isFromMe ? chalk.dim('You') : chalk.bold(msg.sender.name);
  const subject = msg.subject ? chalk.yellow(` — ${msg.subject}`) : '';
  const readIndicator = msg.isRead ? '' : chalk.red(' ●');

  const body = msg.body.length > 120
    ? msg.body.substring(0, 120) + '...'
    : msg.body;

  return `${tag} ${sender}${subject}${readIndicator}  ${chalk.dim(time)}\n  ${body}`;
}

function formatConversation(convo: Conversation): string {
  const tag = formatPlatformTag(convo.platform);
  const time = dayjs(convo.lastMessageAt).fromNow();
  const title = chalk.bold(convo.title ?? 'Untitled');
  const unread = convo.unreadCount > 0
    ? chalk.red(` (${convo.unreadCount} unread)`)
    : '';
  const participants = convo.participants.map(p => p.name).join(', ');

  return `${tag} ${title}${unread}  ${chalk.dim(time)}\n  ${chalk.dim(participants)}`;
}

export function buildCli(): Command {
  const program = new Command();

  program
    .name('unified-msg')
    .description('Unified messaging platform — Email, Slack, Google Chat, iMessage, WhatsApp in one place')
    .version('1.0.0');

  // --- status ---
  program
    .command('status')
    .description('Show connection status of all providers')
    .action(async () => {
      const inbox = createInbox();
      const config = loadConfig();
      const configured = getConfiguredPlatforms(config);

      console.log(chalk.bold('\nUnified Messaging — Provider Status\n'));

      if (configured.length === 0) {
        console.log(chalk.yellow('No providers configured. Copy .env.example to .env and add your credentials.\n'));
        return;
      }

      for (const platform of Object.values(Platform)) {
        const label = PLATFORM_LABELS[platform];
        const isConfigured = configured.includes(platform);

        if (isConfigured) {
          console.log(`  ${PLATFORM_COLORS[platform]('●')} ${label} — ${chalk.green('Configured')}`);
        } else {
          console.log(`  ${chalk.dim('○')} ${label} — ${chalk.dim('Not configured')}`);
        }
      }

      console.log('');
    });

  // --- conversations ---
  program
    .command('conversations')
    .alias('convos')
    .description('List recent conversations across all platforms')
    .option('-p, --platform <platform>', 'Filter by platform (email, slack, google_chat, imessage, whatsapp)')
    .option('-l, --limit <number>', 'Max conversations to show', '20')
    .action(async (opts) => {
      const inbox = createInbox();

      console.log(chalk.bold('\nConnecting to messaging services...\n'));
      const results = await inbox.connectAll();

      for (const [platform, error] of results) {
        if (error) {
          console.log(`  ${chalk.red('✗')} ${PLATFORM_LABELS[platform]}: ${error.message}`);
        } else {
          console.log(`  ${chalk.green('✓')} ${PLATFORM_LABELS[platform]}`);
        }
      }
      console.log('');

      const limit = parseInt(opts.limit, 10);
      let conversations: Conversation[];

      if (opts.platform) {
        conversations = await inbox.getConversations(opts.platform as Platform, limit);
      } else {
        conversations = await inbox.getAllConversations(limit);
      }

      if (conversations.length === 0) {
        console.log(chalk.dim('No conversations found.\n'));
      } else {
        console.log(chalk.bold(`Conversations (${conversations.length}):\n`));
        for (const convo of conversations) {
          console.log(formatConversation(convo));
          console.log('');
        }
      }

      await inbox.disconnectAll();
    });

  // --- messages ---
  program
    .command('messages')
    .alias('msgs')
    .description('Fetch recent messages')
    .option('-p, --platform <platform>', 'Filter by platform')
    .option('-c, --conversation <id>', 'Filter by conversation ID')
    .option('-l, --limit <number>', 'Max messages to show', '20')
    .option('-u, --unread', 'Show only unread messages')
    .option('-s, --search <text>', 'Search messages')
    .action(async (opts) => {
      const inbox = createInbox();

      console.log(chalk.bold('\nConnecting...\n'));
      await inbox.connectAll();

      const query = {
        conversationId: opts.conversation,
        limit: parseInt(opts.limit, 10),
        unreadOnly: opts.unread,
        searchText: opts.search,
      };

      let messages: UnifiedMessage[];

      if (opts.platform) {
        messages = await inbox.getMessages(opts.platform as Platform, query);
      } else {
        messages = await inbox.getAllMessages(query);
      }

      if (messages.length === 0) {
        console.log(chalk.dim('No messages found.\n'));
      } else {
        console.log(chalk.bold(`Messages (${messages.length}):\n`));
        for (const msg of messages) {
          console.log(formatMessage(msg));
          console.log('');
        }
      }

      await inbox.disconnectAll();
    });

  // --- send ---
  program
    .command('send')
    .description('Send a message')
    .requiredOption('-p, --platform <platform>', 'Platform to send through')
    .requiredOption('-t, --to <id>', 'Conversation/recipient ID')
    .option('-s, --subject <subject>', 'Subject (for email)')
    .option('-m, --message <text>', 'Message body')
    .option('-r, --reply-to <id>', 'Reply to message ID')
    .action(async (opts) => {
      const inbox = createInbox();

      console.log(chalk.bold('\nConnecting...\n'));
      await inbox.connectAll();

      let body = opts.message;
      if (!body) {
        const answer = await inquirer.prompt([{
          type: 'editor',
          name: 'body',
          message: 'Compose your message:',
        }]);
        body = answer.body;
      }

      const result = await inbox.sendMessage(opts.platform as Platform, {
        conversationId: opts.to,
        body,
        subject: opts.subject,
        replyToId: opts.replyTo,
      });

      console.log(chalk.green(`\nMessage sent via ${PLATFORM_LABELS[opts.platform as Platform]}!`));
      console.log(chalk.dim(`Message ID: ${result.id}\n`));

      await inbox.disconnectAll();
    });

  // --- interactive ---
  program
    .command('interactive')
    .alias('i')
    .description('Launch interactive mode')
    .action(async () => {
      const inbox = createInbox();

      console.log(chalk.bold('\n  Unified Messaging Platform'));
      console.log(chalk.dim('  Connecting to services...\n'));

      const results = await inbox.connectAll();
      for (const [platform, error] of results) {
        const label = PLATFORM_LABELS[platform];
        if (error) {
          console.log(`  ${chalk.red('✗')} ${label}: ${error.message}`);
        } else {
          console.log(`  ${chalk.green('✓')} ${label} connected`);
        }
      }

      // Listen for real-time messages
      inbox.events.on('message', (msg) => {
        console.log(chalk.bold('\n--- New Message ---'));
        console.log(formatMessage(msg));
        console.log('');
      });

      // Interactive command loop
      let running = true;
      while (running) {
        const { action } = await inquirer.prompt([{
          type: 'list',
          name: 'action',
          message: 'What would you like to do?',
          choices: [
            { name: 'View conversations', value: 'conversations' },
            { name: 'View messages', value: 'messages' },
            { name: 'Send a message', value: 'send' },
            { name: 'Check provider status', value: 'status' },
            { name: 'Exit', value: 'exit' },
          ],
        }]);

        switch (action) {
          case 'conversations': {
            const convos = await inbox.getAllConversations(15);
            console.log('');
            for (const c of convos) {
              console.log(formatConversation(c));
              console.log('');
            }
            break;
          }
          case 'messages': {
            const connected = inbox.getConnectedPlatforms();
            const { platform } = await inquirer.prompt([{
              type: 'list',
              name: 'platform',
              message: 'Which platform?',
              choices: [
                { name: 'All platforms', value: 'all' },
                ...connected.map(p => ({ name: PLATFORM_LABELS[p], value: p })),
              ],
            }]);

            let msgs: UnifiedMessage[];
            if (platform === 'all') {
              msgs = await inbox.getAllMessages({ limit: 15 });
            } else {
              msgs = await inbox.getMessages(platform, { limit: 15 });
            }

            console.log('');
            for (const m of msgs) {
              console.log(formatMessage(m));
              console.log('');
            }
            break;
          }
          case 'send': {
            const connected = inbox.getConnectedPlatforms();
            const answers = await inquirer.prompt([
              {
                type: 'list',
                name: 'platform',
                message: 'Send via:',
                choices: connected.map(p => ({ name: PLATFORM_LABELS[p], value: p })),
              },
              { type: 'input', name: 'to', message: 'Recipient/Conversation ID:' },
              { type: 'input', name: 'subject', message: 'Subject (optional):' },
              { type: 'editor', name: 'body', message: 'Message:' },
            ]);

            const sent = await inbox.sendMessage(answers.platform, {
              conversationId: answers.to,
              body: answers.body,
              subject: answers.subject || undefined,
            });

            console.log(chalk.green(`\nSent! (ID: ${sent.id})\n`));
            break;
          }
          case 'status': {
            const statuses = inbox.getStatus();
            console.log('');
            for (const [p, s] of statuses) {
              const color = s === ProviderStatus.Connected ? chalk.green
                : s === ProviderStatus.Error ? chalk.red
                : chalk.dim;
              console.log(`  ${color('●')} ${PLATFORM_LABELS[p]}: ${s}`);
            }
            console.log('');
            break;
          }
          case 'exit':
            running = false;
            break;
        }
      }

      console.log(chalk.dim('\nDisconnecting...'));
      await inbox.disconnectAll();
      console.log(chalk.dim('Goodbye!\n'));
    });

  // --- bot ---
  program
    .command('bot')
    .description('Start the Claude-powered Google Chat bot server')
    .option('-p, --port <number>', 'Port to listen on (overrides BOT_PORT env var)')
    .action(async (opts) => {
      const config = loadConfig();

      if (!config.claudeBot) {
        console.error(chalk.red('\nANTHROPIC_API_KEY is not set. Add it to your .env file.\n'));
        process.exit(1);
      }

      const botConfig = { ...config.claudeBot };
      if (opts.port) botConfig.port = parseInt(opts.port, 10);

      const server = new GoogleChatBotServer(botConfig);

      console.log(chalk.bold('\n  Claude × Google Chat Bot\n'));
      console.log(`  Model:  ${chalk.cyan(botConfig.claude.model ?? 'claude-opus-4-7')}`);
      console.log(`  Port:   ${chalk.cyan(String(botConfig.port))}`);

      if (!botConfig.googleProjectNumber) {
        console.log(chalk.yellow('\n  Warning: GOOGLE_CHAT_PROJECT_NUMBER not set.'));
        console.log(chalk.yellow('  Incoming requests will NOT be verified.\n'));
      }

      await server.start();

      console.log(chalk.green('\n  Bot is running. Point your Google Chat app\'s webhook URL to:'));
      console.log(chalk.bold(`  http://<your-server>:${botConfig.port}/\n`));
      console.log(chalk.dim('  Press Ctrl+C to stop.\n'));

      process.on('SIGINT', async () => {
        console.log(chalk.dim('\nShutting down...'));
        await server.stop();
        process.exit(0);
      });
    });

  return program;
}
