import { CKeditorConfig } from './ckeditor-config';

describe('the editor toolbar', () => {
  it('leaves the row and column tools to the toolbar of a table', () => {
    expect(CKeditorConfig.toolbar).not.toContain('tableColumn');
    expect(CKeditorConfig.toolbar).not.toContain('tableRow');
    expect(CKeditorConfig.table.contentToolbar).toEqual(
      expect.arrayContaining(['tableColumn', 'tableRow']),
    );
  });
});
