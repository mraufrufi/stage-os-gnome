// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Library search: the apps (our fuzzy matching, as the composer),
// files and settings from GNOME's own search providers (the very ones its overview holds: Files and Settings), and
// Ask Mantiq last. Rows: {group, kind: 'app'|'file'|'setting'|'ask', id, label, sub, entry?, provider?}
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {searchApps, whenText} from '../lib/apps.js';
import {remoteGroup} from '../lib/composer.js';
import {guard} from '../lib/guard.js';
import {_, N_, fmt} from '../lib/i18n.js';

// the groups stay English in the rows (they are compared); the results list shows them with _(group)
// Translators: the headings of the search results in Applications
export const GROUPS = [N_('Apps'), N_('Files'), N_('Settings'), N_('Ask Mantiq')];
const DELAY_MS = 120, BUDGET_MS = 3000, PER = 4;

function within(promise, ms) {
    let id = 0;
    const timeout = new Promise(resolve => {
        id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, guard('apps/search', () => {
            id = 0;
            resolve(null);
            return GLib.SOURCE_REMOVE;
        }));
    });
    return Promise.race([promise, timeout]).finally(() => {
        if (id) GLib.source_remove(id);
    });
}

export class AppsSearch {
    // catalog: apps/catalog.js; onRows(rows): the rows changed
    constructor(catalog, onRows) {
        this._catalog = catalog;
        this._onRows = onRows;
        this._remote = new Map();   // group -> {provider, terms, items}
        this._serial = 0;
        this.q = '';
        this.rows = [];
    }

    destroy() {
        this.cancel();
        this._onRows = null;
    }

    cancel() {
        this._cancel?.cancel();
        this._cancel = null;
        if (this._delayId) GLib.source_remove(this._delayId);
        this._delayId = 0;
    }

    get providers() {
        return (Main.overview.searchController?._searchResults?._providers ?? []).filter(p => p.isRemoteProvider)
            .map(p => ({p, group: remoteGroup(p.appInfo?.get_id() ?? p.id, p.appInfo?.get_name())}))
            .filter(x => x.group === 'Files' || x.group === 'Settings');
    }

    set(q) {
        q = String(q ?? '').trim();
        if (q === this.q) return;
        this.q = q;
        this.cancel();
        this._remote.clear();
        this._build();
        if (!q) return;
        this._delayId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, DELAY_MS, guard('apps/search', () => {
            this._delayId = 0;
            this._ask(q).catch(e => console.warn(`stage-world: apps search: ${e.message}`));
            return GLib.SOURCE_REMOVE;
        }));
    }

    // The installed apps, groups or favourites changed while the words stayed the same. Keep the remote
    // results and any pending provider requests; only rebuild the rows from the current catalog.
    refresh() {
        this._build();
    }

    async _ask(q) {
        const serial = ++this._serial;
        const cancel = this._cancel = new Gio.Cancellable();
        const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
        await Promise.all(this.providers.map(async ({p, group}) => {
            try {
                const ids = await within(p.getInitialResultSet(terms, cancel), BUDGET_MS);
                if (cancel.is_cancelled() || !ids?.length) return;
                const some = (p.filterResults ? p.filterResults(ids, PER) : ids).slice(0, PER);
                const metas = await within(p.getResultMetas(some, cancel), BUDGET_MS);
                if (!metas?.length || cancel.is_cancelled() || serial !== this._serial) return;
                this._remote.set(group, {provider: p, terms, metas: new Map(metas.map(m => [m.id, m])),
                    items: metas.map(m => ({id: m.id, name: m.name, description: m.description}))});
                this._build();
            } catch (e) {
                if (!e.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    console.warn(`stage-world: apps search, ${group}: ${e.message}`);
            }
        }));
    }

    _build() {
        const q = this.q;
        const rows = [];
        if (q) {
            const now = Date.now();
            for (const e of searchApps(q, this._catalog.entries, 6)) {
                const last = this._catalog.lastOpened(e.id);
                rows.push({group: 'Apps', kind: 'app', id: e.id, entry: e, label: e.name,
                    // Translators: under an app found in Applications; {when} is "today 14:05", "Monday 14:05", "5 Nov"
                    sub: [_(e.kind), last ? fmt(_('last opened {when}'), {when: whenText(last, now)}) : e.generic || e.description]
                        .filter(Boolean).join(' · ')});
            }
            for (const group of ['Files', 'Settings']) {
                const r = this._remote.get(group);
                for (const it of r?.items ?? []) {
                    rows.push({group, kind: group === 'Files' ? 'file' : 'setting', id: it.id, label: it.name,
                        sub: it.description || (group === 'Settings' ? _('opens GNOME Settings at that page') : ''),
                        provider: r.provider, terms: r.terms, meta: r.metas.get(it.id)});
                }
            }
            // Translators: the last search result in Applications: {words} are the words typed, sent to Mantiq
            rows.push({group: 'Ask Mantiq', kind: 'ask', id: q, label: fmt(_('“{words}” → ask Mantiq'), {words: q}),
                sub: _('for anything that is not an app, a file or a setting')});
        }
        this.rows = rows;
        this._onRows?.(rows);
    }
}
