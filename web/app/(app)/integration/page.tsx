"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { setBillingCurrency } from "@/lib/format";

const base="/api/settings/integration";
type Hour={weekday:number,starts:string,ends:string,is_break:boolean};
type Leave={starts:string,ends:string};
type Doctor={id:string,name:string,speciality:string,fee_minor:number,slot_minutes:number,notice_minutes:number,horizon_days:number,hours:Hour[],leave:Leave[]};
type Settings={billing_currency:string,currency_locked:boolean,webhook_url:string,enabled:boolean,default_country_code:string,keys:{id:string,prefix:string,revoked_at:string|null}[],deliveries:{status:string,code:string}[],calls:{status:string,code:string}[]};
export default function Integration(){
 const {can}=useAuth(),admin=can("users.manage"),manage=can("integration.manage");
 const [cfg,C]=useState<Settings>(),[doctors,D]=useState<Doctor[]>([]),[doctor,S]=useState<Doctor>(),[zone,Z]=useState("Asia/Kolkata");
 const [message,M]=useState(""),[secret,K]=useState(""),[webhookSecret,W]=useState("");
 async function load(){
  const schedules=await api<{doctors:Doctor[],timezone:string}>(base+"/schedules");
  D(schedules.doctors);Z(schedules.timezone);
  if(admin) C(await api<Settings>(base));
 }
 useEffect(()=>{if(manage)load().catch(e=>M(e.message));},[admin,manage]); // eslint-disable-line react-hooks/exhaustive-deps
 async function action(fn:()=>Promise<unknown>){try{await fn();await load();M("Saved");}catch(e){M((e as Error).message);}}
 if(!manage)return <p>Integration management permission required.</p>;
 return <main className="waflo-integration"><header><h1>Waflo integration</h1><p>Connect AYUSH EPR to Waflo and manage consultation availability.</p></header>{message&&<p className="waflo-integration-status" role="status">{message}</p>}
 {cfg&&
 <section> <h2>API keys</h2><p>Create a connector key, then paste it into Waflo’s AYUSH EPR connection form.</p><button className="waflo-integration-primary" onClick={()=>action(async()=>K((await api<{key:string}>(base+"/keys",{body:{scopes:["integration.read","integration.write"]}})).key))}>Create connector key</button>
 {secret&&<label>Copy this credential now <input readOnly value={secret} onFocus={e=>e.target.select()}/><button type="button" onClick={()=>K("")}>Hide</button></label>}
 {cfg.keys.map(k=><div key={k.id}>{k.prefix}… {k.revoked_at?"Revoked":<button onClick={()=>action(()=>api(base+"/keys/"+k.id,{method:"DELETE"}))}>Revoke</button>}</div>)}
 </section>}

 <section><h2>Doctor availability</h2><label>Doctor <select defaultValue="" onChange={e=>S(doctors.find(d=>d.id===e.target.value))}><option value="">Choose doctor</option>{doctors.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
 {doctor&&<form className="grid gap-3" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);action(()=>api(base+"/schedules/"+doctor.id,{method:"PUT",body:{...doctor,timezone:zone,speciality:f.get("speciality"),...Object.fromEntries(["fee_minor","slot_minutes","notice_minutes","horizon_days"].map(k=>[k,Number(f.get(k))]))}}));}} key={doctor.id}>
 <label>Clinic timezone <input required value={zone} onChange={e=>Z(e.target.value)}/></label>
 <label>Speciality <input name="speciality" defaultValue={doctor.speciality||""}/></label>
 {([["fee_minor","Fee in minor units",0],["slot_minutes","Slot length in minutes",30],["notice_minutes","Notice in minutes",0],["horizon_days","Booking horizon in days",60]] as const).map(([k,title,def])=><label key={k}>{title} <input type="number" required name={k} defaultValue={doctor[k]??def}/></label>)}
 {doctor.hours.map((h,i)=><div key={i}><select aria-label="Day" value={h.weekday} onChange={e=>S({...doctor,hours:doctor.hours.map((v,j)=>j===i?{...v,weekday:+e.target.value}:v)})}>{["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"].map((v,j)=><option key={v} value={j}>{v}</option>)}</select>
 {(["starts","ends"] as const).map(k=><input key={k} aria-label={k} type="time" value={h[k]} onChange={e=>S({...doctor,hours:doctor.hours.map((v,j)=>i===j?{...v,[k]:e.target.value}:v)})}/>)}
 <label><input type="checkbox" checked={h.is_break} onChange={e=>S({...doctor,hours:doctor.hours.map((v,j)=>j===i?{...v,is_break:e.target.checked}:v)})}/>Break</label>
 <button type="button" onClick={()=>S({...doctor,hours:doctor.hours.filter((_,j)=>j!==i)})}>Remove period</button></div>)}
 <button type="button" onClick={()=>S({...doctor,hours:[...doctor.hours,{weekday:1,starts:"09:00",ends:"17:00",is_break:false}]})}>Add weekly period</button>
 {doctor.leave.map((v,i)=><div key={i}>{(["starts","ends"] as const).map(k=><label key={k}>Leave {k} (ISO with offset) <input required value={v[k]} onChange={e=>S({...doctor,leave:doctor.leave.map((l,j)=>i===j?{...l,[k]:e.target.value}:l)})}/></label>)}<button type="button" onClick={()=>S({...doctor,leave:doctor.leave.filter((_,j)=>j!==i)})}>Remove leave</button></div>)}
 <button type="button" onClick={()=>S({...doctor,leave:[...doctor.leave,{starts:"",ends:""}]})}>Add leave</button><button>Save availability</button></form>}</section>
 {cfg&&<>
 <section><h2>Connector settings</h2>
 <label>Billing currency <input disabled={cfg.currency_locked} value={cfg.billing_currency} onChange={e=>C({...cfg,billing_currency:e.target.value.toUpperCase()})}/></label>
 <button disabled={cfg.currency_locked} onClick={()=>action(async()=>{await api(base+"/currency",{method:"PUT",body:{currency:cfg.billing_currency}});setBillingCurrency(cfg.billing_currency);})}>Save currency</button>
 <label>Default country code <input value={cfg.default_country_code} onChange={e=>C({...cfg,default_country_code:e.target.value})}/></label>
 <label>CRM webhook URL <input type="url" value={cfg.webhook_url||""} onChange={e=>C({...cfg,webhook_url:e.target.value})}/></label>
 <label><input type="checkbox" checked={cfg.enabled} onChange={e=>C({...cfg,enabled:e.target.checked})}/> Enable delivery</label>
 <button onClick={()=>action(()=>api(base,{method:"PUT",body:{webhook_url:cfg.webhook_url||"",enabled:cfg.enabled,default_country_code:cfg.default_country_code}}))}>Save webhook settings</button>
 <button onClick={()=>action(async()=>W((await api<{secret:string}>(base+"/secret",{body:{}})).secret))}>Generate or rotate webhook secret</button>
 {webhookSecret&&<label>Copy this webhook secret now <input readOnly value={webhookSecret} onFocus={e=>e.target.select()}/><button type="button" onClick={()=>W("")}>Hide</button></label>}
 <button onClick={()=>action(()=>api(base+"/test",{body:{}}))}>Send test event</button>
 </section>
 {(["deliveries","calls"] as const).map(k=><section key={k}><h2>{k==="calls"?"API calls":"Webhook deliveries"}</h2>{cfg[k].map((r,i)=><p key={i}>{r.status} {r.code}</p>)}</section>)}</>}</main>;
}
