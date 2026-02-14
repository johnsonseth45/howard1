import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import dayjs from 'dayjs';
import relativeTime from 'dayjs/plugin/relativeTime';
import { UnifiedInbox } from './services/unified-inbox';
import { loadConfig, getConfiguredPlatforms } from './config';
import {
  EmailProvider,
  SlackProvider,
  GoogleChatProvider,
  IMessageProvider,
  WhatsAppProvider,
} from './providers';
import { Platform, ProviderStatus, UnifiedMessage, Conversation } from './types';
import {
  scanAndPlan,
  executePlan,
  getDefaultDownloadsDir,
  formatSize,
} from './organizer';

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

  // --- organize ---
  program
    .command('organize')
    .description('Organize files in a folder into subfolders by type')
    .option('-d, --dir <path>', 'Folder to organize (defaults to ~/Downloads)')
    .option('--no-duplicates', 'Skip duplicate detection and deletion')
    .option('-y, --yes', 'Skip confirmation prompt and organize immediately')
    .action(async (opts) => {
      const targetDir = opts.dir || getDefaultDownloadsDir();
      const deleteDuplicates = opts.duplicates !== false;

      console.log(chalk.bold(`\nFile Organizer — Scanning ${targetDir}\n`));

      const summary = scanAndPlan({
        targetDir,
        execute: false,
        deleteDuplicates,
      });

      // Report errors
      if (summary.errors.length > 0) {
        for (const err of summary.errors) {
          console.log(chalk.red(`  Error: ${err.file} — ${err.error}`));
        }
        if (summary.moves.length === 0 && summary.duplicates.length === 0) {
          console.log(chalk.dim('\nNothing to do.\n'));
          return;
        }
        console.log('');
      }

      // Show skipped files
      if (summary.skippedIncomplete.length > 0) {
        console.log(chalk.yellow(`  Skipping ${summary.skippedIncomplete.length} incomplete download(s):`));
        for (const f of summary.skippedIncomplete) {
          console.log(chalk.dim(`    • ${f}`));
        }
        console.log('');
      }

      if (summary.skippedSystem.length > 0) {
        console.log(chalk.dim(`  Ignoring ${summary.skippedSystem.length} system/hidden file(s)`));
        console.log('');
      }

      // Show duplicates
      if (summary.duplicates.length > 0) {
        console.log(chalk.red.bold(`  Duplicates to delete (${summary.duplicates.length} group(s)):\n`));
        for (const group of summary.duplicates) {
          console.log(`    Keep: ${chalk.green(group.kept)}`);
          for (const dupe of group.duplicates) {
            console.log(`    ${chalk.red('Delete')}: ${dupe}`);
          }
          console.log(chalk.dim(`    Size: ${formatSize(group.size)} | Hash: ${group.hash}`));
          console.log('');
        }
      }

      // Nothing to move
      if (summary.moves.length === 0 && summary.duplicates.length === 0) {
        console.log(chalk.dim('  No files to organize.\n'));
        return;
      }

      // Group moves by category for display
      const byCategory = new Map<string, typeof summary.moves>();
      for (const plan of summary.moves) {
        const group = byCategory.get(plan.category) || [];
        group.push(plan);
        byCategory.set(plan.category, group);
      }

      console.log(chalk.bold('  Plan:\n'));
      let totalSize = 0;
      for (const [category, files] of byCategory) {
        const catSize = files.reduce((sum, f) => sum + f.size, 0);
        totalSize += catSize;
        console.log(`  ${chalk.cyan(category + '/')} — ${files.length} file(s), ${formatSize(catSize)}`);
        for (const f of files) {
          const name = f.source.split('/').pop() || f.source.split('\\').pop() || f.source;
          console.log(chalk.dim(`    • ${name} (${formatSize(f.size)})`));
        }
        console.log('');
      }

      console.log(chalk.bold(`  Total: ${summary.moves.length} file(s), ${formatSize(totalSize)}`));
      if (summary.duplicates.length > 0) {
        const dupeCount = summary.duplicates.reduce((n, g) => n + g.duplicates.length, 0);
        console.log(chalk.bold(`  Duplicates to remove: ${dupeCount} file(s)`));
      }
      console.log('');

      // Confirmation prompt (unless --yes)
      if (!opts.yes) {
        const { confirmed } = await inquirer.prompt([{
          type: 'confirm',
          name: 'confirmed',
          message: 'Proceed with organizing?',
          default: false,
        }]);

        if (!confirmed) {
          console.log(chalk.dim('\nCancelled. No files were moved.\n'));
          return;
        }
      }

      // Execute
      console.log(chalk.bold('\nOrganizing...\n'));
      const result = executePlan(summary, targetDir, deleteDuplicates);

      console.log(chalk.green(`  ✓ Moved ${result.moved} file(s)`));
      if (result.deleted > 0) {
        console.log(chalk.green(`  ✓ Deleted ${result.deleted} duplicate(s)`));
      }
      if (result.errors.length > 0) {
        console.log(chalk.red(`  ✗ ${result.errors.length} error(s):`));
        for (const err of result.errors) {
          console.log(chalk.red(`    ${err.file}: ${err.error}`));
        }
      }
      console.log(chalk.dim('\nDone!\n'));
    });

  return program;
}
