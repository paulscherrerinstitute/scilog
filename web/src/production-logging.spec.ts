import { disableRoutineConsoleOutput } from './production-logging';

describe('production console logging', () => {
  it('discards routine messages without forwarding their object arguments', () => {
    const output = jasmine.createSpyObj<Console>('console', ['log', 'debug', 'info']);
    const original = { log: output.log, debug: output.debug, info: output.info };
    disableRoutineConsoleOutput(output);

    const component = { element: document.createElement('div') };
    output.log(component);
    output.debug(component);
    output.info(component);

    expect(original.log).not.toHaveBeenCalled();
    expect(original.debug).not.toHaveBeenCalled();
    expect(original.info).not.toHaveBeenCalled();
  });

  it('preserves warnings and errors', () => {
    const output = jasmine.createSpyObj<Console>('console', [
      'log',
      'debug',
      'info',
      'warn',
      'error',
    ]);
    const warn = output.warn;
    const error = output.error;
    disableRoutineConsoleOutput(output);

    output.warn('warning');
    output.error('error');

    expect(warn).toHaveBeenCalledOnceWith('warning');
    expect(error).toHaveBeenCalledOnceWith('error');
  });
});
