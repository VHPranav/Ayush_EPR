import crypto from 'node:crypto';
import { requirePerm } from './permissions.js';
import { transactional } from './transaction.js';
import { invoiceAmount } from './integration-currency.js';

const reject = message => { throw Object.assign(new Error(message),{status:422}); };
function encryptionKey(){
 const key=Buffer.from(process.env.INTEGRATION_ENCRYPTION_KEY||'','base64');
 if(key.length!==32) reject('Configure INTEGRATION_ENCRYPTION_KEY first');
 return key;
}
function encrypt(value){
 const iv=crypto.randomBytes(12),cipher=crypto.createCipheriv('aes-256-gcm',encryptionKey(),iv);
 const data=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
 return Buffer.concat([iv,cipher.getAuthTag(),data]);
}
function decrypt(data){
 const cipher=crypto.createDecipheriv('aes-256-gcm',encryptionKey(),data.subarray(0,12));
 cipher.setAuthTag(data.subarray(12,28));return Buffer.concat([cipher.update(data.subarray(28)),cipher.final()]);
}
export const signature=(secret,body)=>crypto.createHmac('sha256',secret).update(body).digest('hex');
export function registerWafloAdmin({app,pool,auth}){
 const path='/api/settings/integration',superAdmin=requirePerm('users.manage'),manage=requirePerm('integration.manage');
 app.get(path,auth,superAdmin,async(req,res)=>{
  const cfg=(await pool.query('SELECT billing_currency,currency_locked,timezone,default_country_code,webhook_url,enabled,encrypted_secret IS NOT NULL AS has_secret FROM integration_settings')).rows[0];
  const keys=(await pool.query('SELECT id,prefix,scopes,revoked_at,last_used_at FROM integration_keys ORDER BY created_at DESC')).rows;
  const deliveries=(await pool.query("SELECT CASE WHEN delivered_at IS NOT NULL THEN 'delivered' WHEN next_attempt IS NULL THEN 'dead' ELSE 'pending' END AS status,last_code AS code FROM integration_outbox ORDER BY created_at DESC LIMIT 50")).rows;
  const calls=(await pool.query("SELECT details->>'status' AS status,details->>'code' AS code FROM audit_log WHERE table_name='integration' ORDER BY audit_id DESC LIMIT 50")).rows;
  res.json({...cfg,keys,deliveries,calls});
 });
 app.put(path,auth,superAdmin,transactional(pool,async(req,res,c)=>{
  const {webhook_url,enabled,default_country_code,webhook_secret}=req.body;
  if(typeof enabled!=='boolean'||typeof webhook_url!=='string') reject('Enter a valid webhook URL and delivery setting');
  if(!/^([1-9]\d{0,2})$/.test(default_country_code)) reject('Enter a country calling code without a plus sign');
  if(webhook_secret!==undefined&&(typeof webhook_secret!=='string'||!/^[!-~]{24,200}$/.test(webhook_secret))) {
   reject('Enter a webhook secret of 24–200 characters with no spaces');
  }
  if(webhook_url){
   let url;
   try{url=new URL(webhook_url);}catch{reject('Enter a valid HTTPS webhook URL');}
   if(url.protocol!=='https:'||url.username||url.password||url.hash||url.search) reject('Use an HTTPS webhook URL');
  }
  const previous=(await c.query('SELECT default_country_code, encrypted_secret FROM integration_settings FOR UPDATE')).rows[0];
  const encryptedSecret=webhook_secret===undefined ? previous.encrypted_secret : encrypt(webhook_secret);
  if(enabled&&(!webhook_url||!encryptedSecret)) reject('Enter the Waflo webhook URL and secret before enabling delivery');
  await c.query('UPDATE integration_settings SET webhook_url=$1,enabled=$2,default_country_code=$3,encrypted_secret=$4',
   [webhook_url,enabled,default_country_code,encryptedSecret]);
  if(previous.default_country_code!==default_country_code) await c.query('UPDATE patients SET phone=phone WHERE phone IS NOT NULL');
  res.json({saved:true});
 }));
 app.post(path+'/secret',auth,superAdmin,async(req,res)=>{
  const secret=crypto.randomBytes(32).toString('hex');
  await pool.query('UPDATE integration_settings SET encrypted_secret=$1',[encrypt(secret)]);res.json({secret});
 });
 app.post(path+'/test',auth,superAdmin,async(req,res)=>{
  const r=await pool.query("SELECT integration_event('doctor_schedule_changed',jsonb_build_object('doctor_id',doctor_id)) FROM doctor_availability WHERE (SELECT enabled FROM integration_settings) LIMIT 1");
  if(!r.rowCount) reject('Enable delivery and configure a doctor first');res.json({queued:true});
 });
 app.get(path+'/schedules',auth,manage,async(req,res)=>{
  const doctors=(await pool.query(`SELECT u.user_id AS id,u.display_name AS name,d.speciality,d.fee_minor::float8 AS fee_minor,d.slot_minutes,d.notice_minutes,d.horizon_days,
  coalesce((SELECT jsonb_agg(jsonb_build_object('weekday',weekday,'starts',starts,'ends',ends,'is_break',is_break)) FROM doctor_hours WHERE doctor_id=u.user_id),'[]') AS hours,
  coalesce((SELECT jsonb_agg(jsonb_build_object('starts',starts,'ends',ends,'reason',reason) ORDER BY starts) FROM doctor_leave WHERE doctor_id=u.user_id),'[]') AS leave
  FROM users u LEFT JOIN doctor_availability d ON d.doctor_id=u.user_id WHERE u.active AND EXISTS(SELECT 1 FROM user_roles ur JOIN roles r USING(role_id) WHERE ur.user_id=u.user_id AND r.name IN ('DOCTOR','AYURVEDA_PHYSICIAN','MODERN_MEDICAL_CONSULTANT')) ORDER BY u.display_name`)).rows;
  res.json({doctors,...(await pool.query('SELECT timezone,billing_currency FROM integration_settings')).rows[0]});
 });
 app.put(path+'/schedules/:id',auth,manage,transactional(pool,async(req,res,c)=>{
  const id=req.params.id,b=req.body;
  if(!(await c.query("SELECT 1 FROM users u JOIN user_roles ur USING(user_id) JOIN roles r USING(role_id) WHERE u.user_id=$1 AND u.active AND r.name IN ('DOCTOR','AYURVEDA_PHYSICIAN','MODERN_MEDICAL_CONSULTANT')",[id])).rowCount) reject('Invalid doctor');
  const integer=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
  if(!integer(b.slot_minutes,5,480)||!integer(b.notice_minutes,0,525600)||!integer(b.horizon_days,1,366)) reject('Invalid booking limits');
  if(!Array.isArray(b.hours)||!Array.isArray(b.leave)) reject('Invalid availability');
  const clock=/^(?:[01]\d|2[0-3]):[0-5]\d(?::00)?$/;
  for(const h of b.hours) if(!h||!integer(h.weekday,0,6)||!clock.test(h.starts)||!clock.test(h.ends)||h.starts.slice(0,5)>=h.ends.slice(0,5)||typeof h.is_break!=='boolean') reject('Invalid weekly period');
  for(const l of b.leave){
   if(!l||![l.starts,l.ends].every(v=>typeof v==='string'&&/(Z|[+-]\d\d:\d\d)$/.test(v)&&Number.isFinite(Date.parse(v)))||Date.parse(l.ends)<=Date.parse(l.starts)) reject('Invalid leave period');
   if(l.reason!==undefined&&(typeof l.reason!=='string'||l.reason.length>200)) reject('Time off reasons must be 200 characters or fewer');
  }
  const cfg=(await c.query('SELECT timezone,billing_currency FROM integration_settings FOR UPDATE')).rows[0];
  invoiceAmount(b.fee_minor,cfg.billing_currency);
  if(typeof b.speciality!=='string'||b.speciality.length>200||!Array.isArray(b.hours)||!Array.isArray(b.leave)) reject('Invalid schedule');
  if(!(await c.query('SELECT 1 FROM pg_timezone_names WHERE name=$1',[b.timezone])).rowCount) reject('Invalid timezone');
  await c.query('UPDATE integration_settings SET timezone=$1',[b.timezone]);
  await c.query(`INSERT INTO doctor_availability(doctor_id,speciality,fee_minor,slot_minutes,notice_minutes,horizon_days) VALUES($1,$2,$3,$4,$5,$6)
  ON CONFLICT(doctor_id) DO UPDATE SET speciality=excluded.speciality,fee_minor=excluded.fee_minor,slot_minutes=excluded.slot_minutes,notice_minutes=excluded.notice_minutes,horizon_days=excluded.horizon_days`,[id,b.speciality,b.fee_minor,b.slot_minutes,b.notice_minutes,b.horizon_days]);
  await c.query('DELETE FROM doctor_hours WHERE doctor_id=$1',[id]);
  await c.query('DELETE FROM doctor_leave WHERE doctor_id=$1',[id]);
  for(const h of b.hours) await c.query('INSERT INTO doctor_hours(doctor_id,weekday,starts,ends,is_break) VALUES($1,$2,$3,$4,$5)',[id,h.weekday,h.starts,h.ends,h.is_break]);
  for(const l of b.leave) await c.query('INSERT INTO doctor_leave(doctor_id,starts,ends,reason) VALUES($1,$2,$3,$4)',[id,l.starts,l.ends,l.reason?.trim()||'']);
  await c.query("SELECT integration_event('doctor_schedule_changed',jsonb_build_object('doctor_id',doctor_id)) FROM doctor_availability WHERE doctor_id=$1 OR $2",[id,cfg.timezone!==b.timezone]);
  res.json({saved:true});
 }));
 let busy=false;
 const timer=setInterval(async()=>{
  if(busy)return;busy=true;
  let c;
  try{
   c=await pool.connect();await c.query('BEGIN');
   const row=(await c.query(`SELECT o.event_id,o.payload,o.attempts,s.webhook_url,s.encrypted_secret FROM integration_outbox o CROSS JOIN integration_settings s
   WHERE s.enabled AND o.next_attempt<=now() AND delivered_at IS NULL ORDER BY next_attempt LIMIT 1 FOR UPDATE OF o SKIP LOCKED`)).rows[0];
   if(row){
    let code='network_error',ok=false;
    try{
     const body=Buffer.from(JSON.stringify(row.payload));
     if(body.length>32768){code='too_large';}else{
      const r=await fetch(row.webhook_url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(8000),headers:{'Content-Type':'application/json','X-ERP-Signature':signature(decrypt(row.encrypted_secret),body)},body});
      ok=r.ok;code=String(r.status);await r.body?.cancel();
     }
    }catch{}
    await c.query(`UPDATE integration_outbox SET attempts=attempts+1,last_code=$2,delivered_at=CASE WHEN $3 THEN now() END,
    next_attempt=CASE WHEN NOT $3 AND attempts<7 THEN now()+make_interval(secs=>power(2,attempts)*30) END WHERE event_id=$1`,[row.event_id,code,ok]);
   }
   await c.query('COMMIT');
  }catch{await c?.query('ROLLBACK').catch(()=>{});}finally{c?.release();busy=false;}
 },1000);timer.unref();
}
