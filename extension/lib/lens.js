// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Stage v4: calm home, directional places, and evidence-backed relationship hubs. No GNOME imports.
import {awayCard} from './away.js';
import {appLink} from './cardtools.js';
import {cardView, needsYou, dueToday, FOUND_KINDS, inWorld, stagePlaces, impRank, statusRank} from './stagecards.js';
import {layoutWorld} from './layout.js';
import {union, intersects, toScreen} from './camera.js';
import {isAppPlace,tilePreview} from './magnetic.js';
import {_, N_, ngettext, fmt, dateLocale, isEnglish} from './i18n.js';

const moving = new Set(['working', 'running', 'waiting', 'blocked', 'paused']);
const text = v => typeof v === 'string' ? v : String(v?.text ?? '');
const title = c => String(c.title || _('Untitled'));
const key = s => encodeURIComponent(String(s).toLowerCase());
const projectKey = name => String(name).toLowerCase().replace(/[ _-]+/g, '');
const projectName = name => ({stageos: 'Stage OS', mantiq: 'Mantiq'}[projectKey(name)] || String(name));
// Translators: a group of cards in the world (Library, Found for you), by what they are
const kinds = {pdf: N_('Documents'), doc: N_('Documents'), image: N_('Pictures'), gallery: N_('Pictures'), video: N_('Videos'),
    // Translators: groups of cards in the world: notes, tables, comparisons, links between cards
    note: N_('Notes'), table: N_('Tables'), compare: N_('Comparisons'), dot: N_('Connections')};
// Translators: a group of cards in the world: what fits no other group
const REFERENCE = N_('Reference');
// the groups' names are Stage OS's own words, shown in the user's language; a project's or a search's name is not
const OWN_TOPICS = new Set([...Object.values(kinds), REFERENCE]);
const topicTitle = name => (OWN_TOPICS.has(name) ? _(name) : name);

export function fullCard(c, now = Date.now()) {
    const v = cardView(c, now);
    const lines = [c.value !== null && c.value !== undefined ? `${c.value}${c.unit ? ` ${c.unit}` : ''}` : '',
        ...(c.lines ?? []).map(text), c.excerpt || ''].filter(Boolean);
    return {...v, status: c.status, title: title(c), lines: lines.slice(0, 4),
        // Translators: a card's earlier values, oldest first: 'History: 3 → 5 → 4'
        fullLines: [...lines, ...(Array.isArray(c.series) && c.series.length ? [fmt(_('History: {values}'), {values: c.series.join(' → ')})] : [])],
        fullSteps: (c.steps ?? []).map(s => ({label: String(s.label ?? ''), state: s.state || 'next'})),
        rows: c.rows ?? [], items: c.items ?? [], columns: c.columns ?? [],
        actions: (c.actions ?? []).filter(a => a?.label && (a.say || a.open)),
        appLink: appLink(c),
        // 44 for the tools row (Details, Ask, the app, ×; 12 Dec)
        size: {w: 560, h: Math.min(384, 264 + Math.min(2, (c.lines ?? []).length) * 30 +
            (v.steps.length ? 48 : 0) + (v.actions.length ? 60 : 0) + (v.pic ? 180 : 0))}};
}

export function itemText(row) {
    if (Array.isArray(row)) return row.map(v => text(v) || String(v ?? '')).join('  ·  ');
    if (!row || typeof row !== 'object') return String(row ?? '');
    const name = row.text ?? row.label ?? row.title;
    if (name === undefined) return JSON.stringify(row);
    return [(row.done === true ? '✓ ' : row.done === false ? '○ ' : '') + String(name),
        row.value !== null && row.value !== undefined ? String(row.value) : '', row.unit, row.note].filter(Boolean).join('  ·  ');
}

function topic(c, found = false, ignoreProject = false) {
    const explicit = found && (c.query || c.search || c.for || c.topic);
    if (explicit) return String(explicit);
    if (c.project && !ignoreProject) return projectName(c.project);
    const prefix = /^([^:]{4,40}):\s/.exec(title(c));
    return prefix?.[1] || kinds[c.kind] || REFERENCE;
}

