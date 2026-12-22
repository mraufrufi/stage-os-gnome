// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Invoxity Inc.
import {clamp} from './camera.js';

export const displayKey=spec=>JSON.stringify(spec);
export function monitorAt(monitors,x,y) {
    return monitors.find(m=>x>=m.x&&y>=m.y&&x<m.x+m.width&&y<m.y+m.height)??null;
}
export function moveFrame(rect,from,to) {
    const w=Math.min(rect.w,to.width-32),h=Math.min(rect.h,to.height-80);
    const u=from?clamp((rect.x-from.x+rect.w/2)/from.width,0,1):.5;
    const v=from?clamp((rect.y-from.y+rect.h/2)/from.height,0,1):.5;
    return {x:Math.round(clamp(to.x+u*to.width-w/2,to.x+16,to.x+to.width-w-16)),
        y:Math.round(clamp(to.y+v*to.height-h/2,to.y+36,to.y+to.height-h-44)),w:Math.round(w),h:Math.round(h)};
}
