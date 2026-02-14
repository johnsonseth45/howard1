import * as fs from 'fs';
import * as path from 'path';
import * as crypto from 'crypto';
import {
  FileCategory,
  DEFAULT_CATEGORIES,
  resolveCategory,
  isIncompleteDownload,
  isSystemOrHidden,
} from './file-categories';

export interface OrganizeOptions {
  /** The folder to organize (defaults to ~/Downloads) */
  targetDir: string;
  /** Whether to actually perform the moves (false = dry run) */
  execute: boolean;
  /** Custom category definitions (overrides defaults) */
  categories?: FileCategory[];
  /** Whether to delete duplicate files */
  deleteDuplicates?: boolean;
}

export interface FilePlan {
  /** Original full path */
  source: string;
  /** Destination full path */
  destination: string;
  /** The category/subfolder the file will go into */
  category: string;
  /** File size in bytes */
  size: number;
}

export interface DuplicateGroup {
  /** The hash shared by all files in this group */
  hash: string;
  /** The file that will be kept (first one found) */
  kept: string;
  /** Files that will be deleted */
  duplicates: string[];
  /** Size of each file */
  size: number;
}

export interface OrganizeSummary {
  /** Files planned to be moved */
  moves: FilePlan[];
  /** Files skipped because they're incomplete downloads */
  skippedIncomplete: string[];
  /** Files skipped because they're system/hidden files */
  skippedSystem: string[];
  /** Duplicate file groups found */
  duplicates: DuplicateGroup[];
  /** Errors encountered */
  errors: { file: string; error: string }[];
}

/**
 * Compute the MD5 hash of a file for duplicate detection.
 */
function hashFile(filePath: string): string {
  const content = fs.readFileSync(filePath);
  return crypto.createHash('md5').update(content).digest('hex');
}

/**
 * Get the default Downloads directory for the current platform.
 */
export function getDefaultDownloadsDir(): string {
  const home = process.env.HOME || process.env.USERPROFILE || '';
  return path.join(home, 'Downloads');
}

/**
 * Scan a directory and build a plan for organizing its files.
 * Does NOT move or delete anything — just analyzes.
 */
export function scanAndPlan(options: OrganizeOptions): OrganizeSummary {
  const {
    targetDir,
    categories = DEFAULT_CATEGORIES,
    deleteDuplicates = false,
  } = options;

  const summary: OrganizeSummary = {
    moves: [],
    skippedIncomplete: [],
    skippedSystem: [],
    duplicates: [],
    errors: [],
  };

  if (!fs.existsSync(targetDir)) {
    summary.errors.push({
      file: targetDir,
      error: `Directory does not exist: ${targetDir}`,
    });
    return summary;
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(targetDir, { withFileTypes: true });
  } catch (err: any) {
    summary.errors.push({
      file: targetDir,
      error: `Cannot read directory: ${err.message}`,
    });
    return summary;
  }

  // Only process files (not directories, symlinks, etc.)
  const files = entries.filter(e => e.isFile());

  for (const file of files) {
    const filename = file.name;

    // Skip system and hidden files
    if (isSystemOrHidden(filename)) {
      summary.skippedSystem.push(filename);
      continue;
    }

    // Skip incomplete downloads
    if (isIncompleteDownload(filename)) {
      summary.skippedIncomplete.push(filename);
      continue;
    }

    const fullPath = path.join(targetDir, filename);

    let stat: fs.Stats;
    try {
      stat = fs.statSync(fullPath);
    } catch (err: any) {
      summary.errors.push({ file: filename, error: err.message });
      continue;
    }

    const category = resolveCategory(filename, categories);
    const destDir = path.join(targetDir, category);
    const destPath = path.join(destDir, filename);

    summary.moves.push({
      source: fullPath,
      destination: destPath,
      category,
      size: stat.size,
    });
  }

  // Detect duplicates if requested
  if (deleteDuplicates && summary.moves.length > 0) {
    // Group files by size first (quick filter)
    const sizeGroups = new Map<number, FilePlan[]>();
    for (const plan of summary.moves) {
      const group = sizeGroups.get(plan.size) || [];
      group.push(plan);
      sizeGroups.set(plan.size, group);
    }

    // Only hash files that share a size with another file
    for (const [size, group] of sizeGroups) {
      if (group.length < 2) continue;

      const hashGroups = new Map<string, FilePlan[]>();
      for (const plan of group) {
        try {
          const hash = hashFile(plan.source);
          const existing = hashGroups.get(hash) || [];
          existing.push(plan);
          hashGroups.set(hash, existing);
        } catch (err: any) {
          summary.errors.push({ file: plan.source, error: err.message });
        }
      }

      for (const [hash, dupes] of hashGroups) {
        if (dupes.length < 2) continue;

        // Keep the first file, mark rest as duplicates
        const [kept, ...rest] = dupes;
        summary.duplicates.push({
          hash,
          kept: kept.source,
          duplicates: rest.map(d => d.source),
          size,
        });

        // Remove duplicates from the moves list
        const dupeSourceSet = new Set(rest.map(d => d.source));
        summary.moves = summary.moves.filter(m => !dupeSourceSet.has(m.source));
      }
    }
  }

  return summary;
}

/**
 * Execute the organize plan: create folders, move files, delete duplicates.
 */
export function executePlan(
  summary: OrganizeSummary,
  targetDir: string,
  deleteDuplicates: boolean,
): { moved: number; deleted: number; errors: { file: string; error: string }[] } {
  const result = { moved: 0, deleted: 0, errors: [] as { file: string; error: string }[] };

  // Collect all unique category dirs that need to be created
  const dirsToCreate = new Set(summary.moves.map(m => path.dirname(m.destination)));
  for (const dir of dirsToCreate) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch (err: any) {
      result.errors.push({ file: dir, error: `Failed to create directory: ${err.message}` });
    }
  }

  // Move files
  for (const plan of summary.moves) {
    try {
      // Handle name collision in destination
      let dest = plan.destination;
      if (fs.existsSync(dest)) {
        const ext = path.extname(plan.source);
        const base = path.basename(plan.source, ext);
        const dir = path.dirname(dest);
        let counter = 1;
        while (fs.existsSync(dest)) {
          dest = path.join(dir, `${base} (${counter})${ext}`);
          counter++;
        }
      }

      fs.renameSync(plan.source, dest);
      result.moved++;
    } catch (err: any) {
      // renameSync can fail across devices; fall back to copy+delete
      try {
        fs.copyFileSync(plan.source, plan.destination);
        fs.unlinkSync(plan.source);
        result.moved++;
      } catch (copyErr: any) {
        result.errors.push({ file: plan.source, error: copyErr.message });
      }
    }
  }

  // Delete duplicates
  if (deleteDuplicates) {
    for (const group of summary.duplicates) {
      for (const dupePath of group.duplicates) {
        try {
          fs.unlinkSync(dupePath);
          result.deleted++;
        } catch (err: any) {
          result.errors.push({ file: dupePath, error: `Failed to delete duplicate: ${err.message}` });
        }
      }
    }
  }

  return result;
}

/**
 * Format a file size in bytes to a human-readable string.
 */
export function formatSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const size = bytes / Math.pow(1024, i);
  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}
