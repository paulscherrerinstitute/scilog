/** Keep production diagnostics without retaining routine console arguments. */
export function disableRoutineConsoleOutput(
  output: Pick<Console, 'log' | 'debug' | 'info'> = console,
): void {
  const noop = () => {};
  output.log = noop;
  output.debug = noop;
  output.info = noop;
}