// An edge records an actual card link or a named reference. No inferred application relationships.
export function evidenceLinks(cards) {
    const ids = new Set(cards.map(c => String(c.id))), out = [], seen = new Set();
    const add = (a, b, label) => {
        a = String(a); b = String(b);
        const k = [a, b].sort().join('|');
        if (a === b || !ids.has(a) || !ids.has(b) || seen.has(k)) return;
        // Translators: a line between two linked cards on the Map, when the link has no name of its own
        seen.add(k); out.push({from: a, to: b, label: String(label || _('linked'))});
    };
    for (const c of cards) {
        for (const l of c.links ?? []) if (l?.to) add(c.id, l.to, l.label);
        if (c.kind === 'dot' && c.between?.length === 2) add(c.between[0], c.between[1], c.label || c.title);
        const match = /\((replaces|after|follows)\s+([^)]+)\)/i.exec(title(c));
        if (match) {
            const base = title(c).split(/[:(]/)[0].trim().toLowerCase();
            const other = cards.find(x => x !== c && title(x).toLowerCase().includes(match[2].toLowerCase()) &&
                title(x).toLowerCase().includes(base));
            if (other) add(c.id, other.id, match[1].toLowerCase());
        }
    }
    return out;
}

const hubFace=(h,fan=null)=>{
    const diameter=Math.min(fan?220:420,(fan?110:170)+(fan?30:46)*Math.sqrt(h.count||0));
    return {...h,diameter,fan,size:{w:fan?900:600,h:fan?Math.max(100,diameter):diameter+200}};
};

function hubsFor(cards, place, now) {
    const groups = new Map();
    for (const c of cards) {
        const name = topic(c, place === 'found', place.startsWith('topics:'));
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name).push(c);
    }
    return [...groups].map(([name, members]) => hubFace({id: `hub:${place}:${key(name)}`, kind: 'hub', title: topicTitle(name),
        eye: fmt(ngettext('{n} item', '{n} items', members.length), {n: members.length}), lines: [], actions: [], steps: [],
        members: members.map(c => fullCard(c, now)), count: members.length, region: place,
        amber: members.some(needsYou)}));
}

