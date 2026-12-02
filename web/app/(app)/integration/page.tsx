"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Activity, CalendarDays, ChevronRight, KeyRound, Link2 } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { setBillingCurrency } from "@/lib/format";
import { DoctorAvailability, type Doctor, type Schedule } from "./doctor-availability";

const base="/api/settings/integration";
type Settings={billing_currency:string,currency_locked:boolean,webhook_url:string,enabled:boolean,has_secret:boolean,default_country_code:string,keys:{id:string,prefix:string,revoked_at:string|null}[],deliveries:{status:string,code:string}[],calls:{status:string,code:string}[]};
type Panel = "key" | "webhook" | "activity" | "schedule";
const panels = [
  { id: "key", label: "API access", icon: KeyRound },
  { id: "webhook", label: "Webhook delivery", icon: Link2 },
  { id: "activity", label: "Verify connection", icon: Activity },
  { id: "schedule", label: "Doctor availability", icon: CalendarDays },
] as const;

export default function Integration(){
 const {can}=useAuth(),admin=can("users.manage"),manage=can("integration.manage");
 const [cfg,C]=useState<Settings>(),[doctors,D]=useState<Doctor[]>(),[zone,Z]=useState("Asia/Kolkata");
 const [panel,setPanel]=useState<Panel>("key");
 const [notice,setNotice]=useState<{text:string;error:boolean}>();
 const [busy,setBusy]=useState(false);
 const [connectorKey,setConnectorKey]=useState("");
 const [webhookSecret,setWebhookSecret]=useState("");
 const [savedSettings,setSavedSettings]=useState<Settings>();

 const readSettings=useCallback(async()=>{
  const schedules=await api<{doctors:Doctor[],timezone:string}>(base+"/schedules");
  const settings=admin ? await api<Settings>(base) : undefined;
  return {schedules,settings};
 },[admin]);
 const applySettings=useCallback(({schedules,settings}:Awaited<ReturnType<typeof readSettings>>)=>{
  D(schedules.doctors);Z(schedules.timezone);
  C(settings);setSavedSettings(settings);
 },[]);
 useEffect(()=>{
  if(!manage)return;
  let current=true;
  void readSettings().then(data=>{if(current)applySettings(data);})
   .catch(e=>{if(current)setNotice({text:e.message,error:true});});
  return ()=>{current=false;};
 },[manage,readSettings,applySettings]);
 async function action(fn:()=>Promise<unknown>, success="Saved."){
  setBusy(true);
  setNotice(undefined);
  try{await fn();applySettings(await readSettings());setNotice({text:success,error:false});}
  catch(e){setNotice({text:e instanceof Error ? e.message : "The request failed. Try again.",error:true});}
  finally{setBusy(false);}
 }
 async function saveSchedule(id: string, schedule: Schedule){
  await api(base+"/schedules/"+id,{method:"PUT",body:schedule});
  const updated=await api<{doctors:Doctor[],timezone:string}>(base+"/schedules");
  D(updated.doctors);Z(updated.timezone);
  const doctor=updated.doctors.find(item=>item.id===id);
  if(!doctor)throw new Error("Availability was saved, but this doctor is no longer available in the clinic list.");
  return doctor;
 }
 function saveWebhook(event:FormEvent<HTMLFormElement>){
  event.preventDefault();
  if(!cfg||busy)return;
  void action(async()=>{
   await api(base,{method:"PUT",body:{
     webhook_url:cfg.webhook_url.trim(),enabled:cfg.enabled,default_country_code:cfg.default_country_code.trim(),
     ...(webhookSecret.trim() && {webhook_secret:webhookSecret.trim()}),
   }});
   setWebhookSecret("");
  }, cfg.enabled ? "Webhook delivery enabled. Send a test event to verify it." : "Webhook settings saved.");
 }
 if(!manage)return <p>Integration management permission required.</p>;
 const savedWebhook=Boolean(savedSettings?.enabled && savedSettings.webhook_url && savedSettings.has_secret);
 const hasKey=Boolean(cfg?.keys.some(key=>!key.revoked_at));
 const latestDelivery = savedSettings?.deliveries[0]?.status;
 const connectionFacts = [
   ["API access", hasKey ? "Key created" : "No active key"],
   ["Webhook delivery", savedWebhook ? "Enabled" : "Disabled"],
   ["Latest delivery", latestDelivery ?? "No events yet"],
 ];
 return (
 <main className="waflo-integration">
  <header className="waflo-header">
   <div><h1>Waflo integration</h1><p>Set up clinic bookings and enquiry sync with Waflo.</p></div>
  </header>
  <div className="waflo-layout">
   {admin&&<nav aria-label="Waflo setup" className="waflo-nav">
    {panels.map(({id,label,icon:Icon})=>(
     <button key={id} type="button" aria-current={panel===id?"step":undefined} disabled={!cfg||busy}
       onClick={()=>{setPanel(id);setNotice(undefined);}}>
      <Icon size={17} aria-hidden/>
      <span>{label}</span>
     </button>
    ))}
   </nav>}
   <div className={`waflo-body ${cfg&&panel!=="schedule"?"waflo-body-with-status":""}`}>
   <div className="waflo-content">
    {notice&&<p role={notice.error?"alert":"status"} className="waflo-notice" data-error={notice.error}>{notice.text}</p>}
    {admin&&!cfg&&!notice&&<p role="status">Loading integration settings…</p>}
    {cfg&&panel==="key"&&<section className="waflo-card">
     <h2>Give Waflo API access</h2>
     <p>Create a connector key and paste it into <strong>Waflo → Settings → Integrations → ERP</strong>.</p>
     <button className="waflo-primary" disabled={busy} onClick={()=>void action(async()=>{
       setConnectorKey((await api<{key:string}>(base+"/keys",{body:{scopes:["integration.read","integration.write"]}})).key);
     },"Connector key created. Copy it now.")}>Create connector key</button>
     {connectorKey&&<div className="waflo-key"><label>Connector key<input readOnly value={connectorKey} onFocus={e=>e.target.select()}/></label><button onClick={()=>setConnectorKey("")}>Hide key</button></div>}
     {cfg.keys.length>0&&<ul className="waflo-keys" aria-label="Connector keys">
       {cfg.keys.map(key=><li key={key.id}><code>{key.prefix}…</code>{key.revoked_at?<span>Revoked</span>:<button disabled={busy} onClick={()=>void action(()=>api(base+"/keys/"+key.id,{method:"DELETE"}),"Connector key revoked.")}>Revoke</button>}</li>)}
     </ul>}
     <button disabled={busy} onClick={()=>{setPanel("webhook");setNotice(undefined);}}>Next: webhook delivery <ChevronRight size={16}/></button>
    </section>}
    {cfg&&panel==="webhook"&&<section className="waflo-card">
     <div className="waflo-section-heading"><h2>Webhook settings</h2><p>Copy the webhook URL and secret from the ERP connection in Waflo.</p></div>
     <form onSubmit={saveWebhook} className="waflo-form">
      <label>Waflo webhook URL<input type="url" value={cfg.webhook_url||""} placeholder="https://app.getwaflo.com/webhooks/erp/…" onChange={e=>C({...cfg,webhook_url:e.target.value})}/></label>
      <label>Waflo webhook secret<input type="password" autoComplete="new-password" value={webhookSecret}
       placeholder={cfg.has_secret?"Secret saved · paste a new one to replace it":"Paste the secret from Waflo"}
       onChange={e=>setWebhookSecret(e.target.value)}/></label>
      <p className="waflo-hint">{cfg.has_secret?"A secret is stored. Leave this field blank to keep it.":"Waflo uses this secret to verify updates from AYUSH EPR."}</p>
      <label className="waflo-toggle"><span><span className="waflo-toggle-title">Enable delivery</span><span className="waflo-hint">Send booking and enquiry updates to Waflo.</span></span><input type="checkbox" checked={cfg.enabled} onChange={e=>C({...cfg,enabled:e.target.checked})}/></label>
      <button className="waflo-primary" disabled={busy}>Save webhook settings</button>
     </form>
     {savedWebhook&&<button disabled={busy} onClick={()=>{setPanel("activity");setNotice(undefined);}}>Next: verify connection <ChevronRight size={16}/></button>}
    </section>}
    {cfg&&panel==="activity"&&<section className="waflo-card">
     <h2>Verify the connection</h2>
     <p>Send a test from AYUSH and look for a delivered event below. Then check Waflo’s ERP sync log.</p>
     <div className="waflo-actions"><button className="waflo-primary" disabled={!savedWebhook||busy} onClick={()=>void action(()=>api(base+"/test",{body:{}}),"Test event queued. Refresh activity to check delivery.")}>Send test event</button>
     <button disabled={busy} onClick={()=>void action(async()=>{},"Activity refreshed.")}>Refresh activity</button></div>
     {!savedWebhook&&<p className="waflo-hint">Save and enable delivery before sending a test.</p>}
     {(["deliveries","calls"] as const).map(kind=><div className="waflo-log" key={kind}>
      <h3>{kind==="deliveries"?"Webhook deliveries":"API calls from Waflo"}</h3>
      {cfg[kind].length>0 ? <ul>{cfg[kind].map((entry,index)=><li key={index}><span>{entry.status}</span><span>{entry.code && entry.code!==entry.status ? entry.code : ""}</span></li>)}</ul>:
       <p>No {kind==="deliveries"?"deliveries":"API calls"} yet.</p>}
     </div>)}
    </section>}
    {(!admin||panel==="schedule")&&<>
     {doctors ? <DoctorAvailability doctors={doctors} timezone={zone} onSave={saveSchedule}/> :
      !notice && <p role="status">Loading doctors…</p>}
     {cfg&&<section className="waflo-card">
      <h2>Clinic defaults</h2>
      <label>Default country calling code<input inputMode="numeric" value={cfg.default_country_code}
       onChange={e=>C({...cfg,default_country_code:e.target.value})}/></label>
      <button disabled={busy} onClick={()=>void action(()=>api(base,{method:"PUT",body:{
       webhook_url:savedSettings?.webhook_url||"",enabled:Boolean(savedSettings?.enabled),default_country_code:cfg.default_country_code.trim(),
      }}),"Country calling code saved.")}>Save country code</button>
      <label>Billing currency<input disabled={cfg.currency_locked} value={cfg.billing_currency}
       onChange={e=>C({...cfg,billing_currency:e.target.value.toUpperCase()})}/></label>
      <button disabled={busy||cfg.currency_locked} onClick={()=>void action(async()=>{
       await api(base+"/currency",{method:"PUT",body:{currency:cfg.billing_currency}});setBillingCurrency(cfg.billing_currency);
      },"Currency saved.")}>Save currency</button>
     </section>}
    </>}
   </div>
   {cfg&&panel!=="schedule"&&<aside className="waflo-card waflo-status-card" aria-label="Connection status">
    <h2>Connection status</h2>
    <dl>{connectionFacts.map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
   </aside>}
   </div>
  </div>
 </main>
 );
}
