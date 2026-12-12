import assert from 'node:assert/strict';import {getReelSheetRect} from '../src/lib/reel-sheet-layout.js';
assert.deepEqual(getReelSheetRect({left:403,width:560,top:0,bottom:768},1366,768),{left:403,width:560,bottom:0,available:768});
assert.deepEqual(getReelSheetRect({left:0,width:390,top:0,bottom:844},390,844),{left:0,width:390,bottom:0,available:844});
assert.deepEqual(getReelSheetRect({left:0,width:390,top:0,bottom:844},390,844,510),{left:0,width:390,bottom:334,available:510});
assert.deepEqual(getReelSheetRect({left:10,width:360,top:20,bottom:700},390,844),{left:10,width:360,bottom:144,available:680});
assert.equal(getReelSheetRect({left:0,width:0,top:0,bottom:700},390,844),null);
console.log('Reel sheet geometry: desktop, mobile, keyboard and inset tests passed.');