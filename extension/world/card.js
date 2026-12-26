// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Native Stage v4 card: title and status, content, progress and actions, then source/age in a quiet footer.
// Importance colours the border; amber marks requests. Expanded cards retain the complete content.
// Old cards are dots (CardDot) that grow back when tapped.
import {ACCENTS} from '../lib/accent.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {VERTICAL} from '../compat.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import GObject from 'gi://GObject';
import Pango from 'gi://Pango';
import St from 'gi://St';
import {move} from '../motion.js';

import {DOT_CATS} from '../lib/stagecards.js';
import {itemText} from '../lib/lens.js';
import {cardTools} from '../lib/cardtools.js';
import {SystemDetails} from '../sysmon.js';
import {ZoomLabel} from './zoom-label.js';
import {guard} from '../lib/guard.js';
import {_, ngettext, fmt} from '../lib/i18n.js';

export const CARD_W = 560, CARD_H = 300;   // world units (a window's tile is about 580 by 410)

const label = (style, lines = 0) => {
    const l = new ZoomLabel({style_class: style});
    if (lines) {
        l.clutter_text.line_wrap = true;
        l.clutter_text.line_wrap_mode = Pango.WrapMode.WORD_CHAR;
        l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        l.clutter_text.set_lines?.(lines);
    }
    return l;
};

