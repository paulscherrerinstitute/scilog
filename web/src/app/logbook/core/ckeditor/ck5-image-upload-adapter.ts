import type { FileLoader, UploadAdapter } from 'ckeditor5';

/** Convert a local image to a data URL until the entry is saved. */
export class CK5ImageUploadAdapter implements UploadAdapter {
  private reader?: FileReader;
  private aborted = false;

  constructor(private readonly loader: Pick<FileLoader, 'file'>) {}

  /** Read the image or reject so CKEditor can discard a failed preview. */
  async upload(): Promise<{ default: string }> {
    const file = await this.loader.file;
    if (!file || this.aborted) throw new DOMException('Image read cancelled', 'AbortError');
    return new Promise((resolve, reject) => {
      const reader = (this.reader = new FileReader());
      reader.onload = () => resolve({ default: reader.result as string });
      reader.onerror = () => reject(reader.error ?? new Error('Could not read image'));
      reader.onabort = () => reject(new DOMException('Image read cancelled', 'AbortError'));
      reader.readAsDataURL(file);
    });
  }

  /** Cancel even if CKEditor is still resolving the file. */
  abort(): void {
    this.aborted = true;
    this.reader?.abort();
  }
}