export function lensPlaces(snapshot, {now = Date.now(), grown = new Set(), expanded = new Set(), world = {}} = {}) {
    const cards = (snapshot?.cards ?? []).filter(inWorld);
    const old = stagePlaces({cards: [], decisions: snapshot?.decisions ?? []}, {now, stageCards: snapshot?.cards ?? [],
        shared: snapshot?.snap?.shared ?? snapshot?.shared ?? null, lang: snapshot?.snap?.lang ?? 'en'});
    const out = {needs: [...old.needs], motion: [], today: [], found: [], library: [], projects: [], orbit: [],
        map: {cards: [], links: []}, headings: [], dots: {needs: [], motion: [], today: [], found: [], map: []},
        links: [], all: new Map(), hubs: new Map()};
    const by = {found: [], library: []};
    for (const c of cards) {
        const v = fullCard(c, now);
        out.all.set(v.id, v);
        if (needsYou(c)) {
            if (c.kind !== 'reminder' && now - (c.createdAt || now) > 86400e3 && !grown.has(c.id))
                out.orbit.push({...v, orbit: true});
            else out.needs.push(v);
        } else if (dueToday(c, now)) out.today.push(v);
        else if (moving.has(c.status)) out.motion.push(v);
        else by[FOUND_KINDS.has(c.kind) && !c.pin && now - (c.updatedAt || c.createdAt || now) <= 86400e3
            ? 'found' : 'library'].push(c);
    }
    out.needs = [...old.needs, ...out.needs.filter(c => !c.decision).sort((a,b) =>
        impRank(a) - impRank(b) || (b.at || 0) - (a.at || 0))];
    // what happened while the user was away leads Today, until "Got it" on any screen
    const away = awayCard(snapshot?.away ?? [], now);
    if (away) {
        out.today.unshift(away);
        out.all.set(away.id, away);
    }
    out.motion.sort((a,b) => statusRank(a, now) - statusRank(b, now) || impRank(a) - impRank(b));
    for (const place of ['library', 'found']) out[place] = hubsFor(by[place], place, now);
    const projectNames = [...new Set(['Mantiq', 'Stage OS', ...cards.map(c => c.project).filter(Boolean).map(projectName)])];
    out.projects = projectNames.map(name => {
        const members = cards.filter(c => projectKey(c.project || '') === projectKey(name));
        return hubFace({id: `hub:projects:${key(name)}`, kind: 'hub', title: name, eye: _('Project'),
            lines: [fmt(ngettext('{n} related card', '{n} related cards', members.length), {n: members.length})],
            members: hubsFor(members, `topics:${name}`, now), count: members.length, region: 'projects',
            actions: [], steps: [], amber: members.some(needsYou)});
    });
    for (const t of world.tiles ?? []) {
        const name = String(t.name || t.title || t.id);
        if (projectNames.some(n => projectKey(n) === projectKey(name))) continue;
        out.projects.push(hubFace({id: `hub:product:${key(t.id)}`, product: String(t.id), kind: 'hub', title: name,
            eye: String(t.dot || t.status || _('Product')), lines: [t.line || t.headline || '', t.next || '',
                t.facts?.lastCommit ? fmt(_('Last commit: {when}'), {when: t.facts.lastCommit}) : ''].filter(Boolean),
            members: [], count: t.facts?.cards ?? 0, actions: [], steps: [], region: 'projects',
            dot:t.dot||t.status||'',sub:String(t.line||t.headline||'').slice(0,80)}));
    }
    // Keep the checked Today feed; do not manufacture events from unrelated cards.
    for (const t of world.today ?? []) out.today.push({id: `today:${key(t.at)}:${key(t.text)}`,
        // (English keeps the system's own time format, as before)
        kind: 'event', title: String(t.text || _('Completed')), eye: new Date(t.at).toLocaleTimeString(isEnglish() ? [] : dateLocale(), {hour: '2-digit', minute: '2-digit'}),
        lines: [t.detail || t.note || ''].filter(Boolean), actions: [], steps: [], size: {w: 560, h: 220}});
    const register = h => {out.hubs.set(h.id, h); for (const m of h.members ?? []) if (m.kind === 'hub') register(m);};
    for (const p of ['library', 'found', 'projects']) out[p].forEach(register);
    const cardEdges = evidenceLinks(cards);
    const hubLinks = hubs => {
        const memberOf = new Map(), links = [], seen = new Set();
        const visit = (members, root) => {
            for (const m of members) {
                if (m.kind === 'hub') visit(m.members, root);
                else memberOf.set(m.id, root);
            }
        };
        for (const h of hubs) visit(h.members ?? [], h.id);
        for (const e of cardEdges) {
            const from = memberOf.get(e.from), to = memberOf.get(e.to), k = [from, to].sort().join('|');
            if (from && to && from !== to && !seen.has(k)) {
                seen.add(k); links.push({from, to, label: e.label,kind:'hub'});
            }
        }
        return links;
    };
    for (const place of ['library', 'found', 'projects']) {
        const hubs = out[place];
        out.links.push(...hubLinks(hubs));
        const append = h => {
            if (!expanded.has(h.id)) return;
            h.expanded = true;
            const visibleIds = new Map();
            for (const [i,m] of h.members.entries()) {
                // Projects refer to cards that also belong to home or Library. Give those references their own
                // actor identity, while actions still address the original Stage card.
                const id = place === 'projects' && m.kind !== 'hub' ? `ref:${h.id}:${m.id}` : m.id;
                visibleIds.set(m.id, id);
                out[place].push({...m,...(m.kind==='hub'?hubFace(m,i%2?'l':'r'):{fan:i%2?'l':'r'}), id, sourceId: id !== m.id ? m.id : undefined,
                    parentHub: h.id, region: place, member: m.kind !== 'hub',
                    size: m.kind === 'hub' ? hubFace(m,i%2?'l':'r').size : {w: 900, h: 100}});
                out.links.push({from: h.id, to: id, label: '',kind:'spoke'});
                if (m.kind === 'hub') append(m);
            }
            out.links.push(...cardEdges.filter(e => visibleIds.has(e.from) && visibleIds.has(e.to))
                .map(e => ({...e, from: visibleIds.get(e.from), to: visibleIds.get(e.to)})));
            if (h.members.some(m => m.kind === 'hub')) out.links.push(...hubLinks(h.members.filter(m => m.kind === 'hub')));
        };
        for (const h of [...hubs]) append(h);
    }
    return out;
}

