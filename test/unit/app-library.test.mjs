import test from 'node:test';
import assert from 'node:assert/strict';
import {libraryColumns,libraryKind,libraryModel} from '../../extension/lib/app-library.js';
const entries=[{id:'browser',name:'Browser',kind:'Internet'},{id:'editor',name:'Editor',kind:'Development'},
    {id:'docs',name:'Documents',kind:'Office'},{id:'images',name:'Images',kind:'Graphics'},
    {id:'settings',name:'Settings',kind:'Settings'},{id:'trader',name:'Trader',kind:'Trading'}];
test('Library preserves favorite order without duplicating pinned apps in the catalog',()=>{
 const m=libraryModel({entries,pinned:['editor','browser','editor','removed']});
 assert.deepEqual(m.sections[0].apps.map(a=>a.id),['editor','browser']);
 const shown=m.sections.flatMap(s=>s.apps.map(a=>a.id));
 assert.equal(new Set(shown).size,entries.length);assert.equal(shown.length,entries.length);
});
test('Library groups Work, Media and System while keeping custom categories',()=>{
 assert.equal(libraryKind('Sound & Video'),'Media');assert.equal(libraryKind('Office'),'Work');
 assert.equal(libraryKind('My tools'),'My tools');
 const m=libraryModel({entries,category:'kind:Work'});
 assert.deepEqual(m.sections[0].apps.map(a=>a.id),['docs','editor']);
 assert.ok(m.nav.some(n=>n.id==='kind:Trading'));
});
test('unready and empty learning sections do not appear; removed categories return to All',()=>{
 const m=libraryModel({entries,category:'for-now',rows:{forNow:{ready:false,apps:[{id:'editor'}]},
  mostUsed:{ready:true,apps:[]},quiet:{ready:false,apps:['editor']}}});
 assert.equal(m.category,'all');assert.ok(!m.nav.some(n=>['for-now','most-used','quiet'].includes(n.id)));
});
test('ready recommendations only contain installed apps and respect learning disabled',()=>{
 const rows={forNow:{ready:true,apps:[{id:'editor'},{id:'removed'}]},mostUsed:{ready:true,apps:[{id:'browser'}]},
  quiet:{ready:true,apps:['settings']},newToday:['images']};
 const m=libraryModel({entries,rows,category:'for-now'});
 assert.deepEqual(m.sections[0].apps.map(a=>a.id),['editor']);
 const off=libraryModel({entries,rows,learning:false});
 assert.deepEqual(off.nav.filter(n=>['for-now','most-used','quiet','new'].includes(n.id)).map(n=>n.id),['new']);
});
test('running apps without desktop entries remain available',()=>{
 const m=libraryModel({entries,running:[{id:'window:1',name:'Custom window',kind:'Other'}],category:'running'});
 assert.equal(m.sections[0].apps[0].id,'window:1');assert.equal(m.nav[2].count,1);
});
test('learned categories preserve recommendation rank rather than alphabetizing it',()=>{
 const m=libraryModel({entries,category:'for-now',rows:{forNow:{ready:true,apps:[{id:'settings'},{id:'browser'}]}}});
 assert.deepEqual(m.sections[0].apps.map(a=>a.id),['settings','browser']);
});
test('recent sorting still follows real launch history and resize columns stay bounded',()=>{
 const m=libraryModel({entries,sort:'recent',launches:[['settings',20],['browser',10]]});
 assert.deepEqual(m.sections[0].apps.slice(0,2).map(a=>a.id),['settings','browser']);
 assert.ok(libraryColumns(1366)>libraryColumns(800));assert.equal(libraryColumns(320),3);assert.equal(libraryColumns(4000),9);
});
