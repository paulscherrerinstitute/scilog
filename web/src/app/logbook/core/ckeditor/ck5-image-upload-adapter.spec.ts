import { CK5ImageUploadAdapter } from './ck5-image-upload-adapter';

describe('CK5ImageUploadAdapter', () => {
  const file = new File(['image'], 'image.png', { type: 'image/png' });

  it('does not publish uploaded files or image data to the console', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    const adapter = new CK5ImageUploadAdapter({ file: Promise.resolve(file) });
    const result = await adapter.upload();
    expect(result).toEqual({ default: 'data:image/png;base64,aW1hZ2U=' });
    expect(log).not.toHaveBeenCalled();
  });

  it('rejects a failed read', async () => {
    vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementationOnce(function (
      this: FileReader,
    ) {
      this.dispatchEvent(new ProgressEvent('error'));
    });
    const adapter = new CK5ImageUploadAdapter({ file: Promise.resolve(file) });
    await expect(adapter.upload()).rejects.toThrow('Could not read image');
  });

  it('rejects an interrupted conversion', async () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsDataURL');
    const adapter = new CK5ImageUploadAdapter({ file: Promise.resolve(file) });
    const pending = adapter.upload();
    await Promise.resolve();
    expect(read).toHaveBeenCalledWith(file);
    adapter.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('does not start reading after cancellation', async () => {
    const read = vi.spyOn(FileReader.prototype, 'readAsDataURL');
    const adapter = new CK5ImageUploadAdapter({ file: Promise.resolve(file) });
    const pending = adapter.upload();
    adapter.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(read).not.toHaveBeenCalled();
  });
});
