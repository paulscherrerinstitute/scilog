import type { WritableSignal } from '@angular/core';
import type { ClassicEditor } from './editor';
import { CK5ImageUploadAdapter } from './ck5-image-upload-adapter';

/** Keep sends disabled while a preview has no serializable image data. */
export function configureImageUploads(
  editor: ClassicEditor,
  uploading: WritableSignal<boolean>,
): void {
  const repository = editor.plugins.get('FileRepository');
  repository.createUploadAdapter = (loader) => new CK5ImageUploadAdapter(loader);
  const update = () => uploading.set(repository.loaders.length > 0);
  editor.listenTo(repository.loaders, 'change', update);
  update();
}
