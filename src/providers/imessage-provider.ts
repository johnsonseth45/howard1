import { execFile } from 'child_process';
import { promisify } from 'util';
import { v4 as uuid } from 'uuid';
import {
  Conversation,
  Contact,
  MessageQuery,
  Platform,
  ProviderConfig,
  ProviderStatus,
  SendMessageOptions,
  UnifiedMessage,
} from '../types';
import { BaseProvider } from './base-provider';

const execFileAsync = promisify(execFile);

export interface IMessageProviderConfig extends ProviderConfig {
  /** Path to the iMessage database. Defaults to ~/Library/Messages/chat.db */
  dbPath?: string;
}

/**
 * iMessage provider that uses AppleScript for sending and the Messages
 * SQLite database for reading. Only works on macOS.
 */
export class IMessageProvider extends BaseProvider {
  readonly platform = Platform.IMessage;
  private imessageConfig: IMessageProviderConfig;
  private dbPath: string;
  private pollInterval: ReturnType<typeof setInterval> | null = null;
  private lastSeenRowId: number = 0;

  constructor(config: IMessageProviderConfig) {
    super(config);
    this.imessageConfig = config;
    this.dbPath = config.dbPath ?? `${process.env.HOME}/Library/Messages/chat.db`;
  }

  async connect(): Promise<void> {
    this.setStatus(ProviderStatus.Connecting);

    try {
      if (process.platform !== 'darwin') {
        throw new Error('iMessage provider is only available on macOS');
      }

      // Test database access by querying for the latest row ID
      const result = await this.querySqlite('SELECT MAX(ROWID) as max_id FROM message');
      const parsed = this.parseSqliteOutput(result);
      this.lastSeenRowId = parsed.length > 0 ? Number(parsed[0].max_id) || 0 : 0;

      // Start polling for new messages
      this.pollInterval = setInterval(() => this.pollNewMessages(), 5000);

      this.setStatus(ProviderStatus.Connected);
    } catch (error) {
      this.emitError(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
  }

  async disconnect(): Promise<void> {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = null;
    }
    this.setStatus(ProviderStatus.Disconnected);
  }

  async getConversations(limit = 20, _offset = 0): Promise<Conversation[]> {
    this.ensureConnected();

    const query = `
      SELECT
        c.ROWID as chat_id,
        c.chat_identifier,
        c.display_name,
        MAX(m.date) as last_date,
        COUNT(CASE WHEN m.is_read = 0 AND m.is_from_me = 0 THEN 1 END) as unread_count
      FROM chat c
      LEFT JOIN chat_message_join cmj ON c.ROWID = cmj.chat_id
      LEFT JOIN message m ON cmj.message_id = m.ROWID
      GROUP BY c.ROWID
      ORDER BY last_date DESC
      LIMIT ${limit}
    `;

    const output = await this.querySqlite(query);
    const rows = this.parseSqliteOutput(output);

    return rows.map(row => ({
      id: String(row.chat_id),
      platform: Platform.IMessage,
      title: row.display_name || row.chat_identifier || 'Unknown',
      participants: [{
        id: row.chat_identifier ?? 'unknown',
        name: row.display_name || row.chat_identifier || 'Unknown',
        handle: row.chat_identifier ?? 'unknown',
        platform: Platform.IMessage,
      }],
      lastMessageAt: this.convertAppleTimestamp(Number(row.last_date) || 0),
      unreadCount: Number(row.unread_count) || 0,
    }));
  }

  async getMessages(query: MessageQuery): Promise<UnifiedMessage[]> {
    this.ensureConnected();

    let sqlWhere = '1=1';
    if (query.conversationId) {
      sqlWhere += ` AND c.ROWID = ${Number(query.conversationId)}`;
    }
    if (query.unreadOnly) {
      sqlWhere += ' AND m.is_read = 0 AND m.is_from_me = 0';
    }

    const sql = `
      SELECT
        m.ROWID as msg_id,
        m.guid,
        m.text,
        m.date as msg_date,
        m.is_read,
        m.is_from_me,
        m.handle_id,
        h.id as handle_value,
        c.ROWID as chat_id,
        c.chat_identifier,
        c.display_name
      FROM message m
      LEFT JOIN handle h ON m.handle_id = h.ROWID
      LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id
      LEFT JOIN chat c ON cmj.chat_id = c.ROWID
      WHERE ${sqlWhere}
      ORDER BY m.date DESC
      LIMIT ${query.limit ?? 50}
    `;

    const output = await this.querySqlite(sql);
    const rows = this.parseSqliteOutput(output);

    return rows.map(row => {
      const isFromMe = row.is_from_me === '1';
      const handle = row.handle_value ?? 'unknown';

      return {
        id: row.guid ?? `imsg-${row.msg_id}`,
        platform: Platform.IMessage,
        conversationId: String(row.chat_id),
        sender: {
          id: isFromMe ? 'me' : handle,
          name: isFromMe ? 'Me' : (row.display_name || handle),
          handle: isFromMe ? 'me' : handle,
          platform: Platform.IMessage,
        },
        recipients: [{
          id: isFromMe ? handle : 'me',
          name: isFromMe ? (row.display_name || handle) : 'Me',
          handle: isFromMe ? handle : 'me',
          platform: Platform.IMessage,
        }],
        body: row.text ?? '',
        attachments: [],
        timestamp: this.convertAppleTimestamp(Number(row.msg_date) || 0),
        isRead: row.is_read === '1' || isFromMe,
        isFromMe,
      };
    });
  }

  async sendMessage(options: SendMessageOptions): Promise<UnifiedMessage> {
    this.ensureConnected();

    // Use AppleScript to send iMessage
    const escapedBody = options.body.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const script = `
      tell application "Messages"
        set targetService to 1st account whose service type = iMessage
        set targetBuddy to participant "${options.conversationId}" of targetService
        send "${escapedBody}" to targetBuddy
      end tell
    `;

    await execFileAsync('osascript', ['-e', script]);

    return {
      id: uuid(),
      platform: Platform.IMessage,
      conversationId: options.conversationId,
      sender: { id: 'me', name: 'Me', handle: 'me', platform: Platform.IMessage },
      recipients: [{ id: options.conversationId, name: options.conversationId, handle: options.conversationId, platform: Platform.IMessage }],
      body: options.body,
      attachments: [],
      timestamp: new Date(),
      isRead: true,
      isFromMe: true,
    };
  }

  async markAsRead(_messageId: string): Promise<void> {
    // iMessage read state is managed by the Messages app itself
  }

  private async pollNewMessages(): Promise<void> {
    try {
      const sql = `
        SELECT
          m.ROWID as msg_id, m.guid, m.text, m.date as msg_date,
          m.is_read, m.is_from_me, h.id as handle_value,
          c.ROWID as chat_id, c.display_name
        FROM message m
        LEFT JOIN handle h ON m.handle_id = h.ROWID
        LEFT JOIN chat_message_join cmj ON m.ROWID = cmj.message_id
        LEFT JOIN chat c ON cmj.chat_id = c.ROWID
        WHERE m.ROWID > ${this.lastSeenRowId}
        ORDER BY m.ROWID ASC
      `;

      const output = await this.querySqlite(sql);
      const rows = this.parseSqliteOutput(output);

      for (const row of rows) {
        const rowId = Number(row.msg_id);
        if (rowId > this.lastSeenRowId) this.lastSeenRowId = rowId;

        const isFromMe = row.is_from_me === '1';
        const handle = row.handle_value ?? 'unknown';

        this.events.emit('message', {
          id: row.guid ?? `imsg-${row.msg_id}`,
          platform: Platform.IMessage,
          conversationId: String(row.chat_id),
          sender: {
            id: isFromMe ? 'me' : handle,
            name: isFromMe ? 'Me' : handle,
            handle: isFromMe ? 'me' : handle,
            platform: Platform.IMessage,
          },
          recipients: [],
          body: row.text ?? '',
          attachments: [],
          timestamp: this.convertAppleTimestamp(Number(row.msg_date) || 0),
          isRead: row.is_read === '1',
          isFromMe,
        });
      }
    } catch (err) {
      // Silently continue polling on error
    }
  }

  private async querySqlite(sql: string): Promise<string> {
    const { stdout } = await execFileAsync('sqlite3', ['-header', '-separator', '|', this.dbPath, sql]);
    return stdout;
  }

  private parseSqliteOutput(output: string): Record<string, string>[] {
    const lines = output.trim().split('\n').filter(l => l.length > 0);
    if (lines.length < 2) return [];

    const headers = lines[0].split('|');
    return lines.slice(1).map(line => {
      const values = line.split('|');
      const row: Record<string, string> = {};
      headers.forEach((h, i) => { row[h.trim()] = values[i]?.trim() ?? ''; });
      return row;
    });
  }

  /** Convert Apple's Core Data timestamp (nanoseconds since 2001-01-01) to Date */
  private convertAppleTimestamp(timestamp: number): Date {
    if (timestamp === 0) return new Date();
    // Apple timestamps are nanoseconds since 2001-01-01
    const appleEpoch = new Date('2001-01-01T00:00:00Z').getTime();
    return new Date(appleEpoch + timestamp / 1_000_000);
  }

  private ensureConnected(): void {
    if (this._status !== ProviderStatus.Connected) {
      throw new Error('iMessage provider is not connected');
    }
  }
}
