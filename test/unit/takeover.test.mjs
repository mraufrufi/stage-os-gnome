import test from 'node:test';
import assert from 'node:assert/strict';

import {Undo} from '../../extension/lib/undo.js';
import {barApps, barClick, barInsets, barRect, splitBarRects, clockText, clockLines, oneBarRects, ONE_BAR, processAge, iconSizes, stripInset} from '../../extension/lib/bar.js';

test('undo takes steps back newest first', () => {
    const u = new Undo(), log = [];
    u.push(() => log.push(1));
    u.push(() => log.push(2));
    u.push(() => log.push(3));
    assert.deepEqual(u.run(), []);
    assert.deepEqual(log, [3, 2, 1]);
    assert.equal(u.size, 0);
});

test('one failing step does not stop the others', () => {
    const errors = [];
    const u = new Undo((what, e) => errors.push([what, e.message])), log = [];
    u.push(() => log.push('a'), 'a');
    u.push(() => { throw new Error('boom'); }, 'broken');
    u.push(() => log.push('c'), 'c');
    assert.deepEqual(u.run(), ['broken']);
    assert.deepEqual(log, ['c', 'a']);
    assert.deepEqual(errors, [['broken', 'boom']]);
});

test('set and patch put things back exactly (own property or not)', () => {
    class Proto { f() { return 'proto'; } }
    const o = new Proto();
    o.g = function () { return 'own'; };
    o.x = 1;
    const u = new Undo();
    u.set(o, 'x', 2);
    u.patch(o, 'f', orig => function () { return `mine+${orig.call(this)}`; });
    u.patch(o, 'g', orig => function () { return `mine+${orig.call(this)}`; });
    assert.equal(o.x, 2);
    assert.equal(o.f(), 'mine+proto');
    assert.equal(o.g(), 'mine+own');
    u.run();
    assert.equal(o.x, 1);
    assert.equal(Object.hasOwn(o, 'f'), false, 'f must be the prototype\'s again');
    assert.equal(o.f(), 'proto');
    assert.equal(o.g(), 'own');
});

test('a patch someone patched over becomes a pass-through, theirs stays', () => {
    const o = {f: () => 'gnome'};
    const u = new Undo();
    u.patch(o, 'f', orig => () => `stage(${orig()})`);
    const ours = o.f;
    o.f = () => `other(${ours()})`;   // another extension wraps ours
    assert.equal(o.f(), 'other(stage(gnome))');
    u.run();
    assert.equal(o.f(), 'other(gnome)');
});

test('the bar sits at the bottom by default, or the top', () => {
    const m = {x: 0, y: 0, width: 1920, height: 1080};
    assert.deepEqual(barRect(m, 52), {x: 0, y: 1028, w: 1920, h: 52});
    assert.deepEqual(barRect(m, 52, 'top'), {x: 0, y: 0, w: 1920, h: 52});
    const m2 = {x: 1920, y: 200, width: 1280, height: 720};
    assert.deepEqual(barRect(m2, 52), {x: 1920, y: 868, w: 1280, h: 52});
});

test('insets: what the bar takes from the free area', () => {
    const m = {x: 0, y: 0, width: 1920, height: 1080};
    assert.deepEqual(barInsets(m, barRect(m, 52)), {top: 0, bottom: 52});
    assert.deepEqual(barInsets(m, barRect(m, 52, 'top')), {top: 52, bottom: 0});
    assert.deepEqual(barInsets(m, null), {top: 0, bottom: 0});
    assert.deepEqual(barInsets(m, {x: 0, y: 0, w: 1920, h: 0}), {top: 0, bottom: 0});
});

test('the clock reads like the template', () => {
    const t = {weekday: 1, day: 30, month: 11, hour: 10, minute: 3};
    assert.equal(clockText(t), 'Mon 30 Nov 10:03');
    assert.equal(clockText({...t, hour: 0}, '12h'), 'Mon 30 Nov 12:03 AM');
    assert.equal(clockText({...t, hour: 12}, '12h'), 'Mon 30 Nov 12:03 PM');
    assert.equal(clockText({...t, hour: 23, weekday: 0, month: 1, day: 2}, '12h'), 'Sun 2 Jan 11:03 PM');
});

test('process age from /proc: login or long running', () => {
    const stat = '724210 (cat) R 724209 724210 724209 0 -1 4194304 524 0 0 0 0 0 0 0 25 5 1 0 325420 18210816 1879';
    assert.ok(Math.abs(processAge(stat, '3254.21 20255.83') - 0.01) < 1e-6);
    assert.ok(Math.abs(processAge(stat, '3354.20 1') - 100) < 1e-6);
    // a command name with spaces and a bracket must not shift the fields
    const odd = '42 (gnome shell) x) S 1 2 3 0 -1 0 0 0 0 0 0 0 0 0 20 0 1 0 1000 0 0';
    assert.equal(processAge(odd, '20.5 0'), 10.5);
    assert.equal(processAge('', '1 2'), null);
    assert.equal(processAge(stat, 'nonsense'), null);
});

