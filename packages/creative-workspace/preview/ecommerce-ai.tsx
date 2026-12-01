// Isolated, user-triggered synthetic fixture. No paid service or credentials.
import { createRoot } from 'react-dom/client';
import { useState } from 'react';
import { EcommerceWorkbench } from '../src/EcommerceWorkbench';
import { ecommerceJobs } from '../src/ecommerce-jobs';
import { parseDesignPlan, expandDesignDirection } from '../src/ecommerce-ai-plan';
import '../src/ecommerce-workbench.css';
import { ecommercePlannerSessions } from '../src/ecommerce-planner-session';
const nativeFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href);
  if (url.origin !== location.origin && !['blob:','data:'].includes(url.protocol)) return Promise.reject(new Error('合成验收不连接外部供应商。'));
  return nativeFetch(input, init);
};
const direction = parseDesignPlan(JSON.stringify({ missingFacts: [], directions: [{ name: '海岛风味食尚志', description: '深海蓝与金色点缀，统一柔光摄影；包装与商品主体保持准确。', palette: '#163b58', modules: ['首屏主视觉','核心卖点图','食用场景图','食材质感特写','规格展示','包装展示','家宴场景','使用建议'].map((label,i) => ({ label, prompt: `独立${label}构图，商品占据下方空间，冷暖对比柔光。`, title: i ? label : '海岛风味 · 鲜香上桌', subtitle: '合成验收素材 · 非真实商品宣传' })) }] })).directions[0];
async function syntheticImage() {
  const c = document.createElement('canvas'); c.width=750; c.height=1000; const ctx=c.getContext('2d')!;
  const g=ctx.createLinearGradient(0,0,750,1000);g.addColorStop(0,'#dceaf1');g.addColorStop(1,'#477b91');ctx.fillStyle=g;ctx.fillRect(0,0,750,1000);
  ctx.fillStyle='#cda95d';ctx.beginPath();ctx.ellipse(375,650,240,160,-.2,0,Math.PI*2);ctx.fill();ctx.fillStyle='#163b58';ctx.fillRect(270,360,200,280);
  return new Promise<Blob>(resolve => c.toBlob(b => resolve(b!),'image/png'));
}
function Preview() {
  const [visible,setVisible]=useState(true);
  const [revision,setRevision]=useState(0),[dark,setDark]=useState(false),[status,setStatus]=useState('');
  return <div className="creative-root" data-theme={dark?'dark':'light'} style={{height:'100vh',display:'flex',flexDirection:'column',fontFamily:'system-ui'}}>
    <header style={{padding:10,display:'flex',gap:12,background:'#eef2eb',fontSize:12}}><strong>合成验收 · 无模型费用</strong>
      <button onClick={()=>{ecommercePlannerSessions.setDraft('product-set',{direction,editable:true,context:'仅合成验收'});setRevision(n=>n+1);}}>载入八模块策划</button>
      <button onClick={async()=>{try {await ecommerceJobs.start({title:'合成文字排版验收',tool:'product-set',owner:null,modelRef:{profileId:null,modelId:'synthetic'},size:'auto',generationParams:{},references:[],items:expandDesignDirection({...direction,modules:direction.modules.slice(0,2)},'仅合成验收',true)}, {generate:async()=> 'synthetic://image',download:syntheticImage});setStatus('已创建两张合成任务');}catch(e){setStatus(String(e));}}}>生成两张合成图片</button>
      <button onClick={()=>setDark(!dark)}>切换深浅色</button><button onClick={()=>setVisible(v=>!v)}>{visible ? "离开电商页面" : "返回电商页面"}</button><span role="status">{status}</span></header>
    <div style={{flex:1,minHeight:0}}>{visible ? <EcommerceWorkbench key={revision}/> : <p>其他页面 · 电商组件已卸载</p>}</div>
  </div>;
}
createRoot(document.getElementById('root')!).render(<Preview/>);