export const Card = GObject.registerClass(
class StageCard extends St.BoxLayout {
    _init(data) {
        super._init({style_class: 'stage-card', ...VERTICAL, reactive: true,
            track_hover: true, can_focus: false});
        this.geom = null;
        // its picture (an image, a PDF's first page, a gallery's first), as the Stage's tiles show it
        this._pic = new St.Widget({style_class: 'stage-card-pic', visible: false, x_expand: true});
        this.add_child(this._pic);
        this.connect('destroy', guard('world/card', () => {
            this.gone = true;
            if (this._unclipId) GLib.source_remove(this._unclipId);
            this._unclipId = 0;
            if (this._syncId) GLib.source_remove(this._syncId);
            this._syncId = 0;
        }));
        const eye = new St.BoxLayout({style_class: 'stage-card-eye'});
        this._eye = label('stage-card-eye-text');
        this._eye.clutter_text.ellipsize=Pango.EllipsizeMode.END;
        this._eye.x_expand = true;
        this._age = label('stage-card-eye-text stage-card-wait');
        this._age.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        eye.add_child(this._eye);
        eye.add_child(this._age);
        eye.style_class='stage-card-footer';this._footer=eye;
        this._title = label('stage-card-title', 2);this._title.x_expand=true;
        this._status=label('stage-card-status');this._status.y_align=Clutter.ActorAlign.CENTER;
        const head=new St.BoxLayout({style_class:'stage-card-top'});head.add_child(this._title);head.add_child(this._status);
        this._lines = label('stage-card-lines', 2);
        this._lines.y_expand = true;
        this.add_child(head);
        this.add_child(this._lines);
        // why the Stage refused a button (16 Dec): until the card changes
        this._refusal = label('stage-card-refusal', 2);
        this._refusal.visible = false;
        this.add_child(this._refusal);
        this._content = new St.BoxLayout({...VERTICAL, style_class: 'stage-card-content', visible: false});
        this.add_child(this._content);
        this._steps = new St.BoxLayout({style_class: 'stage-card-steps', visible: false});
        this.add_child(this._steps);
        this._progress = new St.Widget({style_class: 'stage-card-progress', visible: false, x_expand: true});
        this._progressFill = new St.Widget({style_class: 'stage-card-progress-fill'});
        this._progress.add_child(this._progressFill);
        this.add_child(this._progress);
        this._buttons = new St.BoxLayout({style_class: 'stage-card-buttons', visible: false});
        this.add_child(this._buttons);
        // what the user can always do with a card (12 Dec): Details, Ask, the app it is about, Remove (lib/cardtools.js)
        this._tools = new St.BoxLayout({style_class: 'stage-card-tools', visible: false});
        this.add_child(this._tools);
        // a critical notification says what a click does ("Open the notification")
        this._open = label('stage-card-open');
        this.add_child(this._open);
        this.add_child(new St.Widget({y_expand:true}));this.add_child(eye);
        this._regularChildren=this.get_children();
        this._graphView=new St.Widget({visible:false});this.add_child(this._graphView);
        this._graphCircle=new St.Widget({style_class:'stage-graph-circle',layout_manager:new Clutter.BinLayout()});
        this._graphCount=label('stage-graph-count');
        this._graphCount.set({x_align:Clutter.ActorAlign.CENTER,y_align:Clutter.ActorAlign.CENTER});
        this._graphCircle.add_child(this._graphCount);this._graphView.add_child(this._graphCircle);
        this._graphBadge=new St.Widget({style_class:'stage-graph-badge',x_align:Clutter.ActorAlign.END,y_align:Clutter.ActorAlign.START});
        this._graphCircle.add_child(this._graphBadge);
        this._graphTrail=new St.BoxLayout({style_class:'stage-graph-trail'});
        this._graphName=label('stage-graph-name');this._graphName.x_expand=true;
        this._graphName.clutter_text.ellipsize=Pango.EllipsizeMode.END;
        this._graphAge=label('stage-graph-age');this._graphAge.y_align=Clutter.ActorAlign.CENTER;
        this._graphTrail.add_child(this._graphName);this._graphTrail.add_child(this._graphAge);this._graphView.add_child(this._graphTrail);
        this._graphSub=label('stage-graph-sub',2);this._graphView.add_child(this._graphSub);
        this.update(data);
    }

    // One of the cards a summary lists, shown inside it (its own words, actions and tools, and Back), 12 Dec
    drill(view) {
        if (!this._drill) this._hubData = this.data;
        this._drill = view;
        this.update(this._hubData);
    }

    undrill() {
        if (!this._drill) return false;
        this._drill = null;
        const hub = this._hubData;
        this._hubData = null;
        this.update(hub);
        return true;
    }

    get drilled() {
        return !!this._drill;
    }

    update(data) {
        // while one of its listed cards is shown inside, the summary's own updates wait behind it
        if (this._drill) {
            this._hubData = data;
            data = this._drill;
        }
        this.data = data;
        if (this._refusal) this._refusal.visible = false;
        this.cardId = this._hubData?.id ?? data.id;
        const member = !!data.member && !this.expanded;
        // (a card going away may be updated once more by a relayout already under way: its rows are gone then)
        const eyeRow = this._eye.get_parent();
        if (eyeRow) eyeRow.visible = !member;
        this._eye.text = [data.source??data.eye,data.age].filter(Boolean).join(' · ');
        // Translators: a card's footer: how long it has waited for the user; {time} is a short time ("2 h")
        this._age.text = data.waiting?fmt(_('waiting {time}'),{time:data.waiting}):'';
        const state=data.state??(data.amber?'needs':'reference');
        // Translators: a card's state, small at its top right: it waits for the user ("needs you") or is only there
        // to read ("reference")
        this._status.text=data.stateLabel??(data.amber?_('needs you'):data.status||_('reference'));
        this._status.style_class='stage-card-status '+state;
        this._status.visible=!member&&data.kind!=='hub';
        this._title.text = member ? `○  ${data.title}` : data.title;
        this._title.clutter_text.ellipsize = this.expanded ? Pango.EllipsizeMode.NONE : Pango.EllipsizeMode.END;
        this._title.clutter_text.line_wrap=!!this.expanded;
        this._title.clutter_text.set_lines?.(this.expanded ? -1 : 1);
        const lines = this.expanded ? (data.fullLines ?? data.lines ?? []) : (data.lines ?? []);
        this._lines.text = lines.join('\n');
        this._lines.y_expand = false;
        this._lines.clutter_text.ellipsize = this.expanded ? Pango.EllipsizeMode.NONE : Pango.EllipsizeMode.END;
        this._lines.clutter_text.set_lines?.(this.expanded ? -1 : 2);
        this._lines.visible = lines.length > 0 && !member;
        this._content.destroy_all_children();
        if (this.expanded) {
            if (data.columns?.length) {
                const head = label('stage-card-step');
                head.text = data.columns.map(v => String(v.label ?? v)).join('  ·  ');
                this._content.add_child(head);
            }
            for (const row of data.rows ?? []) {
                const l = label('stage-card-lines', 1);
                l.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
                l.clutter_text.set_lines?.(-1);
                l.text = itemText(row);
                this._content.add_child(l);
            }
            // a summary's items open the card each one lists (12 Dec: "go into detail")
            (data.items ?? []).forEach((row, index) => {
                // one line each, never wrapped: inside a button a wrapped label measured itself as if one word wide
                // and left a tall gap under every item (12 Dec)
                const l = label('stage-card-lines');
                l.clutter_text.line_wrap = false;
                l.clutter_text.ellipsize = Pango.EllipsizeMode.END;
                l.text = itemText(row);
                l.x_expand = true;
                const box = new St.BoxLayout({x_expand: true});
                box.add_child(l);
                const more = label('stage-card-item-more');
                more.text = '›';
                more.y_align = Clutter.ActorAlign.CENTER;
                box.add_child(more);
                const b = new St.Button({style_class: 'stage-card-item', child: box, x_expand: true, can_focus: true,
                    // Translators: a screen reader's name for an item a summary card lists; {item} is its words
                    reactive: true, accessible_name: fmt(_('Open: {item}'), {item: itemText(row)})});
                b.stageOwnInput = true;
                b.connect('clicked', guard('world/card', () => this.onItem?.(index)));
                this._content.add_child(b);
            });
        }
        this._content.visible = this._content.get_n_children() > 0;
        // the system monitor's card: the live details (they read only while the card is on screen)
        if (data.kind === 'sysmon') {
            if (!this._sys) {
                this._sys = new SystemDetails({compact: true});
                this.insert_child_above(this._sys, this._content);
            }
            this._sys.visible = true;
        } else if (this._sys) this._sys.visible = false;
        const amber = !!(data.amber || data.important);
        for (const [cls, on] of [['amber', amber], ['done', !!data.done], ['heading', !!data.heading],
            ['project', data.kind === 'project'], ['hub', data.kind === 'hub'], ['expanded', !!this.expanded],
            ['member', member], ['decision', data.kind === 'decision']])
            if (on) this.add_style_class_name(cls);
            else this.remove_style_class_name(cls);
        for (const imp of ['urgent', 'high', 'medium', 'low'])
            if (data.importance === imp) this.add_style_class_name(`imp-${imp}`);
            else this.remove_style_class_name(`imp-${imp}`);
        this.opacity = data.done ? Math.round(255 * 0.55) : 255;
        // steps: done ●, now ◉, next ○, blocked ✕
        this._steps.destroy_all_children();
        const steps = this.expanded ? (data.fullSteps ?? data.steps ?? []) : (data.steps ?? []);
        this._steps.set(VERTICAL);
        if(this.expanded)for(const s of steps) {
            const mark={done:'●',now:'◉',blocked:'✕'}[s.state]??'○';
            const l=label(`stage-card-step ${s.state}`);l.text=`${mark} ${s.label}`;this._steps.add_child(l);
        } else if(steps.length) {
            const rail=new St.BoxLayout({style_class:'stage-step-rail'});
            steps.forEach((s,i)=>{
                if(i)rail.add_child(new St.Widget({style_class:'stage-step-link',x_expand:true,y_align:Clutter.ActorAlign.CENTER}));
                rail.add_child(new St.Widget({style_class:'stage-step-dot '+s.state,y_align:Clutter.ActorAlign.CENTER}));
            });
            // as v4's .cx-frac: "6 / 8 steps" strong, then "now: <the current step>" small and muted
            const summary=new St.BoxLayout({style_class:'stage-step-frac'});
            // Translators: a card's progress: {done} of its {n} steps are done ("6 / 8 steps")
            const frac=label('stage-step-summary');frac.text=fmt(ngettext('{done} / {n} steps','{done} / {n} steps',steps.length),{done:steps.filter(s=>s.state==='done').length,n:steps.length});
            summary.add_child(frac);
            const current=steps.find(s=>s.state==='now'||s.state==='blocked');
            if(current){const now=label(`stage-step-now${current.state==='blocked'?' warn':''}`);now.clutter_text.ellipsize=Pango.EllipsizeMode.END;
                // Translators: a card's current step, under its progress; {step} is the step's words (from Mantiq)
                now.text=current.state==='blocked'?fmt(_('blocked: {step}'),{step:current.label}):fmt(_('now: {step}'),{step:current.label});now.y_align=Clutter.ActorAlign.END;summary.add_child(now);}
            summary.text=frac.text+(current?`  ·  ${current.label}`:'');   // the words, for the tests
            this._steps.add_child(rail);this._steps.add_child(summary);
        }
        if(steps.length)this.add_style_class_name('has-steps');else this.remove_style_class_name('has-steps');
        this._steps.visible = steps.length > 0 && !member;
        this._progress.visible = data.progress !== null && data.progress !== undefined && !member&&!steps.length;
        this._progressValue = data.progress ?? 0;
        this._syncProgress();
        // buttons: the Stage's actions
        this._buttons.destroy_all_children();
        this.buttons = (this.expanded ? (data.actions ?? []) : (data.actions ?? []).slice(0, 3)).map((a, i) => {
            const b = new St.Button({style_class: `stage-card-button${i === 0 ? ' go' : ''}`, child:new ZoomLabel({text:a.label}),
                can_focus: true, reactive: true});
            b.cardAction = a;
            // GNOME 46's native button consumes its press before the canvas sees it. Let the button own
            // the gesture on both versions, as Applications does, and send the same action through World.
            b.stageOwnInput = true;
            b.connect('clicked', guard('world/card', () => this.onAction?.(a)));
            if (this.wasSent?.(a)) this.markSent(b);   // redrawn while its tap is on its way
            this._buttons.add_child(b);
            return b;
        });
        this._buttons.visible = this.buttons.length > 0 && !member;
        this._tools.destroy_all_children();
        // (a member of a Library, Found or project hub gets its tools once it is opened)
        const tools = this._drill
            // Translators: a card's button back to the summary card it was opened from; keep the ‹ arrow
            ? [{id: 'back', label: _('‹  Back')}, ...cardTools(data, {expanded: true, app: data.appLink ?? null}).filter(t => t.id !== 'less')]
            : cardTools({...data, member}, {expanded: !!this.expanded, app: data.appLink ?? null});
        this.tools = tools.map(t => {
            const b = new St.Button({style_class: `stage-card-tool ${t.id}`, child: new ZoomLabel({text: t.id === 'remove' ? '×' : t.label}),
                can_focus: true, reactive: true, accessible_name: t.label, x_expand: t.id === 'remove' ? false : false});
            b.cardTool = t;
            b.stageOwnInput = true;
            b.connect('clicked', guard('world/card', () => this.onTool?.(t)));
            if (t.id === 'remove') this._tools.add_child(new St.Widget({x_expand: true}));
            this._tools.add_child(b);
            return b;
        });
        this._tools.visible = this.tools.length > 0 && !member;
        this._open.visible = !!data.open || member;
        if (member) this._open.text = data.age || '';
        else if (data.open) this._open.text = `${data.open}  ›`;
        // Translators: a screen reader's last word for a card: what a click does (opens it)
        const what = data.open ?? (this.buttons.length ? this.buttons.map(b => b.label).join(', ') : _('Open'));
        this.accessible_name = `${data.eye}: ${data.title}. ${what}`;
        const graph=(data.kind==='hub'||data.member)&&!this.expanded;
        this._graphView.visible=graph;
        for(const [cls,on] of [['graph',graph],['graph-member',graph&&!!data.member],['graph-fan',graph&&!!data.fan]])
            if(on)this.add_style_class_name(cls);else this.remove_style_class_name(cls);
        if(graph) {
            for(const child of this._regularChildren)child.hide();
            const d=data.diameter??78,w=data.size?.w??600,h=data.size?.h??d+200;
            this._graphView.set_size(w,h);
            const x=data.fan==='l'?w-d:data.fan?0:(w-d)/2;
            this._graphCircle.set({x,y:0,width:d,height:d});
            this._graphCircle.style_class='stage-graph-circle'+(data.amber?' amber':'')+(data.expanded?' open':'')+(data.member?' member':'');
            this._graphCircle.style=data.member?`border-color: ${DOT_CATS[data.cat]??'#8A8F99'};`:null;
            this._graphCount.text=data.count?String(data.count):String(data.title||'?').slice(0,1);
            this._graphCount.visible=!data.member;
            this._graphBadge.style_class='stage-graph-badge '+String(data.dot||'');this._graphBadge.visible=!!data.dot;
            this._graphBadge.set({margin_top:d*.14,margin_right:d*.14});
            this._graphName.text=data.title;this._graphAge.text=data.age??'';this._graphAge.visible=!!data.member;
            this._graphName.x_expand=data.fan!=='r';
            const tx=data.fan==='r'?d+26:0,tw=data.fan?w-d-26:w;
            this._graphTrail.set({x:tx,y:data.fan?Math.max(0,(d-54)/2):d+22,width:tw,height:data.fan?54:64});
            this._graphName.style=`text-align: ${data.fan==='l'?'right':data.fan?'left':'center'};`;
            this._graphSub.text=data.sub??'';this._graphSub.visible=!!data.sub&&!data.fan;
            this._graphSub.set({x:0,y:d+90,width:w,height:100});
        } else {
            // The expanding spacer/header are not explicitly toggled by the regular content update.
            this._regularChildren[1].show();this._regularChildren.at(-2).show();
        }
    }

    // the fill follows the bar's own allocated width: only once it has one (a new card is not on the stage yet, and
    // asking its size then makes GNOME warn); allocating the card calls this again
    _syncProgress() {
        if (!this._progress.visible || !this._progress.has_allocation()) return;
        const box = this._progress.get_allocation_box();
        const w = box.get_width(), h = box.get_height();
        if (w > 0) this._progressFill.set_size(Math.round(w * this._progressValue / 100), h);
    }

    vfunc_allocate(box) {
        super.vfunc_allocate(box);
        // the fill follows the bar's new width just after this allocation (sizing a child while allocating would
        // make GNOME lay it out again and warn)
        const w = this._progress.visible && this._progress.has_allocation() ? this._progress.get_allocation_box().get_width() : 0;
        if (w && w !== this._barW && !this._syncId) {
            this._syncId = GLib.idle_add(GLib.PRIORITY_DEFAULT, guard('world/card', () => {
                this._syncId = 0;
                if (!this.gone) {
                    this._barW = this._progress.get_allocation_box().get_width();
                    this._syncProgress();
                }
                return GLib.SOURCE_REMOVE;
            }));
        }
    }

    // the picture's file (fetched from the Stage's /media)
    setPic(file) {
        if (!file || this.gone) return;
        try {
            this._pic.style = `background-image: url("file://${file}"); background-size: cover;`;
            this._pic.show();
            this.hasPic = true;
        } catch {}   // the card went while its picture came
    }

    get title() {
        return this.data?.title ?? '';
    }

    setExpanded(on) {
        this.expanded = on;
        this.update(this.data);
    }

    measureExpanded() {
        this.set_width(760);
        this.set_height(-1);
        const [, h] = this.get_preferred_height(760);
        return {w: 760, h: Math.max(220, Math.ceil(h))};
    }

    // the card's button under an actor (a press inside the card), or null
    buttonAt(actor) {
        for (let a = actor; a && a !== this; a = a.get_parent())
            if (a.cardAction) return a;
        return null;
    }

    // Place the card at a layout box; animate when `ms` is given.
    // the Stage refused a button: the buttons as they were, and why under the words
    markRefused(why) {
        this.update(this.data);
        this._refusal.text = String(why ?? '');
        this._refusal.visible = !!this._refusal.text;
    }

    // a button whose action went out: "✓ Sent", not tappable again for a while
    markSent(b) {
        b.reactive = false;
        b.add_style_class_name('sent');
        const label = b.get_child();
        // Translators: a card's button once its tap has gone to Mantiq; keep the ✓ at the start
        if (label && 'text' in label && !String(label.text).startsWith('✓')) label.text = _('✓ Sent');
    }

    setGeometry(g, ms = 0) {
        if (!g) return;
        this.geom = g;
        const props = {x: g.x, y: g.y, width: g.w, height: g.h};
        // growing taller (opened, or a dot becoming its card): its words stay inside while it grows
        if (ms > 0 && g.h > this.height + 1) {
            this.clip_to_allocation = true;
            if (this._unclipId) GLib.source_remove(this._unclipId);
            this._unclipId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms + 40, guard('world/card', () => {
                this._unclipId = 0;
                this.clip_to_allocation = false;
                return GLib.SOURCE_REMOVE;
            }));
        }
        move(this,props,ms);
    }

    previewBox() {
        return this.geom ? {...this.geom.preview} : null;
    }

    setSelected(on) {
        if (on) this.add_style_pseudo_class('selected');
        else this.remove_style_pseudo_class('selected');
    }
});