test('one button per app, first opened first, with focus and minimized', () => {
    const apps = barApps([
        {app: 'b', seq: 5, focused: false, minimized: true},
        {app: 'a', seq: 3, focused: false, minimized: false},
        {app: 'b', seq: 2, focused: true, minimized: false},
        {app: 'c', seq: 9, focused: false, minimized: true},
        {app: '', seq: 1},
    ]);
    assert.deepEqual(apps.map(a => a.app), ['b', 'a', 'c']);
    assert.deepEqual(apps[0], {app: 'b', windows: 2, focused: true, minimized: false, first: 2, pinned: false});
    assert.equal(apps[2].minimized, true);
    assert.equal(barClick(apps[0]), 'minimize');
    assert.equal(barClick(apps[1]), 'activate');
    assert.equal(barClick(apps[2]), 'activate');
});

test('pinned favourites come first, in their order, open or not', () => {
    const wins = [
        {app: 'term', seq: 1, focused: true, minimized: false},
        {app: 'firefox', seq: 4, focused: false, minimized: false},
        {app: 'files', seq: 2, focused: false, minimized: true},
    ];
    const apps = barApps(wins, ['assistant-stage.desktop', 'firefox', 'firefox', '', 'files']);
    assert.deepEqual(apps.map(a => a.app), ['assistant-stage.desktop', 'firefox', 'files', 'term']);
    assert.deepEqual(apps.map(a => a.pinned), [true, true, true, false]);
    assert.equal(apps[0].windows, 0);
    assert.equal(barClick(apps[0]), 'launch');     // pinned, not open: starts it
    assert.equal(barClick(apps[1]), 'activate');
    assert.equal(barClick(apps[2]), 'activate');   // minimized: comes back
    assert.equal(barClick(apps[3]), 'minimize');
    assert.deepEqual(barApps(wins).map(a => a.app), ['term', 'files', 'firefox']);
});


test('four bar parts keep the ask surface centred and remain separate across screen sizes and sides',()=>{
    for(const width of [640,1024,1366,1920]) for(const side of ['left','right']) {
        const m={x:1920,y:120,width,height:768};
        const r=splitBarRects(m,{side,statusWidth:350,appsHeight:5000});
        assert.equal(r.ask.x+r.ask.w/2,width/2);
        assert.ok(r.super.x+r.super.w<r.ask.x);assert.ok(r.ask.x+r.ask.w<r.status.x);
        assert.ok(r.apps.y>=m.y&&r.apps.y+r.apps.h<m.y+m.height-48);
        assert.equal(r.apps.x,side==='left'?m.x+6:m.x+m.width-6-r.apps.w);   // 6 px from the edge (11 Dec)
        assert.equal(r.super.x,6);assert.equal(r.status.x+r.status.w,width-6);
    }
});

// 12 Dec (the owner): ask and status in one bar; A (centred) by default, B (edge to edge) in Settings
test('one bar: centred A is at most 940 wide in the middle; the field fills between the mark and the status', () => {
    for (const width of [1024, 1366, 1920, 3840]) {
        const m = {x: 0, y: 0, width, height: 1080};
        const r = oneBarRects(m, {statusWidth: 260});
        assert.equal(r.one.w, Math.min(940, width - 12));
        assert.ok(Math.abs(r.one.x + r.one.w / 2 - width / 2) <= 1);
        assert.equal(r.super.x, r.one.x + 6);
        assert.equal(r.status.x + r.status.w, r.one.x + r.one.w - 6);
        assert.equal(r.ask.x, r.super.x + r.super.w + 6);
        assert.equal(r.ask.x + r.ask.w, r.divider.x - 6);
        assert.equal(r.divider.x, r.status.x - 6);
        for (const k of ['super', 'ask', 'status']) assert.equal(r[k].h, 40);
        assert.equal(r.one.h, ONE_BAR.h);
    }
});

