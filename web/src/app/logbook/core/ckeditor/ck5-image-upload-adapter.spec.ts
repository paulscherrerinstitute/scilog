import { CK5ImageUploadAdapter } from './ck5-image-upload-adapter';
import { HttpClient } from '@angular/common/http';

describe('image upload memory retention', () => {
  it('does not publish uploaded files or image data to the console', async () => {
    const log = vi.spyOn(console, 'log').mockReturnValue(undefined);
    const file = new File(['image'], 'image.png', { type: 'image/png' });
    const adapter = new CK5ImageUploadAdapter({ file: Promise.resolve(file) }, {} as HttpClient);
    const result = await adapter.upload();
    expect(result).toEqual({ default: 'data:image/png;base64,aW1hZ2U=' });
    expect(log).not.toHaveBeenCalled();
  });
});
