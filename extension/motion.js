// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// Small, interruptible actor transitions. Native system menus retain GNOME's popup motion.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
export {MOTION} from './lib/motion.js';
import {MOTION} from './lib/motion.js';
// GNOME's animations switch, and Stage OS's own Smooth motion (Settings › Look): off, the lens jumps
let smooth=true;
export function setSmooth(on){smooth=!!on;}
export const enabled=()=>smooth&&St.Settings.get().enable_animations;

export function move(actor,props,ms=MOTION.reflow) {
    // An immediate update must also stop an earlier transition; setting the
    // property alone otherwise lets that transition pull it back on the next frame.
    const changed={};actor._stageMotionTargets??={};
    for(const [key,value] of Object.entries(props)) {
        const name=key.replaceAll('_','-');
        if(ms>0&&enabled()&&actor._stageMotionTargets[key]===value&&actor.get_transition(name))continue;
        actor.remove_transition(name);actor._stageMotionTargets[key]=value;changed[key]=value;
    }
    if(!Object.keys(changed).length)return;
    if(ms>0&&enabled()&&actor.mapped)
        actor.ease({...changed,duration:ms,mode:Clutter.AnimationMode.EASE_OUT_CUBIC});
    else actor.set(changed);
}

export function reveal(actor,{dx=0,dy=6,ms=MOTION.content}={}) {
    actor.remove_all_transitions();actor.show();
    if(!enabled()||!actor.mapped) {actor.set({opacity:255,translation_x:0,translation_y:0});return;}
    actor.set({opacity:0,translation_x:dx,translation_y:dy});
    move(actor,{opacity:255,translation_x:0,translation_y:0},ms);
}
