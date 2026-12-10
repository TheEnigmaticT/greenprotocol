import {createHandler} from '../supabase/functions/release-quota-verifier/handler.mjs';
function equal(a,b){if(JSON.stringify(a)!==JSON.stringify(b))throw Error('Expected '+JSON.stringify(b)+' got '+JSON.stringify(a))}
const token='a'.repeat(64),key='test-service-key';
const env={GCAI_QUOTA_VERIFIER_TOKEN:token,SUPABASE_URL:'https://jjxvlofcnyiqrtvwccsq.supabase.co',SUPABASE_SERVICE_ROLE_KEY:key};
const request=(authorization='Bearer '+token,body='{}')=>new Request('https://edge.test',{method:'POST',headers:{Authorization:authorization,'Content-Type':'application/json'},body});
Deno.test('authorized fixed operation forwards no caller SQL and returns exact receipt',async()=>{
 let called=0;const handler=createHandler(env,async(url,options)=>{called++;equal(url,env.SUPABASE_URL+'/rest/v1/rpc/gpc_verify_registered_quota_release');equal(options.body,'{}');equal(options.redirect,'error');equal(options.headers.apikey,key);return new Response(JSON.stringify('quota_release_gate_passed'))});
 const r=await handler(request());equal(r.status,200);equal(await r.json(),{project_ref:'jjxvlofcnyiqrtvwccsq',check:'registered_quota_admission',version:1,result:'quota_release_gate_passed'});equal(called,1);
});
Deno.test('missing wrong and malformed bearer tokens cannot reach database',async()=>{
 let calls=0;const handler=createHandler(env,()=>{calls++;throw Error('must not call')});
 for(const auth of ['', 'Bearer bad','Bearer '+token+'x','Basic '+token])equal((await handler(request(auth))).status,401);
 equal(calls,0);
});
Deno.test('missing secret and wrong project fail closed without network',async()=>{
 for(const invalid of [{...env,GCAI_QUOTA_VERIFIER_TOKEN:''},{...env,SUPABASE_SERVICE_ROLE_KEY:''},{...env,SUPABASE_URL:'https://qqyzyezwlzvckjtggoes.supabase.co'}]){
 let calls=0;const h=createHandler(invalid,()=>{calls++;throw Error('must not call')});equal((await h(request())).status,503);equal(calls,0);
 }
});
Deno.test('only POST and empty object accepted, no caller parameters',async()=>{
 let calls=0;const h=createHandler(env,()=>{calls++;throw Error('must not call')});
 equal((await h(new Request('https://edge.test'))).status,405);
 for(const body of ['{"query":"select 1"}','{"user_id":"customer"}','[]','null','not json'])equal((await h(request('Bearer '+token,body))).status,400);
 equal(calls,0);
});
Deno.test('backend failures never leak response bodies or credentials',async()=>{
 const r=await createHandler(env,async()=>new Response('private-database-error '+key,{status:500}))(request());equal(r.status,503);
 const text=await r.text();equal(text.includes(key),false);equal(text.includes('private-database-error'),false);
});
Deno.test('wrong database receipt fails closed',async()=>{
 for(const data of ['almost_passed',null,{result:'quota_release_gate_passed'}])equal((await createHandler(env,async()=>Response.json(data))(request())).status,503);
});
Deno.test('network errors fail closed with no secret in response',async()=>{
 const r=await createHandler(env,()=>{throw Error(key)})(request());equal(r.status,503);equal((await r.text()).includes(key),false);
});
