import {injectable, BindingScope} from '@loopback/core';
import {Logbook, Paragraph} from '../models';
import {Filesnippet} from '../models/file.model';
import {JSDOM} from 'jsdom';
import path from 'path';

@injectable({scope: BindingScope.SINGLETON})
export class EntityBuilderService {
  constructor() {}

  buildPerson(
    email: string,
    name?: string,
    givenName?: string,
    familyName?: string,
  ) {
    return {
      '@id': `person://${email}`,
      '@type': 'Person',
      email,
      name,
      givenName,
      familyName,
    };
  }

  buildParagraphEntity(snippet: Paragraph, author: unknown) {
    return {
      '@id': this.getEntityId(snippet.id),
      '@type': ['Message', 'Dataset'],
      name: `Paragraph ${snippet.id}`,
      text: snippet.textcontent ?? '',
      dateCreated: snippet.createdAt.toISOString(),
      keywords: snippet.tags ? snippet.tags.join(',') : '',
      encodingFormat: 'text/html',
      author,
    };
  }

  buildCommentEntity(
    snippet: Paragraph,
    author: unknown,
    paragraphEntity: unknown,
  ) {
    return {
      '@id': this.getEntityId(snippet.id),
      '@type': ['Comment', 'Dataset'],
      name: `Comment ${snippet.id}`,
      text: snippet.textcontent ?? '',
      dateCreated: snippet.createdAt.toISOString(),
      keywords: snippet.tags ? snippet.tags.join(',') : '',
      encodingFormat: 'text/html',
      parentItem: paragraphEntity,
      author,
    };
  }

  buildLogbookEntity(logbook: Logbook, author: unknown) {
    return {
      '@id': this.getEntityId(logbook.id),
      '@type': ['Book', 'Dataset'],
      genre: 'experiment',
      name: logbook.name,
      description: logbook.description ?? '',
      dateCreated: logbook.createdAt?.toISOString(),
      author,
    };
  }

  buildFileEntity(snippetId: string, fileObj: Filesnippet) {
    const result: {
      // eslint-disable-next-line @typescript-eslint/naming-convention
      '@id': string;
      // eslint-disable-next-line @typescript-eslint/naming-convention
      '@type': string;
      name: string;
      encodingFormat: string;
      contentSize?: string;
      sha256?: string;
    } = {
      '@id': this.getFilePath(
        snippetId,
        fileObj._fileId,
        fileObj.fileExtension,
      ),
      '@type': 'File',
      // Some legacy filenames are BSON ObjectIds. RO-Crate treats objects
      // as entity references, so use the archive filename in that case.
      name:
        typeof fileObj.filename === 'string' && fileObj.filename
          ? fileObj.filename
          : `${fileObj._fileId}.${fileObj.fileExtension}`,
      encodingFormat: fileObj.contentType,
    };
    if (fileObj.contentSize !== undefined) {
      result['contentSize'] = String(fileObj.contentSize);
    }
    if (fileObj.contentSha256 !== undefined) {
      result['sha256'] = fileObj.contentSha256;
    }
    return result;
  }

  buildLicenseEntity(container = '.eln') {
    return {
      '@id': '#license',
      '@type': 'CreativeWork',
      name: 'No license',
      description: `This ${container} does not contain a license`,
    };
  }

  buildDirectoryEntity(
    archivePath: string,
    name: string,
    dateCreated: string,
    description?: string,
  ) {
    return {
      '@id': archivePath,
      '@type': 'Dataset',
      name,
      dateCreated,
      description,
    };
  }

  buildScicatRelationship(id: string, pid: string) {
    return {
      '@id': id,
      '@type': 'scicat:Relationship',
      'scicat:identifier': pid,
      'scicat:identifierType': 'Local',
      'scicat:relationship': 'References',
      'scicat:entityType': 'Dataset',
    };
  }

  buildOrganizationEntity() {
    return {
      '@id': 'https://github.com/paulscherrerinstitute/scilog',
      '@type': 'Organization',
      name: 'SciLog',
      url: 'https://github.com/paulscherrerinstitute/scilog',
    };
  }

  replaceFileReferences(paragraph: Paragraph, fileObj: Filesnippet): string {
    const dom = new JSDOM(paragraph.textcontent ?? '');
    const document = dom.window.document;

    const paraFile = paragraph.files?.find(f => f.fileId === fileObj.id);
    const newHref = this.getFilePath(
      paragraph.id,
      fileObj._fileId,
      fileObj.fileExtension,
    );

    this.updateElementsInDocument(
      document,
      `a[href="file:${paraFile?.fileHash}"]`,
      'href',
      newHref,
    );

    this.updateElementsInDocument(
      document,
      `img[title="${paraFile?.fileHash}"]`,
      'src',
      newHref,
    );

    return document.body.innerHTML;
  }

  private updateElementsInDocument(
    document: Document,
    selector: string,
    attribute: string,
    value: string,
  ): void {
    const elements = document.querySelectorAll(selector);
    elements.forEach(el => {
      el.setAttribute(attribute, value);
    });
  }

  getEntityId(snippetId: string) {
    return `./${snippetId}/`;
  }

  getFilePath(snippetId: string, fileId: string, ext: string) {
    return `./${path.join(snippetId, `${fileId}.${ext}`)}`;
  }
}
