import { parseTaskEntry, taskEntryText } from './task-entry';
import { Tasks } from '@model/tasks';

describe('Task quick entry', () => {
  const now = new Date(2026, 11, 9, 10, 15);
  const sections = [
    { id: 'preparation', content: 'Preparation', kind: 'section' },
    { id: 'measurements', content: 'Reference scans', kind: 'section' },
  ] as Tasks[];
  it('combines natural-language date/time, tags, priority and section syntax', () => {
    const parsed = parseTaskEntry(
      'Align detector tomorrow at 14:00 @beamline p2 /Preparation',
      sections,
      now,
    );
    expect(parsed).toMatchObject({
      content: 'Align detector',
      tags: ['beamline'],
      priority: 2,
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
    const text = 'Measure 14 keV at 2 mA using /data/run42 /Unknown sample p21';
    expect(parseTaskEntry(text, sections, now)).toEqual({ content: text, tags: [] });
  });
  it('lets a user opt out of date recognition without deleting their words', () => {
    expect(parseTaskEntry('Discuss tomorrow at 14:00', sections, now, new Set(['date']))).toEqual({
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
      priority: 2,
      dueAt: new Date(2026, 11, 10, 14, 30).toISOString(),
      dueHasTime: true,
    } as Tasks;
    expect(parseTaskEntry(taskEntryText(original), sections, now)).toMatchObject(original);
  });
  it('preserves line breaks and blank lines around parsed metadata', () => {
    const parsed = parseTaskEntry(
      'Align detector\nRecord reference @beam p2\n\nSave results',
      sections,
      now,
    );
    expect(parsed.content).toBe('Align detector\nRecord reference\n\nSave results');
    expect(parsed.tags).toEqual(['beam']);
    expect(parsed.priority).toBe(2);
    expect(parseTaskEntry('First\n@beam Second', sections, now).content).toBe('First\nSecond');
    expect(taskEntryText({ content: parsed.content, tags: [], priority: 4 } as Tasks)).toBe(
      parsed.content,
    );
  });
});