// Reuse the proven tile packing, then move places into fixed directions around home. Adding a far place
// cannot change home framing. Every region gets its own room, even with hundreds of cards or windows.
export function layoutLens(regions, opts = {}) {
    const layout = layoutWorld(regions, opts);
    for(const r of regions.filter(r=>r.set)) {
        const b=layout.regions[r.id];
        const preview=tilePreview(r.tiles,r.set.frames,r.set.area,{x:b.x+12,y:b.y+12});
        b.w=preview.w+24;b.h=preview.h+24;
        for(const t of preview.tiles) layout.tiles[t.id]={...t,region:r.id,card:false};
    }
    const putTile = (t, x, y) => {
        const dx = x - t.x, dy = y - t.y;
        t.x = x; t.y = y; t.preview.x += dx; t.preview.y += dy;
    };
    // Original v4 geometry: two rows of count hubs, then an opened hub with side-labelled dots.
    for(const r of regions.filter(r=>['library','found','projects'].includes(r.id))) {
        const b=layout.regions[r.id],roots=r.tiles.filter(t=>!t.parentHub);
        const per=Math.max(1,Math.min(r.id==='projects'?7:5,Math.ceil(roots.length/2)));
        roots.forEach((t,i)=>putTile(layout.tiles[t.id],b.x+56+i%per*680+(Math.floor(i/per)%2?170:0),
            b.y+140+Math.floor(i/per)*660+(i%2?60:-20)));
        let fanY=b.y+140+Math.ceil(roots.length/per)*660+400;
        const cx=b.x+56+(Math.min(per,roots.length)-1)*340+300;
        const anchor=(t,input)=>{
            const d=input.diameter??(input.member?78:0);
            if(!d||input.expanded)return;
            t.diameter=d;
            t.anchorX=input.fan==='l'?t.w-d/2:input.fan?d/2:t.w/2;t.anchorY=d/2;
        };
        const fan=parentId=>{
            const parent=layout.tiles[parentId],input=r.tiles.find(t=>t.id===parentId),kids=r.tiles.filter(t=>t.parentHub===parentId);
            if(!kids.length)return;
            const rows=[];for(let i=0;i<kids.length;i+=2)rows.push(kids.slice(i,i+2));
            const total=rows.reduce((n,pair)=>n+Math.max(...pair.map(t=>layout.tiles[t.id].h))+70,0)-70;
            const d=input.diameter??parent.h;
            putTile(parent,cx-parent.w/2,fanY+Math.max(0,(total-d)/2));
            let y=fanY;
            for(const pair of rows) {
                const height=Math.max(...pair.map(t=>layout.tiles[t.id].h));
                pair.forEach((t,j)=>{
                    const g=layout.tiles[t.id],dot=t.diameter??78,gap=d/2+300;
                    putTile(g,j?cx-gap+dot/2-g.w:cx+gap-dot/2,y+(height-g.h)/2);
                });y+=height+70;
            }
            fanY=Math.max(y,parent.y+parent.h)+200;
            for(const t of kids)fan(t.id);
        };
        for(const t of roots)fan(t.id);
        for(const t of r.tiles)anchor(layout.tiles[t.id],t);
        const box=r.tiles.map(t=>layout.tiles[t.id]).reduce(union,null);
        if(box)Object.assign(b,{x:box.x-56,y:box.y-140,w:box.w+112,h:box.h+196});
    }
    const move = (id, x, y) => {
        const b = layout.regions[id]; if (!b) return;
        const dx = x - b.x, dy = y - b.y;
        b.x = x; b.y = y;
        for (const t of Object.values(layout.tiles)) if (t.region === id) {
            t.x += dx; t.y += dy; t.preview.x += dx; t.preview.y += dy;
        }
        for (const d of Object.values(layout.dots)) if (d.region === id) {d.x += dx; d.y += dy;}
    };
    // Match the original lens-v4.js: a 1300×620 centre, with 560-unit
    // cards at ±660 and at most two cards per column, starting at y=-380.
    const n=layout.regions.needs,m=layout.regions.motion||layout.regions.windows;
    const homeColumn=(id,dir)=>{
        const r=regions.find(r=>r.id===id),b=layout.regions[id];if(!r||!b)return;
        const tiles=r.tiles.map(t=>layout.tiles[t.id]);let offset=660;
        for(let i=0;i<tiles.length;i+=2) {
            const pair=tiles.slice(i,i+2),width=Math.max(...pair.map(t=>t.w));let y=-380;
            for(const t of pair){putTile(t,dir<0?-offset-t.w:offset,y);y+=t.h+60;}
            offset+=width+60;
        }
        // its dots (what has waited more than a day) under its first cards, two to a row, inside the column
        const cardBox=tiles.reduce(union,null);
        const ds=Object.values(layout.dots).filter(d=>d.region===id);
        const W=560,L=cardBox?(dir<0?cardBox.x+cardBox.w-W:cardBox.x):(dir<0?-660-W:660);
        const top=cardBox?cardBox.y+cardBox.h+70:-380;
        ds.forEach((d,i)=>Object.assign(d,{x:L+W*(i%2?0.75:0.25)-15,y:top+Math.floor(i/2)*150,d:30}));
        const bounds=[cardBox,...ds.map(d=>({x:d.x-100,y:d.y,w:230,h:130}))].filter(Boolean).reduce(union,null);
        if(bounds)Object.assign(b,{x:bounds.x-56,y:bounds.y-84,w:bounds.w+112,h:bounds.h+112});
    };
    homeColumn('needs',-1);homeColumn(layout.regions.motion?'motion':'windows',1);
    layout.mark={x:0,y:0};
    layout.home=union(union(union(n,m),{x:-650,y:-310,w:1300,h:620}),opts.answer);
    const H=layout.home,gap=1600;
    let leftY=H.y,rightY=H.y,topX=H.x,bottomY=H.y+H.h+gap;
    const appRegions = regions.filter(r=>isAppPlace(r.id));
    if (appRegions.length) {
        // One row, left to right in the order the apps came: the lens slides along it
        // from one app to the next. Each place keeps its own width.
        const appGap = 120, rowGap = 32;
        let y = opts.applicationsOnly?0:H.y + H.h + 420;
        for (let i = 0; i < appRegions.length; i += appRegions.length) {
            const row = appRegions.slice(i, i + appRegions.length);
            const width = row.reduce((sum, r) => sum + layout.regions[r.id].w, 0) + (row.length - 1) * appGap;
            let x = H.x + H.w / 2 - width / 2;
            for (const r of row) {
                move(r.id, x, y);
                x += layout.regions[r.id].w + appGap;
            }
            y += Math.max(...row.map(r => layout.regions[r.id].h)) + rowGap;
        }
        layout.runningApps = appRegions.map(r => layout.regions[r.id]).reduce(union, null);
        bottomY = layout.runningApps.y + layout.runningApps.h + gap;
    }
    for (const [id, b] of Object.entries(layout.regions)) {
        if (id === 'needs' || id === 'motion' || id === 'windows' || isAppPlace(id)) continue;
        if(opts.applicationsOnly&&id==='apps') {
            move(id,-b.w/2,layout.runningApps?layout.runningApps.y+layout.runningApps.h+160:0);continue;
        }
        if (id === 'orbit') {
            const ds = Object.values(layout.dots).filter(d => d.region === id);
            // three to a row, between Needs you and In motion (they start 660 from the middle); a row that would
            // still touch a card moves down below it (11 Dec: a waiting dot sat on a card)
            const PER=3, box=d=>({x:d.x-100,y:d.y,w:230,h:130});
            const cards=Object.values(layout.tiles).filter(t=>t&&Number.isFinite(t.x)&&Number.isFinite(t.w));
            let base=Math.max(270,opts.answer?opts.answer.y+opts.answer.h+60:0);
            for(let row=0;row*PER<ds.length;row++){
                const here=ds.slice(row*PER,row*PER+PER);
                for(let tries=0;tries<20;tries++){
                    here.forEach((d,j)=>{
                        const off=j-(here.length-1)/2;
                        Object.assign(d,{x:off*420-15,y:base-Math.abs(off)*26,d:30});
                    });
                    const hit=cards.filter(t=>here.some(d=>intersects(box(d),t)));
                    if(!hit.length)break;
                    base=Math.max(...hit.map(t=>t.y+t.h))+60;
                }
                base+=150;
            }
            const bounds=ds.map(d=>({x:d.x-100,y:d.y,w:230,h:130})).reduce(union,null);
            if(bounds)Object.assign(b,bounds);
            layout.home = union(layout.home, b);
        } else if (id === 'library') {move(id, H.x - gap - b.w, leftY); leftY += b.h + gap;}
        else if (id === 'memory') {move(id, H.x + H.w + gap, rightY); rightY += b.h + gap;}
        else if (id === 'projects' || id.startsWith('project:')) {
            move(id, topX, H.y - gap - b.h); topX += b.w + gap;
        } else if (id === 'found') {move(id, H.x - gap - b.w, Math.max(H.y + H.h + gap, leftY));}
        else {move(id, H.x + H.w / 2 - b.w / 2, bottomY); bottomY += b.h + gap;}
    }
    if(opts.applicationsOnly)layout.home=layout.runningApps??layout.tiles['apps:place']??{x:0,y:0,w:1600,h:900};
    layout.bounds = Object.values(layout.regions).reduce(union, layout.home);
    return layout;
}

