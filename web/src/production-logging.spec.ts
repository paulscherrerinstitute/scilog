import { disableRoutineConsoleOutput } from './production-logging';

describe('production console logging', () => {
  it('discards routine messages without forwarding their object arguments', () => {
    const output = {
      log: vi.fn().mockName('console.log'),
      debug: vi.fn().mockName('console.debug'),
      info: vi.fn().mockName('console.info'),
    };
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
    const output = {
      log: vi.fn().mockName('console.log'),
      debug: vi.fn().mockName('console.debug'),
      info: vi.fn().mockName('console.info'),
      warn: vi.fn().mockName('console.warn'),
      error: vi.fn().mockName('console.error'),
    };
    const warn = output.warn;
    const error = output.error;
    disableRoutineConsoleOutput(output);

    output.warn('warning');
    output.error('error');

    expect(warn).toHaveBeenCalledTimes(1);

    expect(warn).toHaveBeenCalledWith('warning');
    expect(error).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledWith('error');
  });
});
