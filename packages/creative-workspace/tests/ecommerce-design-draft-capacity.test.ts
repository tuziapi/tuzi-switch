import {expect,it} from 'vitest';
import {runDesignPlanner} from '../src/ecommerce-planner-run';
import {readDesignDrafts,saveDesignDrafts} from '../src/ecommerce-ai-plan';
it('long valid product facts and batch concerns survive persisted draft roundtrip',async()=>{
 let requestIndex=0;
 const plan=await runDesignPlanner({input:{facts:'字'.repeat(20000),context:'商品套图',moduleCount:8},signal:new AbortController().signal,onProgress:()=>{},onCheckpoint:()=>{},request:async()=>{
 const batch=requestIndex++;
 return{content:JSON.stringify({imageObservations:[],styleObservations:[],missingFacts:Array.from({length:12},(_,i)=>`${batch}-${i}:`+'核'.repeat(174)),directions:[{name:'方向',description:'说明',palette:'#112233',modules:Array.from({length:4},(_,i)=>({label:`模块${i}`,prompt:'商品摄影'}))}]})};
 }});
 const context='字'.repeat(20000)+'\n待核对、不得视为已知事实：'+plan.missingFacts.join('；');
 expect(context.length).toBeGreaterThan(30000);
 expect(context.length).toBeLessThan(64000);
 expect(saveDesignDrafts({'product-set':{direction:plan.directions[0],context,editable:false}})).toBe(true);
 expect(readDesignDrafts()['product-set']?.context).toBe(context);
});

it('rejects oversized saves without overwriting the previous draft',()=>{
 const direction={id:'direction-1',name:'方向',description:'说明',palette:'#112233',modules:[{id:'module-1',label:'首图',prompt:'商品摄影',title:'',subtitle:'',selected:true,count:1}]};
 const draft={direction,context:'已保存',editable:true};
 expect(saveDesignDrafts({'product-set':draft})).toBe(true);
 expect(saveDesignDrafts({'product-set':{...draft,context:'字'.repeat(64001)}})).toBe(false);
 expect(readDesignDrafts()['product-set']?.context).toBe('已保存');
 const many=Object.fromEntries(Array.from({length:20},(_,i)=>['draft-'+String.fromCharCode(97+i),{...draft,context:'字'.repeat(64000)}]));
 expect(saveDesignDrafts(many)).toBe(false);
 expect(readDesignDrafts()['product-set']?.context).toBe('已保存');
 expect(saveDesignDrafts({'product-set':{...draft,context:'字'.repeat(64000)}})).toBe(true);
 expect(readDesignDrafts()['product-set']?.context.length).toBe(64000);
});
