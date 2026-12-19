import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';

import {cpuPercent, gb, parseMeminfo, parseNetDev, parseStat, pickTemp, placeOf, rate, shortRate, view} from '../../extension/lib/sysmon.js';

test('CPU: busy share between two /proc/stat readings', () => {
    const a = parseStat('cpu  100 0 100 700 100 0 0 0 0 0\ncpu0 1 2 3');
    const b = parseStat('cpu  200 0 150 1000 100 0 0 0 0 0\n');
    assert.deepEqual(a, {idle: 800, total: 1000});
    assert.equal(cpuPercent(a, b), 33);   // 150 busy of 450
    assert.equal(cpuPercent(b, b), 0);
    assert.equal(cpuPercent(null, b), 0);
    assert.equal(parseStat('nothing'), null);
});

test('memory: used is what is not available', () => {
    const m = parseMeminfo('MemTotal:       31000000 kB\nMemFree:  100 kB\nMemAvailable:   10000000 kB\n');
    assert.deepEqual(m, {total: 31000000 * 1024, used: 21000000 * 1024});
    assert.equal(parseMeminfo('MemTotal: 5 kB'), null);
});

test('network: all devices but loopback and bridges; bytes a second', () => {
    const t = `Inter-|   Receive |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 5000 1 0 0 0 0 0 0 5000 1 0 0 0 0 0 0
wlp0s20f3: 1000 1 0 0 0 0 0 0 300 1 0 0 0 0 0 0
docker0: 99 1 0 0 0 0 0 0 99 1 0 0 0 0 0 0
enp1s0: 24 1 0 0 0 0 0 0 0 1 0 0 0 0 0 0`;
    assert.deepEqual(parseNetDev(t), {rx: 1024, tx: 300});
    assert.deepEqual(rate({rx: 0, tx: 0}, {rx: 2000, tx: 500}, 2000), {rx: 1000, tx: 250});
    assert.deepEqual(rate(null, {rx: 1, tx: 1}, 2000), {rx: 0, tx: 0});
});

test('temperature: the package first, then any CPU zone, then any', () => {
    assert.equal(pickTemp([{type: 'acpitz', temp: 40000}, {type: 'x86_pkg_temp', temp: 58400}]), 58);
    assert.equal(pickTemp([{type: 'acpitz', temp: 40000}, {type: 'k10temp', temp: 61000}]), 61);
    assert.equal(pickTemp([{type: 'acpitz', temp: 40000}]), 40);
    assert.equal(pickTemp([{type: 'x', temp: NaN}]), null);
});

test('figures as shown: short sizes and rates; red when the disk or memory runs out', () => {
    assert.equal(gb(20.1e9), '20.1');
    assert.equal(gb(285e9), '285');
    assert.deepEqual([shortRate(1.2e6), shortRate(40e3), shortRate(12), shortRate(3e9)], ['1.2M', '40K', '0', '3.0G']);
    const v = view({cpu: 23, temp: 58, mem: {total: 30e9, used: 20.1e9}, disk: {size: 285e9, free: 13e9}, net: {rx: 1.2e6, tx: 40e3}});
    assert.deepEqual([v.cpu, v.memPct, v.mem, v.diskPct, v.disk, v.diskLow, v.memLow, v.down, v.up],
        [23, 67, '20.1 / 30.0 GB', 95, '13.0 GB left', true, false, '1.2M', '40K']);
    assert.equal(view({}).mem, '—');
});

test('where it shows: off, the bar or a card; anything else is off; the schema agrees', () => {
    assert.deepEqual(['bar', 'card', 'off', 'x', undefined].map(placeOf), ['bar', 'card', 'off', 'off', 'off']);
    const xml = readFileSync(new URL('../../extension/schemas/org.gnome.shell.extensions.stage-world.gschema.xml', import.meta.url), 'utf8');
    assert.match(xml, /<key name="system-monitor" type="s">\s*<choices><choice value="off"\/><choice value="bar"\/><choice value="card"\/><\/choices>\s*<default>'bar'<\/default>/);
});
