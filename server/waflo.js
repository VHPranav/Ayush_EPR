import express from 'express';
import crypto from 'node:crypto';
import { transactional } from './transaction.js';
import { requirePerm } from './permissions.js';
import { invoiceAmount, currencyExponent } from './integration-currency.js';
import { invoiceSettings } from './invoices.js';

const fail = (status, message) => { throw Object.assign(new Error(message), {status}); };
const string = (v,max=200) => typeof v === 'string' && v.trim() && v.length<=max ? v.trim() : fail(422,'invalid_field');
const uuid = v => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v) ? v : fail(422,'invalid_id');
const timestamp = v => {
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(v)) fail(422,'invalid_timestamp');
 const day=new Date(v.slice(0,10)+'T00:00:00Z');
 if(!Number.isFinite(+day)||day.toISOString().slice(0,10)!==v.slice(0,10)||!Number.isFinite(Date.parse(v))) fail(422,'invalid_timestamp');
 return new Date(v);
};
const fields = (body,allowed) => {
 if (!body || Array.isArray(body) || typeof body!=='object' || Object.keys(body).some(k=>!allowed.includes(k))) fail(422,'invalid_field');
};
const hash = s => crypto.createHash('sha256').update(s).digest();
const one = async (db,sql,args=[]) => (await db.query(sql,args)).rows[0];
const appointment = async (db,id) => {
 const row=await one(db,`SELECT appointment_id AS id, COALESCE(integration_status,CASE status WHEN 'SCHEDULED' THEN 'booked' WHEN 'CHECKED_IN' THEN 'checked_in' WHEN 'IN_CONSULTATION' THEN 'checked_in' WHEN 'COMPLETED' THEN 'completed' WHEN 'NO_SHOW' THEN 'no_show' ELSE 'cancelled' END) AS status,
 jsonb_build_object('doctor_id',provider_user,'start_at',appointment_at,'end_at',appointment_at+make_interval(mins=>duration_minutes)) AS slot FROM appointments WHERE appointment_id=$1 AND provider_user IS NOT NULL`,[uuid(id)]);
 return row || fail(404,'not_found');
};
const slots = async (db,id,from,to,ignore=null) => {
 if(!await one(db,'SELECT doctor_id FROM doctor_availability d JOIN users u ON u.user_id=d.doctor_id WHERE doctor_id=$1 AND u.active',[uuid(id)])) fail(404,'not_found');
 if (to<=from || to-from>367*86400000) fail(422,'invalid_range');
 const result=await db.query(`WITH candidates AS (
 SELECT d.doctor_id, day::date+h.starts AS local_start, day::date+h.ends AS local_end,d.slot_minutes,s.timezone,d.notice_minutes,d.horizon_days
 FROM doctor_availability d CROSS JOIN integration_settings s CROSS JOIN LATERAL generate_series(($2::timestamptz AT TIME ZONE s.timezone)::date::timestamp,($3::timestamptz AT TIME ZONE s.timezone)::date::timestamp,'1 day') day
 JOIN doctor_hours h ON h.weekday=extract(dow FROM day) AND NOT h.is_break WHERE h.doctor_id=d.doctor_id AND d.doctor_id=$1
 ), times AS (SELECT doctor_id,slot_minutes,notice_minutes,horizon_days, t AT TIME ZONE timezone AS start_at,(t+make_interval(mins=>slot_minutes)) AT TIME ZONE timezone AS end_at,t FROM candidates c
 CROSS JOIN LATERAL generate_series(local_start,local_end-make_interval(mins=>slot_minutes),make_interval(mins=>slot_minutes)) t)
 SELECT DISTINCT doctor_id,start_at,end_at FROM times WHERE start_at>=greatest($2,now()+make_interval(mins=>notice_minutes)) AND end_at<=least($3,now()+make_interval(days=>horizon_days))
 AND NOT EXISTS(SELECT 1 FROM doctor_hours h WHERE h.doctor_id=times.doctor_id AND h.is_break AND h.weekday=extract(dow FROM t) AND h.starts<(t+make_interval(mins=>slot_minutes))::time AND h.ends>t::time)
 AND NOT EXISTS(SELECT 1 FROM doctor_leave l WHERE l.doctor_id=times.doctor_id AND l.starts<end_at AND l.ends>start_at)
 AND NOT EXISTS(SELECT 1 FROM appointments a WHERE a.appointment_id IS DISTINCT FROM $4::uuid AND a.provider_user=times.doctor_id AND a.status='SCHEDULED' AND a.appointment_at<end_at AND a.appointment_at+make_interval(mins=>duration_minutes)>start_at)
 AND NOT EXISTS(SELECT 1 FROM calendar_blocks b WHERE (b.provider_user=times.doctor_id OR (b.provider_user IS NULL AND b.location_id IN (SELECT ul.location_id FROM user_locations ul WHERE ul.user_id=times.doctor_id))) AND b.starts_at<end_at AND b.starts_at+make_interval(mins=>b.duration_minutes)>start_at)
 ORDER BY start_at`,[uuid(id),from,to,ignore]);
 return result.rows;
};
export function registerWaflo({app,pool,auth}) {
 const admin='/api/settings/integration';
 app.get(admin+'/currency',auth,async(req,res)=>res.json(await one(pool,'SELECT billing_currency AS currency FROM integration_settings')));
 app.put(admin+'/currency',auth,requirePerm('users.manage'),transactional(pool,async(req,res,c)=>{
  const code=req.body.currency; currencyExponent(code);
  await c.query('SELECT singleton FROM integration_settings FOR UPDATE');
  for(const d of (await c.query('SELECT fee_minor FROM doctor_availability')).rows) invoiceAmount(Number(d.fee_minor),code);
  const row=await one(c,'UPDATE integration_settings SET billing_currency=$1 WHERE NOT currency_locked OR billing_currency=$1 RETURNING billing_currency AS currency',[code]);
  if (!row) fail(409,'currency_locked');
  res.json(row);
 }));
 app.post(admin+'/keys',auth,requirePerm('users.manage'),async(req,res)=>{
  const scopes=req.body.scopes;
  if (!Array.isArray(scopes)||!scopes.length||scopes.some(s=>!['integration.read','integration.write'].includes(s))) fail(422,'invalid_scope');
  const key=crypto.randomBytes(32).toString('hex');
  const row=await one(pool,'INSERT INTO integration_keys(key_hash,prefix,scopes,created_by) VALUES($1,$2,$3,$4) RETURNING id',[hash(key),key.slice(0,8),scopes,req.auth.user_id]);
  res.status(201).json({...row,key});
 });
 app.delete(admin+'/keys/:id',auth,requirePerm('users.manage'),async(req,res)=>{
  const row=await one(pool,'UPDATE integration_keys SET revoked_at=now() WHERE id=$1 RETURNING id',[uuid(req.params.id)]);
  res.json(row||fail(404,'not_found'));
 });
 const api=express.Router(), rates=new Map();
 app.use('/api/integration/v1',api);
 api.use(async(req,res,next)=>{
  res.once('finish',()=>pool.query("INSERT INTO audit_log(action,table_name,details) VALUES($1,'integration',$2)",['INTEGRATION_'+req.method,{status:res.statusCode,code:res.statusCode>=400?String(res.statusCode):null}]).catch(()=>console.error('Integration audit write failed')));
  const digest=hash(req.get('X-API-Key')||'');
  const key=await one(pool,'SELECT id,key_hash,scopes FROM integration_keys WHERE key_hash=$1 AND revoked_at IS NULL',[digest]);
  if (!key||!crypto.timingSafeEqual(key.key_hash,digest)) fail(401,'invalid_key');
  const minute=Math.floor(Date.now()/60000),counter=rates.get(key.id);
  const count=counter?.minute===minute ? counter.count+1 : 1;
  rates.set(key.id,{minute,count}); if(count>120) fail(429,'rate_limited');
  if (!key.scopes.includes(req.method==='GET'?'integration.read':'integration.write')) fail(403,'wrong_scope');
  await pool.query('UPDATE integration_keys SET last_used_at=now() WHERE id=$1',[key.id]);
  req.integrationKey=key.id; next();
 });
 api.use(express.json({limit:'32kb'}));
 const write=(method,path,allowed,status,handler)=>api[method](path,transactional(pool,async(req,res,c)=>{
  const token=string(req.get('Idempotency-Key'),200), b=req.body??{};
  const fingerprint=hash(JSON.stringify([method,req.path,Object.keys(b).sort().map(k=>[k,b[k]])])).toString('hex');
  await c.query('INSERT INTO integration_idempotency(key_id,token,fingerprint) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[req.integrationKey,token,fingerprint]);
  const old=await one(c,'SELECT fingerprint,status,response FROM integration_idempotency WHERE key_id=$1 AND token=$2 FOR UPDATE',[req.integrationKey,token]);
  if(old.fingerprint!==fingerprint) fail(422,'idempotency_mismatch');
  if(old.status) return res.status(old.status).json(old.response);
  await c.query('SAVEPOINT integration_write');
  let response, responseStatus=status;
  try {
   fields(b,allowed);
   response=await handler(c,b,req.params);
  } catch(error) {
   responseStatus=error.status ?? ({'23503':404,'23505':409}[error.code]);
   if(!responseStatus || responseStatus>=500) throw error;
   await c.query('ROLLBACK TO SAVEPOINT integration_write');
   response={error:error.status ? error.message : responseStatus===409?'conflict':'not_found'};
   req.commitOnError=true;
  }
  await c.query('UPDATE integration_idempotency SET status=$3,response=$4 WHERE key_id=$1 AND token=$2',[req.integrationKey,token,responseStatus,response]);
  res.status(responseStatus).json(response);
 }));
 api.get('/health',async(req,res)=>res.json({status:'ok',...(await one(pool,'SELECT timezone FROM integration_settings'))}));
 api.get('/services',async(req,res)=>res.json({items:(await pool.query('SELECT treatment_id AS id,name FROM treatment_master WHERE active ORDER BY name')).rows}));
 api.get('/doctors',async(req,res)=>res.json({items:(await pool.query('SELECT u.user_id AS id,u.display_name AS name,d.speciality,d.fee_minor::float8 AS fee_minor,s.billing_currency AS currency FROM doctor_availability d JOIN users u ON u.user_id=d.doctor_id CROSS JOIN integration_settings s WHERE u.active ORDER BY name')).rows}));
 api.get('/doctors/:id/slots',async(req,res)=>res.json({items:await slots(pool,req.params.id,timestamp(req.query.from),timestamp(req.query.to))}));
 api.get('/appointments/:id',async(req,res)=>res.json(await appointment(pool,req.params.id)));
 api.get('/events', async (req, res) => {
  const { limit: rawLimit = '100', after } = req.query;
  const limit = Number(rawLimit);
  if (typeof rawLimit !== 'string' || !/^\d+$/.test(rawLimit) || limit < 1 || limit > 100) {
   fail(422, 'invalid_limit');
  }
  if (after !== undefined && (typeof after !== 'string' || !/^\d{1,64}$/.test(after)
    || BigInt(after) > BigInt(Number.MAX_SAFE_INTEGER))) {
   fail(422, 'invalid_cursor');
  }

  // Read the retention boundary and the lookahead row from the same snapshot.
  const page = await one(pool, `WITH retention AS (
   SELECT COALESCE(max(seq), 0) AS expired_through
   FROM integration_outbox
   WHERE published_at < statement_timestamp() - interval '30 days'
  )
  SELECT ($1::bigint < retention.expired_through) IS TRUE AS expired,
    COALESCE(jsonb_agg(jsonb_build_object('seq', page.seq, 'occurred_at', page.created_at,
      'event', page.payload) ORDER BY page.seq) FILTER (WHERE page.seq IS NOT NULL), '[]') AS items
  FROM retention
  LEFT JOIN LATERAL (
   SELECT seq, created_at, payload
   FROM integration_outbox
   WHERE ($1::bigint IS NULL OR $1 >= retention.expired_through)
     AND seq > greatest($1::bigint, retention.expired_through)
   ORDER BY seq LIMIT $2
  ) AS page ON true
  GROUP BY retention.expired_through`, [after ?? null, limit + 1]);

  if (page.expired) fail(410, 'cursor_expired');
  const items = page.items.slice(0, limit);
  res.json({ items, next_cursor: items.length ? String(items.at(-1).seq) : null, has_more: page.items.length > limit });
 });
 const phone=async(c,v)=>(await one(c,'SELECT integration_phone($1,default_country_code) AS phone FROM integration_settings',[string(v,40)])).phone||fail(422,'invalid_phone');
 const lookup=async(c,p)=>{
  const rows=(await c.query('SELECT patient_id AS id,name,phone_normalized AS phone FROM patients WHERE phone_normalized=$1 AND archived_at IS NULL LIMIT 2',[p])).rows;
  if(rows.length>1) fail(409,'ambiguous'); return rows[0]??null;
 };
 api.get('/patients/lookup',async(req,res)=>res.json({patient:await lookup(pool,await phone(pool,req.query.phone))}));
 write('post','/patients',['name','phone','email'],201,async(c,b)=>{
  const p=await phone(c,b.phone),name=string(b.name),email=b.email===undefined?null:string(b.email,254);
  if(email&&!/^\S+@\S+\.\S+$/.test(email)) fail(422,'invalid_email');
  await c.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[p]);
  return await lookup(c,p)??await one(c,"INSERT INTO patients(name,phone,email,external_source) VALUES($1,$2,$3,'waflo') RETURNING patient_id AS id,name,phone_normalized AS phone",[name,'+'+p,email]);
 });
 write('post','/enquiries',['name','phone','source','status'],201,async(c,b)=>{
  if(b.status!=='new') fail(422,'invalid_status');
  return one(c,"INSERT INTO enquiries(name,phone_normalized,source,status) VALUES($1,$2,$3,'new') ON CONFLICT(phone_normalized) DO UPDATE SET phone_normalized=excluded.phone_normalized RETURNING id,status",[string(b.name),await phone(c,b.phone),string(b.source)]);
 });
 write('put','/enquiries/:id',['status'],200,async(c,b,p)=>{
  if(!['new','won','lost'].includes(b.status)) fail(422,'invalid_status');
  return await one(c,'UPDATE enquiries SET status=$1 WHERE id=$2 RETURNING id,status',[b.status,uuid(p.id)])||fail(404,'not_found');
 });
 const reserve=async(c,b,id)=>{
  const start=timestamp(b.start_at),end=timestamp(b.end_at);
  let current;
  if(id){
   current=await one(c,"SELECT provider_user,status FROM appointments WHERE appointment_id=$1 AND provider_user IS NOT NULL FOR UPDATE",[uuid(id)]);
   if(!current) fail(404,'not_found');
   if(current.status!=='SCHEDULED') fail(409,'conflict');

  }
  const doctor=uuid(b.doctor_id??current?.provider_user);
  if(!await one(c,'SELECT doctor_id FROM doctor_availability WHERE doctor_id=$1 FOR UPDATE',[doctor])) fail(404,'not_found');
  if(!(await slots(c,doctor,start,end,id)).some(s=>+s.start_at===+start&&+s.end_at===+end)) fail(409,'slot_unavailable');
  const minutes=(end-start)/60000;
  if(id) await c.query("UPDATE appointments SET appointment_at=$2,provider_user=$3,duration_minutes=$4,status='SCHEDULED' WHERE appointment_id=$1",[id,start,doctor,minutes]);
  else {
   if(!['video','in_person'].includes(b.mode)) fail(422,'invalid_mode');
   id=(await one(c,"INSERT INTO appointments(patient_id,appointment_at,provider_user,duration_minutes,mode,external_source) VALUES(COALESCE((SELECT merged_into FROM patients WHERE patient_id=$1),$1),$2,$3,$4,$5,'waflo') RETURNING appointment_id",[uuid(b.patient_id),start,doctor,minutes,b.mode])).appointment_id;
  }
  return appointment(c,id);
 };
 write('post','/appointments',['patient_id','doctor_id','start_at','end_at','mode'],201,(c,b)=>reserve(c,b));
 write('put','/appointments/:id',['doctor_id','start_at','end_at'],200,(c,b,p)=>reserve(c,b,p.id));
 write('post','/appointments/:id/cancel',[],200,async(c,b,p)=>{
  await c.query("UPDATE appointments SET status='CANCELLED' WHERE appointment_id=$1 AND provider_user IS NOT NULL",[uuid(p.id)]);
  return appointment(c,p.id);
 });
 write('post','/appointments/:id/payments',['payment_id','amount_minor','currency','reference','paid_at'],201,async(c,b,p)=>{
  const settings=await one(c,'SELECT billing_currency FROM integration_settings FOR UPDATE');
  if(b.currency!==settings.billing_currency) fail(422,'currency_mismatch');
  invoiceAmount(b.amount_minor,b.currency);
  if(!b.amount_minor) fail(422,'invalid_amount');
  const id=string(b.payment_id),ref=b.reference===undefined?null:string(b.reference),paid=timestamp(b.paid_at);
  const a=await one(c,'SELECT a.patient_id,d.fee_minor,p.name,p.address FROM appointments a JOIN doctor_availability d ON d.doctor_id=a.provider_user JOIN patients p ON p.patient_id=a.patient_id WHERE a.appointment_id=$1 FOR UPDATE OF a',[uuid(p.id)]);
  if(!a) fail(404,'not_found');
  let bill=await one(c,'SELECT id,status FROM billing_accounts WHERE appointment_id=$1 FOR UPDATE',[p.id]);
  if(!bill){
   const fee=invoiceAmount(Number(a.fee_minor),b.currency), cfg=await invoiceSettings(c);
   const seq=await one(c,'INSERT INTO invoice_year_sequence(year,last_number) VALUES(extract(year FROM now()),1) ON CONFLICT(year) DO UPDATE SET last_number=invoice_year_sequence.last_number+1 RETURNING year,last_number');
   bill=await one(c,`INSERT INTO billing_accounts(appointment_id,patient_id,invoice_number,status,subtotal,total,seq_year,seq_no,issued_at,due_date,buyer,seller,place)
   VALUES($1,$2,$3,'OPEN',$4,$4,$5,$6,now(),CURRENT_DATE+$7::int,$8,$9,$10) RETURNING id,status`,[p.id,a.patient_id,'PR '+seq.last_number+'/'+seq.year,fee,seq.year,seq.last_number,cfg.dueDays,{name:a.name,address:a.address},cfg.seller,cfg.place]);
   await c.query("INSERT INTO billing_items(account_id,description,quantity,unit_price,amount) VALUES($1,'Consultation',1,$2,$2)",[bill.id,fee]);
  }
  if(bill.status==='VOID') fail(409,'void_invoice');
  await c.query('INSERT INTO payments(payment_id,appointment_id,invoice_id,amount_minor,currency,reference,paid_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,p.id,bill.id,b.amount_minor,b.currency,ref,paid]);
  await c.query("UPDATE billing_accounts SET status='PAID' WHERE id=$1 AND total*power(10::numeric,$2::numeric)<=(SELECT sum(amount_minor) FROM payments WHERE invoice_id=$1)",[bill.id,currencyExponent(b.currency)]);
  await c.query("SELECT integration_event('payment_received',$1::jsonb)",[{appointment_id:p.id,payment_id:id,amount_minor:b.amount_minor,currency:b.currency,reference:ref}]);
  return {id};
 });
 api.use((req,res)=>res.status(404).json({error:'not_found'}));
 api.use((e,req,res,next)=>{if(e.type==='entity.parse.failed'||e.type==='entity.too.large') return res.status(422).json({error:'invalid_body'});const status=e.status??({'23503':404,'23505':409}[e.code])??500; res.status(status).json({error:e.status?e.message:status===409?'conflict':status===404?'not_found':'internal_error'});});
}