test('one bar: wide B spans the screen 6 px from each side, the field at most 620 and in the screen\'s middle', () => {
    const m = {x: 0, y: 0, width: 1920, height: 1080};
    const r = oneBarRects(m, {statusWidth: 260, layout: 'wide'});
    assert.deepEqual([r.one.x, r.one.w], [6, 1908]);
    assert.equal(r.ask.w, 620);
    assert.equal(r.ask.x + r.ask.w / 2, 960);
    // a narrow screen: the field keeps clear of the mark and the status
    const n = oneBarRects({x: 0, y: 0, width: 900, height: 700}, {statusWidth: 300, layout: 'wide'});
    assert.ok(n.ask.x >= n.super.x + n.super.w + 6 && n.ask.x + n.ask.w <= n.divider.x - 6);
    // a status too wide for the bar is held to under half of it
    assert.ok(oneBarRects(m, {statusWidth: 2000}).status.w <= 940 * 0.56);
});

test('the clock on two lines: the time, then the day', () => {
    assert.deepEqual(clockLines({weekday: 6, day: 12, month: 12, hour: 9, minute: 41}), {time: '09:41', date: 'Sat 12 Dec'});
    assert.equal(clockLines({weekday: 6, day: 12, month: 12, hour: 21, minute: 5}, '12h').time, '9:05 PM');
});

// 16 Dec (the owner): "increase or decrease the icon size, in the floating bar and Applications"
test('icon size: three steps, medium as before; the strip widens and windows keep clear of it', () => {
    assert.deepEqual([iconSizes('medium').strip, iconSizes('medium').stripW, stripInset('medium')], [24, 50, 62]);
    assert.ok(iconSizes('small').strip < iconSizes('medium').strip && iconSizes('medium').strip < iconSizes('large').strip);
    assert.ok(iconSizes('large').library > iconSizes('medium').library && iconSizes('small').library < iconSizes('medium').library);
    assert.equal(iconSizes('nonsense'), iconSizes('medium'));
    for (const level of ['small', 'medium', 'large']) {
        const z = iconSizes(level);
        assert.ok(z.button > z.strip && z.stripW > z.button, level);
        const m = {x: 0, y: 0, width: 1920, height: 1080};
        const r = oneBarRects(m, {side: 'right', stripW: z.stripW});
        assert.equal(r.apps.w, z.stripW);
        assert.equal(r.apps.x + r.apps.w, 1920 - 6, 'still 6 px from the edge');
        assert.equal(splitBarRects(m, {stripW: z.stripW}).apps.w, z.stripW);
    }
});

// 19 Dec (the user): apps in the bar, Ask in the exact centre, the bar growing evenly for many apps
test('apps in the bar: Ask centred in the bar whatever the two sides hold; nothing overlaps', async () => {
    const {appsBarRects, APPS_BAR} = await import('../../extension/lib/bar.js');
    for (const width of [1024, 1366, 1920, 3840]) for (const appsWidth of [0, 76, 228, 600, 2000]) for (const layout of ['centred', 'wide']) {
        const m = {x: 0, y: 0, width, height: 1080};
        const r = appsBarRects(m, {statusWidth: 300, appsWidth, layout});
        const mid = r.one.x + r.one.w / 2;
        assert.ok(Math.abs(r.ask.x + r.ask.w / 2 - mid) <= 1, `centred ${width} ${appsWidth} ${layout}`);
        assert.ok(r.one.x >= 6 && r.one.x + r.one.w <= width - 6, 'on the screen');
        assert.ok(r.apps.x + r.apps.w <= r.ask.x - APPS_BAR.gap + 0.5, 'apps clear of Ask');
        assert.ok(r.status.x >= r.ask.x + r.ask.w + APPS_BAR.gap - 0.5, 'status clear of Ask');
        assert.ok(r.ask.w >= Math.min(APPS_BAR.askMin, r.one.w - 12), 'Ask keeps its least width');
        if (layout === 'wide') assert.ok(Math.abs(r.ask.x + r.ask.w / 2 - width / 2) <= 1, 'wide: the screen\'s middle');
        assert.equal(r.hasApps, appsWidth > 0);
    }
    // centred: at least the usual 940; wider for many apps, both sides at once
    const m = {x: 0, y: 0, width: 1920, height: 1080};
    const few = appsBarRects(m, {statusWidth: 260, appsWidth: 76});
    assert.ok(few.one.w >= 940 && few.ask.w === APPS_BAR.askMax, JSON.stringify(few));
    const many = appsBarRects(m, {statusWidth: 260, appsWidth: 500});
    assert.ok(many.one.w > few.one.w && many.apps.w === 500 && many.ask.w === APPS_BAR.askMax, JSON.stringify(many));
    // too many for the screen: Ask at its least width, the apps held to the rest
    const lots = appsBarRects({x: 0, y: 0, width: 1366, height: 768}, {statusWidth: 260, appsWidth: 2000});
    assert.equal(lots.ask.w, APPS_BAR.askMin);
    assert.ok(lots.apps.w < 2000 && lots.apps.w > 0);
});
