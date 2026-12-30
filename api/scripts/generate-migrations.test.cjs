const assert = require('node:assert/strict');
const {test} = require('node:test');
const {registry} = require('./generate-migrations.cjs');

test('generates ordered, typed migration imports from numbered source files', () => {
  const source = registry([
    '002-second-step.ts',
    'runner.ts',
    '001-first.ts',
    '003-old.js',
    'registry.generated.ts',
  ]);
  assert.match(source, /import Migration2 from '\.\/002-second-step';/);
  assert.match(
    source,
    /id: 1, name: 'first', MigrationClass: Migration1.*id: 2, name: 'second-step', MigrationClass: Migration2/s,
  );
  assert.doesNotMatch(source, /runner|003-old|registry.generated/);
});

test('rejects empty, malformed, duplicate and nonconsecutive migrations', () => {
  assert.throws(() => registry([]), /No numbered migrations/);
  assert.throws(() => registry(['1-first.ts']), /Invalid migration filename/);
  assert.throws(
    () => registry(['001-a.ts', '001-b.ts']),
    /duplicate or missing/,
  );
  assert.throws(
    () => registry(['001-a.ts', '003-c.ts']),
    /duplicate or missing/,
  );
});
