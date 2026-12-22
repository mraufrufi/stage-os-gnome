// SPDX-License-Identifier: GPL-2.0-or-later
// Copyright (C) 2026 Invoxity Inc.
// One motion rhythm, in milliseconds. Pure so distance/reduced-motion policy is testable.
import {clamp} from './camera.js';
export const MOTION=Object.freeze({feedback:100,content:140,enter:180,exit:120,reflow:240,step:140,flight:500});
// How long an app switch travels
export const SWITCH_MS=Object.freeze({fly:650,slide:450});
// fly or slide or instant, from Settings › Look › App switch (anything else: fly)
export const switchStyle=v=>['fly','slide','instant'].includes(v)?v:'fly';
export const smooth=t=>t*t*t*(10+t*(-15+6*t));

export function flightDuration(from,to,vp,maximum=MOTION.flight) {
    if(maximum<=1)return 0;
    const pixels=Math.hypot(to.x-from.x,to.y-from.y)*Math.sqrt(from.k*to.k);
    const zoom=Math.abs(Math.log2(to.k/from.k));
    if(pixels<.5&&zoom<.001)return 0;
    const travel=pixels/Math.max(1,Math.hypot(vp.w,vp.h));
    return Math.round(clamp(220+180*Math.log1p(1.8*travel+.7*zoom),Math.min(220,maximum),maximum));
}
