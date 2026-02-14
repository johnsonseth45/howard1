export interface FileCategory {
  name: string;
  extensions: string[];
}

/**
 * Default file category mappings. Each category defines a subfolder name
 * and the file extensions that belong in it.
 */
export const DEFAULT_CATEGORIES: FileCategory[] = [
  {
    name: 'Documents',
    extensions: [
      '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx',
      '.txt', '.rtf', '.odt', '.ods', '.odp', '.csv', '.pages',
      '.numbers', '.key', '.epub', '.mobi',
    ],
  },
  {
    name: 'Images',
    extensions: [
      '.jpg', '.jpeg', '.png', '.gif', '.bmp', '.svg', '.webp',
      '.tiff', '.tif', '.ico', '.heic', '.heif', '.raw', '.psd',
      '.ai', '.eps',
    ],
  },
  {
    name: 'Videos',
    extensions: [
      '.mp4', '.avi', '.mkv', '.mov', '.wmv', '.flv', '.webm',
      '.m4v', '.mpg', '.mpeg', '.3gp', '.ogv',
    ],
  },
  {
    name: 'Audio',
    extensions: [
      '.mp3', '.wav', '.flac', '.aac', '.ogg', '.wma', '.m4a',
      '.opus', '.aiff', '.alac', '.mid', '.midi',
    ],
  },
  {
    name: 'Archives',
    extensions: [
      '.zip', '.rar', '.7z', '.tar', '.gz', '.bz2', '.xz',
      '.tar.gz', '.tar.bz2', '.tar.xz', '.tgz', '.iso', '.dmg',
    ],
  },
  {
    name: 'Code',
    extensions: [
      '.js', '.ts', '.jsx', '.tsx', '.py', '.rb', '.java', '.c',
      '.cpp', '.h', '.hpp', '.cs', '.go', '.rs', '.swift', '.kt',
      '.php', '.html', '.css', '.scss', '.sass', '.less', '.vue',
      '.svelte', '.json', '.xml', '.yaml', '.yml', '.toml', '.ini',
      '.cfg', '.conf', '.sh', '.bash', '.zsh', '.fish', '.ps1',
      '.bat', '.cmd', '.sql', '.graphql', '.proto', '.r', '.m',
      '.lua', '.pl', '.ex', '.exs', '.erl', '.hs', '.ml',
    ],
  },
  {
    name: 'Executables',
    extensions: [
      '.exe', '.msi', '.app', '.deb', '.rpm', '.pkg', '.apk',
      '.appimage', '.snap', '.flatpak', '.bin', '.run',
    ],
  },
  {
    name: 'Fonts',
    extensions: [
      '.ttf', '.otf', '.woff', '.woff2', '.eot',
    ],
  },
  {
    name: 'Disk-Images',
    extensions: [
      '.img', '.vdi', '.vmdk', '.vhd', '.qcow2',
    ],
  },
];

/** File extensions that indicate an incomplete / in-progress download */
export const INCOMPLETE_EXTENSIONS = [
  '.crdownload',  // Chrome
  '.part',        // Firefox / wget
  '.download',    // Safari / IE
  '.partial',     // Various
  '.tmp',         // Temporary files from various apps
  '.opdownload',  // Opera
];

/** System / hidden file prefixes and names to skip */
export const SYSTEM_FILE_PATTERNS = [
  '.DS_Store',
  'Thumbs.db',
  'desktop.ini',
  '.localized',
  '.com.google.Chrome',
];

/**
 * Resolve the category for a given filename based on its extension.
 * Returns the category name, or 'Other' if no match is found.
 */
export function resolveCategory(
  filename: string,
  categories: FileCategory[] = DEFAULT_CATEGORIES,
): string {
  const lower = filename.toLowerCase();

  // Check compound extensions first (e.g. .tar.gz)
  for (const cat of categories) {
    for (const ext of cat.extensions) {
      if (ext.includes('.') && ext.indexOf('.') !== ext.lastIndexOf('.')) {
        // Compound extension like .tar.gz
        if (lower.endsWith(ext)) {
          return cat.name;
        }
      }
    }
  }

  // Get simple extension
  const dotIndex = lower.lastIndexOf('.');
  if (dotIndex === -1) return 'Other';

  const ext = lower.slice(dotIndex);

  for (const cat of categories) {
    if (cat.extensions.includes(ext)) {
      return cat.name;
    }
  }

  return 'Other';
}

/**
 * Returns true if the file appears to be an incomplete download.
 */
export function isIncompleteDownload(filename: string): boolean {
  const lower = filename.toLowerCase();
  return INCOMPLETE_EXTENSIONS.some(ext => lower.endsWith(ext));
}

/**
 * Returns true if the file is a system file or hidden file that should be skipped.
 */
export function isSystemOrHidden(filename: string): boolean {
  if (filename.startsWith('.')) return true;
  return SYSTEM_FILE_PATTERNS.includes(filename);
}
