const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'tools/poe-class-checker/index.html'), 'utf8');
const defaults = { pcPseType: '3', pcPdClass: '4', pcPortWatts: '30' };
const fields = Object.fromEntries(Object.entries(defaults).map(([name, value]) => [name, { value }]));
const handlers = {};
const nodes = {};
const events = [];
const timers = [];
let copied = '';
let printed = 0;
let states = 0;

for (const name of ['result', 'status', 'headline', 'summary', 'details', 'evidence']) {
  nodes['[data-' + name + ']'] = {
    textContent: '', innerHTML: '',
    setAttribute() {},
    classList: { contains: (kind) => nodes['[data-status]'].className?.split(' ').includes(kind) },
    querySelectorAll: () => [...nodes['[data-details]'].innerHTML.matchAll(/<li>(.*?)<\/li>/g)]
      .map((match) => ({ textContent: match[1].replace(/<wbr>/g, '') }))
  };
}
for (const name of ['copy', 'print']) {
  nodes['[data-' + name + ']'] = { textContent: '', addEventListener: (_, callback) => handlers[name] = callback };
}
const form = { elements: fields, addEventListener: (name, callback) => handlers[name] = callback };
const tool = { dataset: { tool: 'poeclass' }, querySelector: (selector) => selector === 'form' ? form : nodes[selector], querySelectorAll: () => [] };
vm.runInNewContext(fs.readFileSync(path.join(root, 'assets/app.js'), 'utf8'), {
  document: { querySelector: (selector) => selector === '[data-tool]' ? tool : null },
  window: { location: { pathname: '/tools/poe-class-checker/' }, gtag: (...event) => events.push(event), print: () => printed++ },
  FormData: class { get(name) { return fields[name]?.value ?? null; } },
  navigator: { clipboard: { writeText: async (value) => copied = value } },
  setTimeout: (callback) => timers.push(callback)
});

function result() {
  return ['status', 'headline', 'summary'].map((name) => nodes['[data-' + name + ']'].textContent)
    .join('\n') + nodes['[data-details]'].innerHTML;
}

function run(values = {}) {
  for (const [name, value] of Object.entries(values)) fields[name].value = String(value);
  handlers.input();
  const fromInput = result();
  handlers.change();
  const fromChange = result();
  assert.equal(fromChange, fromInput);
  assert.doesNotMatch(fromChange, /NaN|Infinity|undefined|<script>/);
  states++;
  return nodes['[data-status]'].textContent;
}

function reset() {
  for (const [name, value] of Object.entries(defaults)) fields[name].value = value;
  handlers.reset();
  while (timers.length) timers.shift()();
}

function options(name) {
  const select = html.match(new RegExp('<select[^>]*name="' + name + '"[^>]*>(.*?)</select>'));
  assert(select, 'Missing select ' + name);
  return [...select[1].matchAll(/<option value="([^"]+)"/g)].map((match) => match[1]);
}

(async () => {
  const limits = {
    1: [3, 15.4], 2: [4, 30], 3: [6, 60],
    '3-two': [4, 30], '3-four': [6, 60], 4: [8, 90]
  };
  const allocation = [15.4, 4, 7, 15.4, 30, 45, 60, 75, 90];
  assert.deepEqual(options('pcPseType').sort(), Object.keys(limits).sort());
  assert.deepEqual(options('pcPdClass'), ['unknown', ...allocation.map((_, index) => String(index))]);
  assert.equal(run(), 'Declared class fit');
  for (const [source, [maxClass, maxWatts]] of Object.entries(limits)) {
    for (const [pdClass, required] of allocation.entries()) {
      for (const port of [0, required - 0.1, required, maxWatts, maxWatts + 0.1]) {
        const expected = port > maxWatts ? 'Check input'
          : pdClass > maxClass || (port !== 0 && port < required) ? 'Class mismatch'
          : source === '3' && pdClass >= 5 ? 'Four-pair support unverified'
          : port === 0 ? 'Port ceiling unverified'
          : 'Declared class fit';
        assert.equal(run({ pcPseType: source, pcPdClass: pdClass, pcPortWatts: port }), expected,
          [source, pdClass, port].join(' / '));
      }
    }
    assert.equal(run({ pcPseType: source, pcPdClass: 'unknown', pcPortWatts: maxWatts }), 'PD class unverified');
  }
  reset();
  assert.equal(run({ pcPseType: 1, pcPdClass: 0, pcPortWatts: 15.4 }), 'Declared class fit');
  assert.match(result(), /15\.4 W.*13 W/);
  assert.match(result(), /Legacy Class 0/);
  handlers.submit({ preventDefault() {} });
  await handlers.copy({ currentTarget: nodes['[data-copy]'] });
  assert.match(copied, /Type 1 → Class 0/);
  assert.match(copied, /https:\/\/cablechecklab\.com\/tools\/poe-class-checker\//);
  handlers.print();
  assert.equal(printed, 1);
  for (const [name, invalid] of Object.entries({
    pcPseType: ['', 'x', 'constructor', 0, 5],
    pcPdClass: ['', -1, 9, 0.5, 'invalid'],
    pcPortWatts: ['', -0.1, 'NaN', 'Infinity', '<script>']
  })) {
    for (const bad of invalid) {
      reset();
      assert.equal(run({ [name]: bad }), 'Check input');
    }
  }
  await handlers.copy({ currentTarget: nodes['[data-copy]'] });
  assert.match(copied, /Check input/);
  assert.doesNotMatch(copied, /Declared class fit/);
  reset();
  assert.equal(run(), 'Declared class fit');
  for (const [name, value] of Object.entries(defaults)) assert.equal(fields[name].value, value);
  for (const event of ['tool_run', 'tool_result', 'reset_tool', 'copy_result', 'print_result']) {
    assert(events.some((entry) => entry[1] === event));
  }
  console.log('PASS: ' + states + ' PoE class states; Class 0, Type 3 variants, unknowns, wattage limits, Reset, Copy and Print invocation.');
})();
