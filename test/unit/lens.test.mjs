import test from 'node:test';
import assert from 'node:assert/strict';
import {lensPlaces, layoutLens, evidenceLinks, memorySummary, compassItems, fullCard, itemText} from '../../extension/lib/lens.js';
import {frameBox, visibleBox, intersects} from '../../extension/lib/camera.js';

const now = Date.parse('2026-12-07T12:00:00Z');
test('opened metrics, comparisons and checklists retain zero values, units, notes and completion state', () => {
    assert.equal(itemText({label:'Cost', value:0, unit:'CAD', note:'Included'}), 'Cost  ·  0  ·  CAD  ·  Included');
    assert.equal(itemText({label:'Read it', done:false}), '○ Read it');
    assert.equal(itemText({label:'Done', done:true}), '✓ Done');
    const c=fullCard({id:'metric',kind:'metric',value:0,unit:'errors',series:[1,2,0]});
    assert.deepEqual(c.fullLines,['0 errors','History: 1 → 2 → 0']);
});
test('v4 keeps only asks and moving work at home; references belong to hubs and old asks have safe orbit dots', () => {
    const p = lensPlaces({cards: [
        {id: 'ask', status: 'needs-you', kind: 'task', createdAt: now},
        {id: 'old', status: 'needs-you', kind: 'task', createdAt: now - 2 * 86400e3},
        {id: 'working', status: 'working', kind: 'task'},
        {id: 'done', status: 'done', kind: 'task'},
        {id: 'photo', kind: 'image', createdAt: now, query: 'My garden'},
        {id: 'plan', kind: 'note', pin: true, project: 'Stage OS'},
    ], decisions: [{id: 'yes', title: 'Decide'}]}, {now});
    assert.deepEqual(p.needs.map(c => c.id), ['dec/yes', 'ask']);
    assert.deepEqual(p.motion.map(c => c.id), ['working']);
    assert.deepEqual(p.orbit.map(c => c.id), ['old']);
    assert.equal(p.found[0].title, 'My garden');
    assert.equal(p.library.reduce((n, h) => n + h.members.length, 0), 2);
    const grown = lensPlaces({cards: [{id: 'old', status: 'needs-you', createdAt: now - 2 * 86400e3}]},
        {now, grown: new Set(['old'])});
    assert.equal(grown.orbit.length, 0); assert.equal(grown.needs[0].id, 'old');
    const slug=lensPlaces({cards:[{id:'code',project:'stage-os',kind:'note',pin:true}]},{now});
    assert.equal(slug.projects.filter(h=>h.title==='Stage OS').length,1);
    assert.equal(slug.projects.find(h=>h.title==='Stage OS').count,1);
    const source={cards:[{id:'live',project:'stage-os',kind:'task',status:'working'}]};
    let p2=lensPlaces(source,{now});
    const root=p2.projects.find(h=>h.title==='Stage OS'), child=root.members[0];
    p2=lensPlaces(source,{now,expanded:new Set([root.id,child.id])});
    assert.equal(p2.motion[0].id,'live');
    const ref=p2.projects.find(c=>c.sourceId==='live');
    assert.ok(ref && ref.id!=='live','a project reference must not move the live home card');
});

test('opening hubs retains all original content and explicit relation labels', () => {
    const cards = [{id: 'a', kind: 'note', project: 'One', pin: true,
        lines: Array.from({length: 30}, (_, i) => `Line ${i}`), links: [{to: 'b', label: 'checks'}]},
    {id: 'b', kind: 'note', project: 'Two', pin: true}];
    let p = lensPlaces({cards}, {now});
    assert.equal(p.links[0].label, 'checks');
    assert.ok(p.links[0].from.startsWith('hub:library:'));
    assert.ok(p.links.some(l=>l.from==='hub:projects:one' && l.to==='hub:projects:two' && l.label==='checks'));
    p = lensPlaces({cards}, {now, expanded: new Set(p.library.map(h => h.id))});
    const a = p.library.find(c => c.id === 'a');
    assert.equal(a.fullLines.length, 30); assert.equal(a.lines.length, 4);
    assert.ok(a.parentHub); assert.ok(p.links.some(l => l.to === 'a'));
    assert.deepEqual(evidenceLinks([{id: 'x'}, {id: 'y'}]), []);
});

const region = (id, n = 1) => ({id, title: id, tiles: Array.from({length: n}, (_, i) =>
    ({id: `${id}-${i}`, w: 560, h: 330, card: true})), dots: []});
