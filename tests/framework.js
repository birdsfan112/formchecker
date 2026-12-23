/**
 * Tiny test framework shared by tests.js and tests/unit/*.test.js. No dependencies.
 *
 *   section('Rep counting');
 *   test('counts five clean push-ups', () => { ... });
 *
 * Tests may be async. Values that come out of the app live in a separate JavaScript
 * "realm" (see harness.js), so compare structures with same(), not deepStrictEqual.
 */
const tests = [];
let currentSection = '';

function section(name) { currentSection = name; }
function test(name, fn) { tests.push({ name: currentSection ? `${currentSection} › ${name}` : name, fn }); }

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}
function assertEquals(actual, expected, message) {
  if (actual !== expected) throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}: ${message}`);
}
function assertCloseTo(actual, expected, tolerance, message) {
  if (!(Math.abs(actual - expected) <= tolerance)) throw new Error(`Expected ~${expected} (±${tolerance}), got ${actual}: ${message}`);
}
function assertThrows(fn, expectedSubstring, message) {
  try { fn(); }
  catch (e) {
    if (expectedSubstring && !String(e.message).includes(expectedSubstring)) {
      throw new Error(`Threw "${e.message}" but expected it to mention "${expectedSubstring}": ${message}`);
    }
    return;
  }
  throw new Error(`Expected an error but none was thrown: ${message}`);
}
function same(actual, expected, message) {
  const a = JSON.stringify(actual), b = JSON.stringify(expected);
  if (a !== b) throw new Error(`Expected ${b}, got ${a}: ${message}`);
}
function includes(haystack, needle, message) {
  if (!haystack.includes(needle)) throw new Error(`Expected ${JSON.stringify(haystack)} to include ${JSON.stringify(needle)}: ${message}`);
}

async function run(title) {
  let passed = 0, failed = 0;
  const quiet = process.argv.includes('--quiet');
  console.log(`\n=== ${title} ===\n`);
  for (const { name, fn } of tests) {
    try {
      await fn();
      if (!quiet) console.log(`✓ ${name}`);
      passed++;
    } catch (err) {
      console.log(`✗ ${name}`);
      console.log(`  Error: ${err.message}`);
      if (process.argv.includes('--stack') && err.stack) console.log(err.stack.split('\n').slice(1, 6).join('\n'));
      failed++;
    }
  }
  console.log('\n=== Results ===');
  console.log(`Passed: ${passed}`);
  console.log(`Failed: ${failed}`);
  console.log(`Total:  ${passed + failed}`);
  console.log(failed === 0 ? '\n✓ All tests passed!' : `\n✗ ${failed} test(s) failed`);
  // Set the exit code and let Node finish on its own. (Forcing it with process.exit()
  // right after a burst of output occasionally left the process hanging on Windows.)
  process.exitCode = failed === 0 ? 0 : 1;
}

module.exports = { section, test, assert, assertEquals, assertCloseTo, assertThrows, same, includes, run };
