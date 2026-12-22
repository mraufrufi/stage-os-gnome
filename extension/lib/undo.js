// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// An undo stack for the takeover: every change to GNOME pushes the step that takes it back. run() takes them back in
// reverse order; one step that fails does not stop the others (GNOME must come back even if one part broke).

export class Undo {
    constructor(onError = () => {}) {
        this._steps = [];
        this._onError = onError;
    }

    push(fn, what = '') {
        this._steps.push({fn, what});
    }

    get size() {
        return this._steps.length;
    }

    // Takes everything back, newest first. Returns the steps that threw.
    run() {
        const failed = [];
        this.timings = [];   // [what, ms] per step, to see which one is slow
        while (this._steps.length) {
            const {fn, what} = this._steps.pop();
            const t0 = Date.now();
            try {
                fn();
            } catch (e) {
                failed.push(what || String(e));
                this._onError(what, e);
            }
            this.timings.push([what, Date.now() - t0]);
        }
        return failed;
    }

    // Replaces obj[name] with make(original) and pushes the step that puts the original back. If someone else
    // patched the same method on top of ours meanwhile, theirs stays and only our layer is taken out of the chain.
    patch(obj, name, make, what = name) {
        const had = Object.hasOwn(obj, name);
        const before = obj[name];
        const inner = make(before);
        const layer = {on: true};
        const mine = function (...args) {
            return layer.on ? inner.apply(this, args) : before?.apply(this, args);
        };
        obj[name] = mine;
        this.push(() => {
            layer.on = false;   // if someone patched over us, our layer stays in their chain as a pass-through
            if (obj[name] !== mine) return;
            if (had) obj[name] = before;
            else delete obj[name];
        }, what);
        return mine;
    }

    // Sets obj[prop] = value and pushes the step that sets the old value back.
    set(obj, prop, value, what = prop) {
        const before = obj[prop];
        obj[prop] = value;
        this.push(() => { obj[prop] = before; }, what);
    }
}
