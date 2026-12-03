import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

export async function verifyWaflo({pool,base,call,patient}) {
 const admin='/api/settings/integration', prefix=base+'/api/integration/v1';
 const credentials=await call('POST',admin+'/keys',{scopes:['integration.read','integration.write']});
 assert.equal(credentials.status,201);
 async function request(path,body,key=randomUUID(), method=body?'POST':'GET'){
  const response=await fetch(prefix+path,{method,headers:{'Content-Type':'application/json','X-API-Key':credentials.body.key,'Idempotency-Key':key},body:body?JSON.stringify(body):undefined});
  return {status:response.status,body:await response.json()};
 }
 assert.deepEqual(await call('GET',admin+'/currency'),{status:200,body:{currency:'EUR'}});
 assert.equal((await call('PUT',admin+'/currency',{currency:'KWD'})).status,422);
 assert.deepEqual(await request('/health'),{status:200,body:{status:'ok',timezone:'Asia/Kolkata'}});
 assert.equal((await call('GET','/api/integration/v1/health')).status,401);
 assert.equal((await fetch(base+'/api/me',{headers:{'X-API-Key':credentials.body.key}})).status,401);
 const limited=(await call('POST',admin+'/keys',{scopes:['integration.read']})).body;
 const limitedHeaders={'X-API-Key':limited.key,'Content-Type':'application/json'};
 assert.equal((await fetch(prefix+'/patients',{method:'POST',headers:limitedHeaders,body:'{}'})).status,403);
 await call('DELETE',admin+'/keys/'+limited.id);
 assert.equal((await fetch(prefix+'/health',{headers:limitedHeaders})).status,401);
 const doctor=(await pool.query("SELECT user_id FROM users WHERE username='regression'")).rows[0].user_id;
 await pool.query('INSERT INTO doctor_availability(doctor_id,fee_minor) VALUES($1,1500)',[doctor]);
 const tomorrow=new Date(Date.now()+2*86400000).toISOString().slice(0,10);
 const start=tomorrow+'T09:00:00+05:30',end=tomorrow+'T09:30:00+05:30';
 await pool.query("INSERT INTO doctor_hours(doctor_id,weekday,starts,ends) VALUES($1,extract(dow FROM $2::date),'09:00','10:00')",[doctor,tomorrow]);
 const listing=await request('/doctors/'+doctor+'/slots?'+new URLSearchParams({from:start,to:end}));
 assert.equal(listing.status,200,JSON.stringify(listing));assert.equal(listing.body.items.length,1);
 await pool.query("INSERT INTO doctor_hours(doctor_id,weekday,starts,ends,is_break) VALUES($1,extract(dow FROM $2::date),'09:05','09:10',true)",[doctor,tomorrow]);
 const slotPath='/doctors/'+doctor+'/slots?'+new URLSearchParams({from:start,to:end});
 assert.deepEqual((await request(slotPath)).body,{items:[]});
 await pool.query('DELETE FROM doctor_hours WHERE doctor_id=$1 AND is_break',[doctor]);
 await pool.query('INSERT INTO doctor_leave(doctor_id,starts,ends) VALUES($1,$2,$3)',[doctor,start,end]);
 assert.deepEqual((await request(slotPath)).body,{items:[]});
 await pool.query('DELETE FROM doctor_leave WHERE doctor_id=$1',[doctor]);
 const booking={doctor_id:doctor,patient_id:patient,mode:'video',start_at:start,end_at:end};
 const race=await Promise.all([request('/appointments',booking),request('/appointments',booking)]);
 assert.deepEqual(race.map(r=>r.status).sort(),[201,409]);
 const id=(await pool.query("INSERT INTO appointments(patient_id,appointment_at,external_source) VALUES($1,now(),'waflo') RETURNING appointment_id",[patient])).rows[0].appointment_id;
 const events=async()=> (await pool.query("SELECT payload FROM integration_outbox WHERE payload->'appointment'->>'id'=$1",[id])).rows;
 assert.equal((await request('/appointments/'+id)).status,404);
 assert.equal((await events()).length,0);
 await pool.query('UPDATE appointments SET provider_user=$1 WHERE appointment_id=$2',[doctor,id]);
 assert.deepEqual((await events()).map(r=>r.payload.appointment.status),['booked']);
 const leadCount=async()=>Number((await pool.query('SELECT count(*) FROM integration_outbox WHERE event_key=$1',['lead:'+patient])).rows[0].count);
 assert.equal(await leadCount(),0);
 await pool.query("UPDATE patients SET phone='9876543210' WHERE patient_id=$1",[patient]);
 await pool.query("UPDATE patients SET phone='+91 9876543210' WHERE patient_id=$1",[patient]);
 assert.equal(await leadCount(),1);
 const exact='/patients/lookup?phone=919876543210';
 assert.deepEqual(Object.keys((await request(exact)).body.patient).sort(),['id','name','phone']);
 await pool.query("INSERT INTO patients(name,phone) VALUES('Duplicate phone','+91 9876543210')");
 assert.equal((await request(exact)).status,409);
 const move=race.find(r=>r.status===201).body;
 assert.deepEqual(Object.keys(move).sort(),['id','slot','status']);
 assert.deepEqual(Object.keys(move.slot).sort(),['doctor_id','end_at','start_at']);
 const nextStart=tomorrow+'T09:30:00+05:30',nextEnd=tomorrow+'T10:00:00+05:30';
 assert.equal((await request('/appointments/'+move.id,{start_at:nextStart,end_at:nextEnd},randomUUID(),'PUT')).body.status,'rescheduled');
 assert.equal((await request('/appointments/'+move.id+'/cancel',{})).body.status,'cancelled');
 const enquiry=await request('/enquiries',{name:'Example',phone:'9800000001',source:'crm',status:'new'});
 assert.deepEqual(Object.keys(enquiry.body).sort(),['id','status']);
 assert.deepEqual((await request('/enquiries/'+enquiry.body.id,{status:'won'},randomUUID(),'PUT')).body,{id:enquiry.body.id,status:'won'});
 const newPatient=await request('/patients',{name:'Example',phone:'9800000002'});
 assert.deepEqual(Object.keys(newPatient.body).sort(),['id','name','phone']);
 assert.deepEqual((await request('/patients',{name:'Example',phone:'919800000002'})).body,newPatient.body);
 for(const d of (await request('/doctors')).body.items) assert.deepEqual(Object.keys(d).sort(),['currency','fee_minor','id','name','speciality']);
 for(const d of (await request('/services')).body.items) assert.deepEqual(Object.keys(d).sort(),['id','name']);
 const cx=await pool.connect();
 try {
 await cx.query('BEGIN');await cx.query("INSERT INTO patients(name,phone) VALUES('Rollback','9800000003')");
 assert.equal((await cx.query("SELECT event_id FROM integration_outbox WHERE payload->>'phone'='919800000003'")).rowCount,1);
 await cx.query('ROLLBACK');
 assert.equal((await cx.query("SELECT event_id FROM integration_outbox WHERE payload->>'phone'='919800000003'")).rowCount,0);
 } finally {cx.release();}

 // --- phone matching of national-format numbers (UK clinic with country code 44) ---
 const phoneOf=async(raw,country)=>(await pool.query('SELECT integration_phone($1,$2) AS p',[raw,country])).rows[0].p;
 assert.equal(await phoneOf('07983 988172','44'),'447983988172');
 assert.equal(await phoneOf('020 7946 0958','44'),'442079460958');
 assert.equal(await phoneOf('+44 7983 988172','44'),'447983988172');
 assert.equal(await phoneOf('0044 7983 988172','44'),'447983988172');
 assert.equal(await phoneOf('447983988172','44'),'447983988172');
 assert.equal(await phoneOf('7983988172','44'),'447983988172');
 assert.equal(await phoneOf('09876543210','91'),'919876543210');
 assert.equal(await phoneOf('9876543210','91'),'919876543210');   // unchanged behaviour
 assert.equal(await phoneOf('12345','44'),null);
 assert.equal(await phoneOf('call me','44'),null);

 // --- appointments made inside the EPR are announced with the patient's phone; no-show is its own status ---
 const localPatient=(await pool.query("INSERT INTO patients(name,phone) VALUES('Reception Patient','+91 9811122233') RETURNING patient_id")).rows[0].patient_id;
 const inEpr=(await pool.query("INSERT INTO appointments(patient_id,appointment_at,provider_user,duration_minutes) VALUES($1,now()+interval '3 days',$2,30) RETURNING appointment_id",[localPatient,doctor])).rows[0].appointment_id;
 const syncEvents=async()=>(await pool.query("SELECT payload FROM integration_outbox WHERE payload->>'type'='appointment_synced' AND payload->'appointment'->>'id'=$1 ORDER BY created_at",[inEpr])).rows.map(r=>r.payload);
 let sync=await syncEvents();
 assert.deepEqual(sync.map(e=>e.appointment.status),['booked']);
 assert.deepEqual(sync[0].patient,{id:localPatient,phone:'919811122233'});
 await pool.query("UPDATE appointments SET status='NO_SHOW' WHERE appointment_id=$1",[inEpr]);
 await pool.query("UPDATE appointments SET notes=notes WHERE appointment_id=$1",[inEpr]).catch(()=>{});   // no event for unrelated edits
 sync=await syncEvents();
 assert.deepEqual(sync.map(e=>e.appointment.status),['booked','no_show']);
 await pool.query("UPDATE appointments SET status='SCHEDULED',appointment_at=appointment_at+interval '1 day' WHERE appointment_id=$1",[inEpr]);
 assert.equal((await syncEvents()).at(-1).appointment.status,'rescheduled');
 const phoneless=(await pool.query("INSERT INTO patients(name) VALUES('No phone') RETURNING patient_id")).rows[0].patient_id;
 const quiet=(await pool.query("INSERT INTO appointments(patient_id,appointment_at,provider_user,duration_minutes) VALUES($1,now()+interval '4 days',$2,30) RETURNING appointment_id",[phoneless,doctor])).rows[0].appointment_id;
 assert.equal((await pool.query("SELECT 1 FROM integration_outbox WHERE payload->'appointment'->>'id'=$1",[quiet])).rowCount,0);  // nothing to match without a phone
 // an appointment made through the integration reports a no-show as "no_show", not "cancelled"
 await pool.query("UPDATE appointments SET status='NO_SHOW' WHERE appointment_id=$1",[id]);
 assert.equal((await request('/appointments/'+id)).body.status,'no_show');
 assert.equal((await events()).at(-1).payload.appointment.status,'no_show');
 await pool.query("UPDATE appointments SET status='SCHEDULED' WHERE appointment_id=$1",[id]);

 const path='/appointments/'+id+'/payments', key=randomUUID(), payment={payment_id:randomUUID(),amount_minor:1500,currency:'EUR',paid_at:new Date().toISOString()};
 assert.deepEqual(await request(path,{...payment,currency:'JPY'}),{status:422,body:{error:'currency_mismatch'}});
 assert.equal((await request(path,{...payment,amount_minor:1500.1})).status,422);
 assert.equal((await pool.query('SELECT id FROM billing_accounts WHERE appointment_id=$1',[id])).rowCount,0);
 assert.equal((await pool.query('SELECT payment_id FROM payments WHERE appointment_id=$1',[id])).rowCount,0);
 for(let n=0;n<2;n++) assert.deepEqual(await request(path,payment,key),{status:201,body:{id:payment.payment_id}});
 assert.deepEqual((await pool.query('SELECT total,status FROM billing_accounts WHERE appointment_id=$1',[id])).rows,[{total:'15.00',status:'PAID'}]);
 assert.equal((await call('PUT',admin+'/currency',{currency:'JPY'})).status,409);
 assert.equal((await request(path,{...payment,amount_minor:20},key)).status,422);
 const feed=await request('/events?limit=100');
 assert.equal(feed.status,200);
 const eventFields={lead_created:['patient_id','name','phone','source'],appointment_status_changed:['appointment'],appointment_synced:['appointment','patient'],payment_received:['appointment_id','payment_id','amount_minor','currency','reference'],doctor_schedule_changed:['doctor_id']};
 for(const {event} of feed.body.items){
  const keys=['event_id','type',...eventFields[event.type]];
  if(event.type==='lead_created' && event.email!==undefined) keys.push('email');
  assert.deepEqual(Object.keys(event).sort(),keys.sort());
  if(event.appointment){
   assert.deepEqual(Object.keys(event.appointment).sort(),['id','slot','status']);
   assert.deepEqual(Object.keys(event.appointment.slot).sort(),['doctor_id','end_at','start_at']);
  }
 }

}
