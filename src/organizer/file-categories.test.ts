import {
  resolveCategory,
  isIncompleteDownload,
  isSystemOrHidden,
  DEFAULT_CATEGORIES,
  FileCategory,
} from './file-categories';

describe('resolveCategory', () => {
  it('categorizes document files', () => {
    expect(resolveCategory('report.pdf')).toBe('Documents');
    expect(resolveCategory('notes.txt')).toBe('Documents');
    expect(resolveCategory('spreadsheet.xlsx')).toBe('Documents');
    expect(resolveCategory('presentation.pptx')).toBe('Documents');
    expect(resolveCategory('resume.docx')).toBe('Documents');
  });

  it('categorizes image files', () => {
    expect(resolveCategory('photo.jpg')).toBe('Images');
    expect(resolveCategory('screenshot.png')).toBe('Images');
    expect(resolveCategory('logo.svg')).toBe('Images');
    expect(resolveCategory('animation.gif')).toBe('Images');
    expect(resolveCategory('photo.heic')).toBe('Images');
  });

  it('categorizes video files', () => {
    expect(resolveCategory('movie.mp4')).toBe('Videos');
    expect(resolveCategory('clip.mkv')).toBe('Videos');
    expect(resolveCategory('recording.mov')).toBe('Videos');
  });

  it('categorizes audio files', () => {
    expect(resolveCategory('song.mp3')).toBe('Audio');
    expect(resolveCategory('recording.wav')).toBe('Audio');
    expect(resolveCategory('track.flac')).toBe('Audio');
  });

  it('categorizes archive files', () => {
    expect(resolveCategory('backup.zip')).toBe('Archives');
    expect(resolveCategory('files.rar')).toBe('Archives');
    expect(resolveCategory('package.7z')).toBe('Archives');
  });

  it('categorizes compound extensions like .tar.gz', () => {
    expect(resolveCategory('backup.tar.gz')).toBe('Archives');
    expect(resolveCategory('source.tar.bz2')).toBe('Archives');
    expect(resolveCategory('data.tar.xz')).toBe('Archives');
  });

  it('categorizes code files', () => {
    expect(resolveCategory('app.ts')).toBe('Code');
    expect(resolveCategory('index.html')).toBe('Code');
    expect(resolveCategory('style.css')).toBe('Code');
    expect(resolveCategory('script.py')).toBe('Code');
    expect(resolveCategory('main.go')).toBe('Code');
  });

  it('categorizes executable files', () => {
    expect(resolveCategory('installer.exe')).toBe('Executables');
    expect(resolveCategory('setup.msi')).toBe('Executables');
    expect(resolveCategory('package.deb')).toBe('Executables');
  });

  it('categorizes font files', () => {
    expect(resolveCategory('arial.ttf')).toBe('Fonts');
    expect(resolveCategory('roboto.woff2')).toBe('Fonts');
  });

  it('returns Other for unknown extensions', () => {
    expect(resolveCategory('mystery.xyz')).toBe('Other');
    expect(resolveCategory('data.dat')).toBe('Other');
  });

  it('returns Other for files without extensions', () => {
    expect(resolveCategory('Makefile')).toBe('Other');
    expect(resolveCategory('LICENSE')).toBe('Other');
  });

  it('is case-insensitive', () => {
    expect(resolveCategory('Photo.JPG')).toBe('Images');
    expect(resolveCategory('REPORT.PDF')).toBe('Documents');
    expect(resolveCategory('Video.MP4')).toBe('Videos');
  });

  it('uses custom categories when provided', () => {
    const custom: FileCategory[] = [
      { name: 'Data', extensions: ['.csv', '.json'] },
    ];
    expect(resolveCategory('data.csv', custom)).toBe('Data');
    expect(resolveCategory('config.json', custom)).toBe('Data');
    expect(resolveCategory('image.png', custom)).toBe('Other');
  });
});

describe('isIncompleteDownload', () => {
  it('detects Chrome partial downloads', () => {
    expect(isIncompleteDownload('file.crdownload')).toBe(true);
  });

  it('detects Firefox partial downloads', () => {
    expect(isIncompleteDownload('file.part')).toBe(true);
  });

  it('detects Safari partial downloads', () => {
    expect(isIncompleteDownload('file.download')).toBe(true);
  });

  it('detects .tmp files', () => {
    expect(isIncompleteDownload('update.tmp')).toBe(true);
  });

  it('returns false for normal files', () => {
    expect(isIncompleteDownload('document.pdf')).toBe(false);
    expect(isIncompleteDownload('photo.jpg')).toBe(false);
  });

  it('is case-insensitive', () => {
    expect(isIncompleteDownload('FILE.CRDOWNLOAD')).toBe(true);
    expect(isIncompleteDownload('data.PART')).toBe(true);
  });
});

describe('isSystemOrHidden', () => {
  it('detects hidden files (dot prefix)', () => {
    expect(isSystemOrHidden('.bashrc')).toBe(true);
    expect(isSystemOrHidden('.gitignore')).toBe(true);
    expect(isSystemOrHidden('.env')).toBe(true);
  });

  it('detects macOS system files', () => {
    expect(isSystemOrHidden('.DS_Store')).toBe(true);
    expect(isSystemOrHidden('.localized')).toBe(true);
  });

  it('detects Windows system files', () => {
    expect(isSystemOrHidden('Thumbs.db')).toBe(true);
    expect(isSystemOrHidden('desktop.ini')).toBe(true);
  });

  it('returns false for normal files', () => {
    expect(isSystemOrHidden('document.pdf')).toBe(false);
    expect(isSystemOrHidden('photo.jpg')).toBe(false);
    expect(isSystemOrHidden('readme.md')).toBe(false);
  });
});
