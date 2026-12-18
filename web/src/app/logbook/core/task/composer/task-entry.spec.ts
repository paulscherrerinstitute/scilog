import { parseTaskEntry, taskEntryText, literalTaskWords } from './task-entry';
import { Tasks } from '@model/tasks';

describe('Task quick entry', () => {
  const now = new Date(2026, 11, 9, 10, 15);
  const sections = [
    { id: 'preparation', content: 'Preparation', kind: 'section' },
    { id: 'measurements', content: 'Reference scans', kind: 'section' },
  ] as Tasks[];
  it('combines natural-language date/time, tags and section syntax', () => {
    const parsed = parseTaskEntry(
      'Align detector tomorrow at 14:00 @beamline /Preparation',
      sections,
      now,
    );
    expect(parsed).toMatchObject({
      content: 'Align detector',
      tags: ['beamline'],
      parentId: 'preparation',
      dueHasTime: true,
    });
    const date = new Date(parsed.dueAt);
    expect([
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
      date.getHours(),
      date.getMinutes(),
    ]).toEqual([2026, 11, 10, 14, 0]);
  });
  it('treats quoted metadata as one token without reinterpreting its contents', () => {
    const choices = [
      { id: 's', content: 'Scans' },
      { id: 'q', content: 'Scans @beam data' },
    ] as Tasks[];
    const task = { content: 'Align', tags: ['dark /Scans frames'] } as Tasks;
    expect(parseTaskEntry(taskEntryText(task), choices, now)).toEqual({
      content: 'Align',
      tags: task.tags,
    });
    expect(parseTaskEntry('Align /"Scans @beam data"', choices, now)).toEqual({
      content: 'Align',
      tags: [],
      parentId: 'q',
    });
    expect(parseTaskEntry('Align /"Unknown tomorrow @beam"', choices, now)).toEqual({
      content: 'Align /"Unknown tomorrow @beam"',
      tags: [],
    });
  });
  it('keeps former priority tokens in task text', () => {
    const content = 'Compare p1 P2 p3 P4';
    expect(parseTaskEntry(content, sections, now)).toEqual({ content, tags: [] });
  });
  it('uses Chrono for dates beyond a small list of hand-coded keywords', () => {
    const parsed = parseTaskEntry('Check vacuum in two hours', sections, now);
    expect(parsed.content).toBe('Check vacuum');
    expect(new Date(parsed.dueAt).getTime() - now.getTime()).toBe(2 * 60 * 60 * 1000);
  });
  it('accepts quoted labels and sections and deduplicates tags', () => {
    const parsed = parseTaskEntry(
      'Scan @"dark frames" @beamline @beamline /"Reference scans"',
      sections,
      now,
    );
    expect(parsed).toMatchObject({
      content: 'Scan',
      tags: ['dark frames', 'beamline'],
      parentId: 'measurements',
    });
  });
  it('keeps scientific numbers, units, paths and unknown sections literal', () => {
    const text = 'Measure 14 keV at 2 mA using /data/run42 /Unknown sample1';
    expect(parseTaskEntry(text, sections, now)).toEqual({ content: text, tags: [] });
  });
  it.each([
    'Buy milk',
    'Call at 5',
    'Call at 5 with Jo',
    'Check Monday shift notes',
    'Check Friday 12/3',
    'Call Friday at 5',
    'Check March',
    'Check morning',
    'Call on Monday or Friday',
    'Review by Monday or Friday',
    'Measure in two m',
    'Check Friday shift notes',
    'Check 2026',
    'Measure at 5 unknownUnits',
    'Measure at 3 counts',
    'Measure 5 days',
    'Measure at 5 pmol',
    'Check 5 minutes',
    'Call Alice',
    'Check in with Alex',
    'Ask May about the budget',
    'We may need more samples',
    'Meet at the main entrance',
    'Check the vacuum pump',
    'Follow up with Sam',
    'Order 5 replacement cables',
    'Move box 3 to shelf 4',
    'Review PR #1108',
    'Compare runs 12 and 13',
    'Install Python 3.12',
    'Update firmware to v2.3.1',
    'Check samples A1 and B2',
    'Repeat 3 times',
    'Collect 100 frames',
    'Email alice@example.com',
    'Read the notes in /data/run42',
    'Look at 3 proposals',
    'Stop at 5 samples',
    'Replace the sun sensor',
    'Check the sun',
    'Compare Monday and Friday',
    'Review Monday or Friday',
    'Review the March report',
    'Check Fri data',
    'Review morning shift notes',
    'Check the evening shift notes',
    'Take notes during the night shift',
  ])('saves the dateless title "%s" without highlighting any metadata', (content) => {
    const spans = [];
    expect(parseTaskEntry(content, sections, now, [], spans)).toEqual({ content, tags: [] });
    expect(spans).toEqual([]);
  });

  it.each([
    ['Call on Friday with Jo', 'Call with Jo'],
    ['Review today', 'Review'],
    ['Review tonight', 'Review'],
    ['Review on Monday', 'Review'],
    ['Review this Wednesday', 'Review'],
    ['Review next Friday at 5 pm', 'Review'],
    ['Review by Friday', 'Review'],
    ['Review by tomorrow', 'Review'],
    ['Review by 14:00', 'Review'],
    ['Review at 14:00', 'Review'],
    ['Review 5:30 am', 'Review'],
    ['Review 5 pm', 'Review'],
    ['Review 2026-12-20', 'Review'],
    ['Review 20 December', 'Review'],
    ['Review December 20', 'Review'],
    ['Review 20 Dec 2026', 'Review'],
    ['Review in 3 days', 'Review'],
    ['Review Friday @beam', 'Review'],
    ['Take 10 s exposure Friday', 'Take 10 s exposure'],
    ['Set pressure at 5 bar tomorrow at 14:00', 'Set pressure at 5 bar'],
    ['Review 12/3 at 5 pm', 'Review 12/3'],
    ['Review tomorrow with Bob', 'Review with Bob'],
    ['Review at 5 pm with Jo', 'Review with Jo'],
    ['Review tomorrow morning with Jo', 'Review with Jo'],
    ['Check the pump Friday', 'Check the pump'],
    ['Look at 3 proposals tomorrow', 'Look at 3 proposals'],
  ])('recognizes a schedule in "%s"', (text, content) => {
    const draft = parseTaskEntry(text, sections, now);
    expect(draft.content).toBe(content);
    expect(draft.dueAt).toBeDefined();
  });

  it.each([
    'Set pressure at 5 bar',
    'Take 10 s exposure',
    'Wait 5 min',
    'Load sample 12/3',
    'Heat at 20 °C',
    'Detector at 2 m',
    'Run at 12 fps',
    'Count for 2 hours',
    'Hold at 5bar, then ramp to 20°C',
    'Set detector at -20 °F',
    'Use 1.5e-3 mbar and 2.5 μA',
    'Measure at 2 Å',
    'Record at 60 rpm',
    'Scan at 5 %',
    'Align at 2 m/s',
    'Measure in 5 m',
    'Wait 5 min and record for 10 s',
    'Count for two hours',
    'Wait 2h30min',
    'Measure at 10 mTorr',
    'Scan at 5 mm2',
    'Expose for 10s',
    'Wait 5min',
  ])('keeps the entire measurement or identifier literal in "%s"', (content) => {
    expect(parseTaskEntry(content, sections, now)).toEqual({ content, tags: [] });
  });

  it.each([
    'keV',
    'MeV',
    'GeV',
    'eV',
    'mA',
    'µA',
    'uA',
    'nA',
    'pA',
    'mV',
    'kV',
    'MHz',
    'kHz',
    'Hz',
    'mm',
    'cm',
    'nm',
    'µm',
    'um',
    'mbar',
    'hPa',
    'Pa',
    'mT',
    'T',
    'K',
  ])('preserves the previously supported unit %s', (unit) => {
    const content = 'Measure at 5 ' + unit;
    expect(parseTaskEntry(content, sections, now)).toEqual({ content, tags: [] });
  });

  it.each([
    ['in 5 min', 5],
    ['in 2 hours', 120],
    ['in 2h30min', 150],
    ['in 1 hour and 30 minutes', 90],
  ] as const)('still schedules an explicit delay of %s', (delay, minutes) => {
    expect(parseTaskEntry('Review ' + delay, sections, now)).toMatchObject({
      content: 'Review',
      dueAt: new Date(now.getTime() + minutes * 60000).toISOString(),
    });
  });

  it.each([
    ['tomorrow at 5 pm', 17],
    ['tomorrow at 5 AM', 5],
    ['tomorrow at 14:00', 14],
    ['December 10th at 14:00', 14],
    ['2026-12-10 at 14:00', 14],
  ] as const)('preserves clock or calendar syntax in "%s"', (when, hour) => {
    expect(parseTaskEntry('Review ' + when, sections, now)).toMatchObject({
      content: 'Review',
      dueAt: new Date(2026, 11, 10, hour).toISOString(),
    });
  });

  it.each(['Set pressure tomorrow at 5 bar', 'Set pressure at 5 bar tomorrow'])(
    'extracts the day without attaching a measurement to it in "%s"',
    (text) => {
      const parsed = parseTaskEntry(text, sections, now);
      expect(parsed).toMatchObject({ content: 'Set pressure at 5 bar', dueHasTime: false });
      expect(new Date(parsed.dueAt).getDate()).toBe(10);
    },
  );

  it('highlights the full deadline and leaves a following tag independent', () => {
    const text = 'Check detector by Friday @beam';
    const spans = [];
    const parsed = parseTaskEntry(text, sections, now, [], spans);
    expect(parsed).toMatchObject({ content: 'Check detector', tags: ['beam'], dueHasTime: false });
    expect(new Date(parsed.dueAt).getDay()).toBe(5);
    expect(spans.map((span) => text.slice(span.start, span.end))).toEqual(['by Friday', '@beam']);
  });

  it('keeps the preposition attached to a measurement before a bare clock time', () => {
    expect(parseTaskEntry('Set pressure at 5 bar 14:00', sections, now)).toMatchObject({
      content: 'Set pressure at 5 bar',
      dueAt: new Date(2026, 11, 9, 14).toISOString(),
    });
  });

  it('recognizes slash dates with an explicit year', () => {
    const parsed = parseTaskEntry('Review 12/3/2027', sections, now);
    expect(parsed.content).toBe('Review');
    expect(new Date(parsed.dueAt).getFullYear()).toBe(2027);
  });

  it('extracts only intentional metadata alongside measurements and sample identifiers', () => {
    const content = 'Set sample 12/3 at 5 bar for 10 s';
    const text = content + ' tomorrow at 14:00 @beam /Preparation';
    const spans = [];
    expect(parseTaskEntry(text, sections, now, [], spans)).toEqual({
      content,
      tags: ['beam'],
      parentId: 'preparation',
      dueHasTime: true,
      dueAt: new Date(2026, 11, 10, 14).toISOString(),
    });
    expect(spans.map((span) => text.slice(span.start, span.end))).toEqual([
      'tomorrow at 14:00',
      '@beam',
      '/Preparation',
    ]);
  });

  it('lets a user opt out of date recognition without deleting their words', () => {
    expect(
      parseTaskEntry('Discuss tomorrow at 14:00', sections, now, [
        { field: 'date', start: 8, end: 25 },
      ]),
    ).toEqual({
      content: 'Discuss tomorrow at 14:00',
      tags: [],
    });
  });
  it('does not interpret words inside a label as dates', () => {
    expect(parseTaskEntry('Review @tomorrow', sections, now)).toEqual({
      content: 'Review',
      tags: ['tomorrow'],
    });
  });
  it('does not silently turn a range or recurrence into a one-off due date', () => {
    for (const text of ['Review every Monday', 'Scan from Monday to Friday'])
      expect(parseTaskEntry(text, sections, now).dueAt).toBeUndefined();
  });
  it('round-trips persisted metadata into editable syntax', () => {
    const original = {
      content: 'Align',
      tags: ['dark frames'],
      dueAt: new Date(2026, 11, 10, 14, 30).toISOString(),
      dueHasTime: true,
    } as Tasks;
    expect(parseTaskEntry(taskEntryText(original), sections, now)).toMatchObject(original);
  });
  it('preserves line breaks and blank lines around parsed metadata', () => {
    const parsed = parseTaskEntry(
      'Align detector\nRecord reference @beam\n\nSave results',
      sections,
      now,
    );
    expect(parsed.content).toBe('Align detector\nRecord reference\n\nSave results');
    expect(parsed.tags).toEqual(['beam']);
    expect(parseTaskEntry('First\n@beam Second', sections, now).content).toBe('First\nSecond');
    expect(taskEntryText({ content: parsed.content, tags: [] } as Tasks)).toBe(parsed.content);
  });
  it('round-trips arbitrary persisted labels and escaped names', () => {
    for (const tag of [
      'sample.A',
      'alpha:beta',
      '-beam',
      'dark frames',
      'quote"name',
      'path\\name',
    ]) {
      const original = { content: 'Align', tags: [tag] } as Tasks;
      expect(parseTaskEntry(taskEntryText(original), sections, now)).toEqual({
        content: 'Align',
        tags: [tag],
      });
    }
  });
  it('protects persisted title text independently of natural date recognition', () => {
    for (const content of ['Compare Monday and Friday', 'Review every Monday', 'Review daily']) {
      const original = {
        content,
        tags: ['sample.A'],
        dueAt: '2026-12-20T13:00:45.123Z',
        dueHasTime: true,
      } as Tasks;
      const parsed = parseTaskEntry(
        taskEntryText(original),
        sections,
        now,
        literalTaskWords(content),
      );
      expect(parsed).toEqual(original);
    }
  });
});
