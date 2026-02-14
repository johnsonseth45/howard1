import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';
import {
  scanAndPlan,
  executePlan,
  formatSize,
  getDefaultDownloadsDir,
} from './organizer';

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'organizer-test-'));
}

function writeFile(dir: string, name: string, content: string = ''): string {
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, content);
  return filePath;
}

describe('scanAndPlan', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates a plan to organize files by extension', () => {
    writeFile(tmpDir, 'report.pdf', 'pdf content');
    writeFile(tmpDir, 'photo.jpg', 'image content');
    writeFile(tmpDir, 'song.mp3', 'audio content');

    const summary = scanAndPlan({ targetDir: tmpDir, execute: false });

    expect(summary.moves).toHaveLength(3);

    const categories = summary.moves.map(m => m.category).sort();
    expect(categories).toEqual(['Audio', 'Documents', 'Images']);

    const pdfMove = summary.moves.find(m => m.source.endsWith('report.pdf'));
    expect(pdfMove).toBeDefined();
    expect(pdfMove!.destination).toBe(path.join(tmpDir, 'Documents', 'report.pdf'));
  });

  it('skips hidden and system files', () => {
    writeFile(tmpDir, '.DS_Store', '');
    writeFile(tmpDir, '.hidden', '');
    writeFile(tmpDir, 'Thumbs.db', '');
    writeFile(tmpDir, 'normal.txt', 'content');

    const summary = scanAndPlan({ targetDir: tmpDir, execute: false });

    expect(summary.moves).toHaveLength(1);
    expect(summary.moves[0].source).toContain('normal.txt');
    expect(summary.skippedSystem).toContain('.DS_Store');
    expect(summary.skippedSystem).toContain('.hidden');
    expect(summary.skippedSystem).toContain('Thumbs.db');
  });

  it('skips incomplete downloads', () => {
    writeFile(tmpDir, 'downloading.crdownload', '');
    writeFile(tmpDir, 'partial.part', '');
    writeFile(tmpDir, 'complete.pdf', 'done');

    const summary = scanAndPlan({ targetDir: tmpDir, execute: false });

    expect(summary.moves).toHaveLength(1);
    expect(summary.moves[0].source).toContain('complete.pdf');
    expect(summary.skippedIncomplete).toContain('downloading.crdownload');
    expect(summary.skippedIncomplete).toContain('partial.part');
  });

  it('skips directories in the target folder', () => {
    writeFile(tmpDir, 'file.txt', 'content');
    fs.mkdirSync(path.join(tmpDir, 'subfolder'));

    const summary = scanAndPlan({ targetDir: tmpDir, execute: false });

    expect(summary.moves).toHaveLength(1);
    expect(summary.moves[0].source).toContain('file.txt');
  });

  it('handles non-existent directory', () => {
    const summary = scanAndPlan({
      targetDir: '/nonexistent/path/abc123',
      execute: false,
    });

    expect(summary.errors).toHaveLength(1);
    expect(summary.errors[0].error).toContain('does not exist');
  });

  it('puts unknown extensions into Other category', () => {
    writeFile(tmpDir, 'mystery.xyz', 'content');

    const summary = scanAndPlan({ targetDir: tmpDir, execute: false });

    expect(summary.moves).toHaveLength(1);
    expect(summary.moves[0].category).toBe('Other');
  });

  it('handles empty directory', () => {
    const summary = scanAndPlan({ targetDir: tmpDir, execute: false });

    expect(summary.moves).toHaveLength(0);
    expect(summary.errors).toHaveLength(0);
  });

  it('detects duplicate files by content hash', () => {
    writeFile(tmpDir, 'file1.txt', 'identical content');
    writeFile(tmpDir, 'file2.txt', 'identical content');
    writeFile(tmpDir, 'file3.txt', 'different content');

    const summary = scanAndPlan({
      targetDir: tmpDir,
      execute: false,
      deleteDuplicates: true,
    });

    expect(summary.duplicates).toHaveLength(1);
    expect(summary.duplicates[0].duplicates).toHaveLength(1);
    // One of the two identical files is kept, one is a duplicate
    expect(summary.duplicates[0].kept).toBeTruthy();

    // The duplicate should be removed from the moves list
    expect(summary.moves).toHaveLength(2);
  });

  it('does not detect duplicates when deleteDuplicates is false', () => {
    writeFile(tmpDir, 'file1.txt', 'identical content');
    writeFile(tmpDir, 'file2.txt', 'identical content');

    const summary = scanAndPlan({
      targetDir: tmpDir,
      execute: false,
      deleteDuplicates: false,
    });

    expect(summary.duplicates).toHaveLength(0);
    expect(summary.moves).toHaveLength(2);
  });
});

describe('executePlan', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = createTempDir();
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates subdirectories and moves files', () => {
    writeFile(tmpDir, 'report.pdf', 'pdf content');
    writeFile(tmpDir, 'photo.jpg', 'image data');

    const summary = scanAndPlan({ targetDir: tmpDir, execute: false });
    const result = executePlan(summary, tmpDir, false);

    expect(result.moved).toBe(2);
    expect(result.errors).toHaveLength(0);

    // Verify files were moved
    expect(fs.existsSync(path.join(tmpDir, 'Documents', 'report.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(tmpDir, 'Images', 'photo.jpg'))).toBe(true);

    // Verify originals are gone
    expect(fs.existsSync(path.join(tmpDir, 'report.pdf'))).toBe(false);
    expect(fs.existsSync(path.join(tmpDir, 'photo.jpg'))).toBe(false);
  });

  it('deletes duplicate files when requested', () => {
    writeFile(tmpDir, 'file1.txt', 'same content');
    writeFile(tmpDir, 'file2.txt', 'same content');

    const summary = scanAndPlan({
      targetDir: tmpDir,
      execute: false,
      deleteDuplicates: true,
    });
    const result = executePlan(summary, tmpDir, true);

    expect(result.moved).toBe(1);
    expect(result.deleted).toBe(1);
  });

  it('handles name collisions in destination', () => {
    // Create a file and pre-create the destination with same name
    writeFile(tmpDir, 'report.pdf', 'new version');
    fs.mkdirSync(path.join(tmpDir, 'Documents'));
    writeFile(path.join(tmpDir, 'Documents'), 'report.pdf', 'old version');

    const summary = scanAndPlan({ targetDir: tmpDir, execute: false });
    const result = executePlan(summary, tmpDir, false);

    expect(result.moved).toBe(1);
    // Should have created "report (1).pdf"
    expect(fs.existsSync(path.join(tmpDir, 'Documents', 'report (1).pdf'))).toBe(true);
    // Original in destination should still exist
    expect(fs.existsSync(path.join(tmpDir, 'Documents', 'report.pdf'))).toBe(true);
  });
});

describe('formatSize', () => {
  it('formats bytes', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(500)).toBe('500 B');
  });

  it('formats kilobytes', () => {
    expect(formatSize(1024)).toBe('1.0 KB');
    expect(formatSize(2048)).toBe('2.0 KB');
  });

  it('formats megabytes', () => {
    expect(formatSize(1048576)).toBe('1.0 MB');
    expect(formatSize(5 * 1048576)).toBe('5.0 MB');
  });

  it('formats gigabytes', () => {
    expect(formatSize(1073741824)).toBe('1.0 GB');
  });
});

describe('getDefaultDownloadsDir', () => {
  it('returns a path ending in Downloads', () => {
    const dir = getDefaultDownloadsDir();
    expect(dir.endsWith('Downloads')).toBe(true);
  });
});
