// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Library presentation; catalog ownership, learning and launching remain unchanged.
import {allGroups} from './apps.js';
import {_, N_} from './i18n.js';
// the Library's groups, kept and compared in English, shown with _(kind) (the rest are named in lib/apps.js KIND_ORDER)
// Translators: groups of apps in Applications: apps for work (office, development), and pictures, sound and video
const ORDER=[N_('Work'),'Internet','Trading',N_('Media'),'Games','Education','Utilities','System','Other'];
export const libraryKind=kind=>({Development:'Work',Office:'Work',Graphics:'Media',
    'Sound & Video':'Media',Settings:'System'}[kind]??kind??'Other');
export const libraryColumns=width=>Math.max(3,Math.min(9,Math.floor(Math.max(300,width-252)/124)));
export function libraryModel({entries,pinned=[],running=[],category='all',sort='az',launches=[],rows={},learning=true}) {
    const byId=new Map(entries.map(e=>[e.id,e]));
    const pick=ids=>[...new Set(ids)].map(id=>byId.get(id)).filter(Boolean);
    const pins=pick(pinned),live=running.map(r=>byId.get(r.id)??r);
    const nav=[{id:'all',label:_('All apps'),icon:'view-grid-symbolic',count:entries.length},
        // Translators: a group in Applications: the apps pinned to the bar
        {id:'pinned',label:_('Pinned'),icon:'view-pin-symbolic',count:pins.length},
        // Translators: a group in Applications: the apps that have windows open now
        {id:'running',label:_('Running'),icon:'media-playback-start-symbolic',count:live.length}];
    const groups=[...new Set(entries.map(e=>libraryKind(e.kind)))].sort((a,b)=>{
        const ai=ORDER.indexOf(a),bi=ORDER.indexOf(b);
        return (ai<0?ORDER.length:ai)-(bi<0?ORDER.length:bi)||a.localeCompare(b);
    });
    for(const kind of groups)nav.push({id:`kind:${kind}`,label:_(kind),
        icon:({Work:'folder-documents-symbolic',Internet:'web-browser-symbolic',Media:'folder-pictures-symbolic',
            Utilities:'applications-utilities-symbolic',System:'preferences-system-symbolic'}[kind]??'folder-symbolic'),
        count:entries.filter(e=>libraryKind(e.kind)===kind).length});
    // Translators: groups in Applications: apps usually opened at this hour, the most opened this week, apps installed today, apps not opened for 60 days
    const extra=new Map(),names={'for-now':_('For now'),'most-used':_('Most used this week'),new:_('New today'),quiet:_('Quiet')};
    if(learning&&rows.forNow?.ready&&rows.forNow.apps?.length)extra.set('for-now',pick(rows.forNow.apps.map(a=>a.id)));
    if(learning&&rows.mostUsed?.ready&&rows.mostUsed.apps?.length)extra.set('most-used',pick(rows.mostUsed.apps.map(a=>a.id)));
    if(rows.newToday?.length)extra.set('new',pick(rows.newToday));
    if(learning&&rows.quiet?.ready&&rows.quiet.apps?.length)extra.set('quiet',pick(rows.quiet.apps));
    for(const [id,apps] of extra)if(apps.length)nav.push({id,label:names[id],icon:'view-list-symbolic',count:apps.length});
    if(!nav.some(n=>n.id===category))category='all';
    let selected=category==='pinned'?pins:category==='running'?live:extra.get(category)??entries;
    if(category.startsWith('kind:'))selected=entries.filter(e=>libraryKind(e.kind)===category.slice(5));
    const ordered=items=>allGroups(items,sort,launches).flatMap(g=>g.apps),sections=[];
    if(category==='all'&&pins.length) {
        sections.push({id:'pinned',label:_('Pinned'),apps:pins});
        const ids=new Set(pins.map(e=>e.id));
        // Translators: in Applications, the heading over the apps that are not pinned
        sections.push({id:'catalog',label:_('More apps'),apps:ordered(entries.filter(e=>!ids.has(e.id)))});
    }else sections.push({id:'catalog',label:nav.find(n=>n.id===category).label,
        apps:category==='pinned'||extra.has(category)?selected:ordered(selected)});
    return {nav,category,sections,pinned:pins.map(e=>e.id),count:entries.length};
}