// Compass is in screen space. Chips occupy reserved bands, never the card reading area.
export function compassItems(layout, cam, vp, groups) {
    if (!layout) return [];
    const result = [];
    const apps = groups.filter(g => isAppPlace(g.id));
    const destinations = groups.filter(g => !isAppPlace(g.id));
    if (layout.runningApps && apps.length) destinations.unshift({id: 'running-apps', title: _('Running apps'),
        box: layout.runningApps, count: new Set(apps.flatMap(g=>g.appIds??[g.app??g.id])).size, amber: apps.some(g => g.amber), pinned: true});
    for (const g of destinations) {
        if (g.id === 'orbit') continue;
        const b = g.box ?? layout.regions[g.id]; if (!b) continue;
        const a = toScreen(cam, vp, b.x, b.y), z = toScreen(cam, vp, b.x + b.w, b.y + b.h);
        const screen = {x: a.x, y: a.y, w: z.x - a.x, h: z.y - a.y};
        const visible = {x: Math.max(vp.x, a.x), y: Math.max(vp.y, a.y),
            w: Math.max(0, Math.min(vp.x + vp.w, z.x) - Math.max(vp.x, a.x)),
            h: Math.max(0, Math.min(vp.y + vp.h, z.y) - Math.max(vp.y, a.y))};
        const onScreen = intersects(screen, vp) && visible.w * visible.h > screen.w * screen.h * 0.25;
        if (onScreen && !g.pinned) continue;
        const cx = vp.x + vp.w / 2, cy = vp.y + vp.h / 2;
        const dx = Math.max(a.x, Math.min(z.x, cx)) - cx, dy = Math.max(a.y, Math.min(z.y, cy)) - cy;
        const arrow = onScreen ? '' : Math.abs(dx) / vp.w > Math.abs(dy) / vp.h ? (dx < 0 ? '←' : '→') : (dy < 0 ? '↑' : '↓');
        const count = g.count ?? (g.windows?.length ?? 0) + (g.dots?.length ?? 0) +
            (g.cards?.filter(c => !c.parentHub).reduce((n, c) => n + (c.count ?? 1), 0) ?? 0);
        result.push({id: g.id, title: g.title, arrow, count, amber: !!g.amber, bottom: g.pinned || arrow === '↓', dx});
    }
    return result;
}

