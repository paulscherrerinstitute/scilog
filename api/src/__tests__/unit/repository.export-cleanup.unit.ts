import {expect} from '@loopback/testlab';
import {Response} from '@loopback/rest';
import {securityId} from '@loopback/security';
import {createSandbox, SinonSandbox} from 'sinon';
import fs from 'fs';
import {join} from 'path';
import {tmpdir} from 'os';
import {MongoDataSource} from '../../datasources';
import {Basesnippet} from '../../models';
import {BasesnippetRepository} from '../../repositories';
import {ExportService} from '../../services/export-snippets.service';

describe('Export repository temporary-file cleanup', () => {
  let sandbox: SinonSandbox;
  let datasource: MongoDataSource;
  let repository: BasesnippetRepository;
  let directory: string;
  const user = {[securityId]: 'admin'};

  beforeEach(() => {
    sandbox = createSandbox();
    directory = fs.mkdtempSync(join(tmpdir(), 'scilog-export-cleanup-'));
    datasource = new MongoDataSource({name: 'mongo', connector: 'memory'});
    repository = new BasesnippetRepository(datasource);
    Object.assign(repository, {basePath: `${directory}/`});
    sandbox
      .stub(repository, 'find')
      .resolves([new Basesnippet({id: 'snippet'})]);
    sandbox.stub(repository, 'create').resolves(new Basesnippet({id: 'job'}));
  });

  afterEach(async () => {
    sandbox.restore();
    fs.rmSync(directory, {recursive: true, force: true});
    await datasource.disconnect();
  });

  function useExportService(failure?: Error) {
    const render = sandbox.stub().callsFake(async () => {
      const file = join(directory, 'job', 'export.pdf');
      fs.writeFileSync(`${file}.0`, 'partial PDF');
      if (failure) throw failure;
      return file;
    });
    Object.defineProperty(repository, 'exportServiceGetter', {
      value: async () => ({exportToPdf: render}) as unknown as ExportService,
      configurable: true,
    });
  }

  it('removes partial files and preserves the rendering error', async () => {
    const failure = new Error('rendering failed');
    useExportService(failure);
    const download = sandbox.stub();
    let caught: unknown;
    try {
      await repository.prepareExport(
        'PDF',
        {download} as unknown as Response,
        user,
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).to.equal(failure);
    expect(fs.existsSync(join(directory, 'job'))).to.be.false();
    expect(download.called).to.be.false();
  });

  it('removes the directory when resolving the export service fails', async () => {
    const failure = new Error('service unavailable');
    Object.defineProperty(repository, 'exportServiceGetter', {
      value: async () => {
        throw failure;
      },
    });
    let caught: unknown;
    try {
      await repository.prepareExport('PDF', {} as Response, user);
    } catch (error) {
      caught = error;
    }
    expect(caught).to.equal(failure);
    expect(fs.existsSync(join(directory, 'job'))).to.be.false();
  });

  it('keeps files until the download callback completes, including download errors', async () => {
    useExportService();
    const download = sandbox.stub();
    const response = {download} as unknown as Response;
    expect(await repository.prepareExport('PDF', response, user)).to.equal(
      response,
    );
    expect(fs.existsSync(join(directory, 'job', 'export.pdf.0'))).to.be.true();
    download.firstCall.args[1](new Error('connection closed'));
    expect(fs.existsSync(join(directory, 'job'))).to.be.false();
  });

  it('removes files when starting the download throws', async () => {
    useExportService();
    const failure = new Error('download failed');
    const response = {
      download: sandbox.stub().throws(failure),
    } as unknown as Response;
    let caught: unknown;
    try {
      await repository.prepareExport('PDF', response, user);
    } catch (error) {
      caught = error;
    }
    expect(caught).to.equal(failure);
    expect(fs.existsSync(join(directory, 'job'))).to.be.false();
  });
});