test('home framing does not change when far places grow; directional places stay off home', () => {
    const home = [region('needs', 2), region('motion', 2)];
    const a = layoutLens(home), b = layoutLens([...home, region('library', 200), region('memory'),
        region('projects', 20), region('found', 150), region('apps')]);
    assert.deepEqual(a.home, b.home);
    const vp = {x: 24, y: 100, w: 1232, h: 550};
    const cam = frameBox(b.home, vp, 0.95, 1), visible = visibleBox(cam, vp);
    for (const id of ['library', 'memory', 'projects', 'found', 'apps'])
        assert.equal(intersects(b.regions[id], visible), false, id);
    assert.ok(b.regions.library.x < b.home.x && b.regions.memory.x > b.home.x + b.home.w);
    const rs = Object.entries(b.regions);
    for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++)
        assert.equal(intersects(rs[i][1], rs[j][1]), false, `${rs[i][0]} overlaps ${rs[j][0]}`);
    const chips = compassItems(b, cam, vp, rs.map(([id]) => ({id, title: id, count: 2})));
    assert.ok(chips.some(c => c.id === 'library' && c.arrow === '←'));
    assert.ok(!chips.some(c => c.id === 'needs'));
});

test('expanded hub fan makes room for a long card and never overlaps its neighbours', () => {
    const r = region('library', 2);
    r.tiles.push({id: 'child1', w: 760, h: 2200, card: true, parentHub: 'library-0'},
        {id: 'child2', w: 560, h: 400, card: true, parentHub: 'library-0'},
        {id: 'child3', w: 560, h: 400, card: true, parentHub: 'library-0'});
    const l = layoutLens([r]), ts = Object.values(l.tiles);
    for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++)
        assert.equal(intersects(ts[i], ts[j]), false, `${i}/${j}`);
});

test('Memory counts five zones, keeps documents read-only, and lists dated learning newest first', () => {
    const s = memorySummary({nodes: [{id: 'hub', hub: true}, {id: 'me', cat: 'center'},
        {id: 'd', cat: 'docs', src: 'a'}, {id: 'p', cat: 'project', src: 'p'},
        {id: 'a', cat: 'archive'}, {id: 't', cat: 'talk'},
        {id: 'old', cat: 'people', src: 'people', date: '2026-12-01'},
        {id: 'new', cat: 'rules', src: 'rules', date: '2026-12-07'}]});
    assert.deepEqual(s.zones.map(z => [z.id, z.count]), [['mind', 2], ['work', 1], ['docs', 1], ['archive', 1], ['talk', 1]]);
    assert.deepEqual(s.learned.map(n => n.id), ['new', 'old']);
    assert.equal(s.people[0].id, 'old');
});

test('Home follows the original left/right columns and central orbit, including an empty side',()=>{
    const orbit={id:'orbit',title:'Earlier',tiles:[],dots:[{id:'old'}]};
    for(const id of ['needs','motion']) {
        const l=layoutLens([region(id,5),orbit]),first=l.tiles[id+'-0'],second=l.tiles[id+'-1'],third=l.tiles[id+'-2'];
        assert.equal(first.x,id==='needs'?-1220:660);assert.equal(first.y,-380);
        assert.equal(second.x,first.x);assert.equal(second.y,first.y+first.h+60);
        assert.equal(third.y,first.y);
        assert.equal(l.mark.x,0);assert.equal(l.mark.y,0);
        assert.ok(!intersects(l.regions[id],l.regions.orbit));
        assert.equal(l.dots.old.d,30);assert.equal(l.dots.old.y,270);
    }
});

test('home has the original central breathing room even when it has no cards',()=>{
    const l=layoutLens([]);
    assert.deepEqual(l.home,{x:-650,y:-310,w:1300,h:620});
});

test('waiting dots never sit on a card: three to a row between the columns, below any card they would touch', () => {
    const orbit = {id: 'orbit', title: 'Earlier', tiles: [], dots: Array.from({length: 8}, (_, i) => ({id: 'old' + i}))};
    const l = layoutLens([region('needs', 6), region('motion', 6), orbit]);
    const cards = Object.values(l.tiles);
    for (let i = 0; i < 8; i++) {
        const d = l.dots['old' + i], box = {x: d.x - 100, y: d.y, w: 230, h: 130};
        assert.ok(!cards.some(t => intersects(box, t)), `dot ${i} at ${d.x},${d.y} sits on a card`);
        assert.ok(Math.abs(d.x + 15) <= 420, `dot ${i} outside the middle: ${d.x}`);
    }
});

test('Needs you holds what its count says: the waiting dots sit under its cards, inside its place', () => {
    const needs = {...region('needs', 1), dots: Array.from({length: 5}, (_, i) => ({id: 'w' + i}))};
    const l = layoutLens([needs, region('motion', 2)]);
    const card = l.tiles['needs-0'], place = l.regions.needs;
    for (let i = 0; i < 5; i++) {
        const d = l.dots['w' + i], box = {x: d.x - 100, y: d.y, w: 230, h: 130};
        assert.ok(d.y > card.y + card.h, `dot ${i} is not under the card`);
        assert.ok(!intersects(box, card), `dot ${i} sits on the card`);
        assert.ok(box.x >= place.x && box.x + box.w <= place.x + place.w && box.y + box.h <= place.y + place.h, `dot ${i} is outside Needs you`);
    }
});