// Translators: the parts of Mantiq's memory, as the Memory place shows them
export const MEMORY_ZONES = [['mind', N_("Mantiq's mind")], ['work', N_('Work and projects')],
    // Translators: the parts of Mantiq's memory: the user's documents, the archive, conversations with Mantiq
    ['docs', N_('Your documents')], ['archive', N_('Archive')], ['talk', N_('Conversations')]];
export const memoryZone = n => ['docs', 'archive', 'talk'].includes(n.cat) ? n.cat
    : ['work', 'project'].includes(n.cat) ? 'work' : 'mind';

export function memorySummary(graph = {}) {
    // the graph's centre is the user
    const centre = new Set((graph.nodes ?? []).filter(n => n && n.cat === 'center').map(n => n.id));
    const nodes = (graph.nodes ?? []).filter(n => n && !n.hub && !centre.has(n.id));
    const byId = new Map((graph.nodes ?? []).map(n => [n.id, n]));
    const zoneLinks = new Map();
    for (const l of graph.links ?? []) {
        const a = byId.get(l.s), b = byId.get(l.t);
        if (!a || !b || centre.has(a.id) || centre.has(b.id)) continue;
        const za = memoryZone(a), zb = memoryZone(b);
        if (za === zb) continue;
        const k = [za, zb].sort().join('|');
        const v = zoneLinks.get(k) ?? {from: za, to: zb, count: 0}; v.count++; zoneLinks.set(k, v);
    }
    return {zones: MEMORY_ZONES.map(([id, label]) => ({id, label: _(label), count: nodes.filter(n => memoryZone(n) === id).length})),
        zoneLinks: [...zoneLinks.values()],
        learned: nodes.filter(n => n.src && n.date && ['memory', 'rules', 'journal', 'people', 'project', 'skills'].includes(n.cat))
            .sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 5),
        people: nodes.filter(n => n.src && n.cat === 'people').slice(0, 5), nodes};
}