// An old card as a dot (the Stage's aging): a ball in its category's colour, its title and age under it; a tap
// grows it back into its card.
export const CardDot = GObject.registerClass(
class StageCardDot extends St.BoxLayout {
    _init(data) {
        super._init({style_class: 'stage-card-dot', ...VERTICAL, reactive: true,
            track_hover: true});
        this._ball = new St.Widget({style_class: 'stage-card-dot-ball', x_align: Clutter.ActorAlign.CENTER});
        this._name = label('stage-card-dot-name');
        this._name.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._age = label('stage-card-dot-age');
        this.add_child(this._ball);
        this.add_child(this._name);
        this.add_child(this._age);
        this.update(data);
    }

    // One of the cards a summary lists, shown inside it (its own words, actions and tools, and Back), 12 Dec
    drill(view) {
        if (!this._drill) this._hubData = this.data;
        this._drill = view;
        this.update(this._hubData);
    }

    undrill() {
        if (!this._drill) return false;
        this._drill = null;
        const hub = this._hubData;
        this._hubData = null;
        this.update(hub);
        return true;
    }

    get drilled() {
        return !!this._drill;
    }

    update(data) {
        // while one of its listed cards is shown inside, the summary's own updates wait behind it
        if (this._drill) {
            this._hubData = data;
            data = this._drill;
        }
        this.data = data;
        this.cardId = this._hubData?.id ?? data.id;
        this._name.text = data.title;
        if (data.orbit) this.add_style_class_name('orbit'); else this.remove_style_class_name('orbit');
        this._age.text = data.age ?? '';
        const accent = ACCENTS.find(a => Main.layoutManager.uiGroup.has_style_class_name(`stage-accent-${a.id}`)) ?? ACCENTS[0];
        const colour = data.orbit ? accent.main : DOT_CATS[data.cat] ?? '#8A8F99';
        this._ball.style = `background-color: ${colour};`;
        // Translators: a screen reader's name for an old card shown as a dot; {title} is the card's title, {age} how old
        // it is; a click grows the dot back into its card
        this.accessible_name = fmt(_('{title}, {age}. Grow it back'), {title: data.title, age: data.age});
    }

    setGeometry(g, w, ms = 0) {
        if (!g) return;
        const props = {x: g.x + g.d / 2 - w / 2, y: g.y, width: w};
        move(this,props,ms);
    }
});
