const PROJECT='jjxvlofcnyiqrtvwccsq';
const fail=(status,error)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}});
async function sameToken(actual,expected){
  // Compare fixed-size hashes without early return on a matching prefix.
  const encode=new TextEncoder();
  const [a,b]=await Promise.all([actual,expected].map(s=>crypto.subtle.digest('SHA-256',encode.encode(s))));
  const x=new Uint8Array(a),y=new Uint8Array(b);let mismatch=0;
  for(let i=0;i<x.length;i++)mismatch|=x[i]^y[i];
  return mismatch===0;
}
export function createHandler(env,transport=fetch){
  return async request=>{
    if(request.method!=='POST')return fail(405,'method_not_allowed');
    const expected=env.GCAI_QUOTA_VERIFIER_TOKEN;
    if(!/^[a-f0-9]{64}$/.test(expected||'')||!env.SUPABASE_SERVICE_ROLE_KEY||env.SUPABASE_URL!==`https://${PROJECT}.supabase.co`){
      return fail(503,'verifier_unavailable');
    }
    const header=request.headers.get('Authorization')||'';
    if(!/^Bearer [a-f0-9]{64}$/.test(header)||!await sameToken(header.slice(7),expected))return fail(401,'unauthorized');
    // Fixed-operation protocol: reject caller arguments or SQL rather than ignore them.
    // Bound bytes even for requests without Content-Length.
    try{
      if(Number(request.headers.get('Content-Length')||0)>64)return fail(400,'invalid_request');
      const reader=request.body?.getReader();let text='',bytes=0;
      if(!reader)return fail(400,'invalid_request');
      const decoder=new TextDecoder();
      while(true){const {value,done}=await reader.read();if(done)break;bytes+=value.byteLength;if(bytes>64){await reader.cancel();return fail(400,'invalid_request')}text+=decoder.decode(value,{stream:true})}
      text+=decoder.decode();
      const body=JSON.parse(text);
      if(!body||Array.isArray(body)||typeof body!=='object'||Object.keys(body).length!==0)return fail(400,'invalid_request');
      const response=await transport(`${env.SUPABASE_URL}/rest/v1/rpc/gpc_verify_registered_quota_release`,{
        method:'POST',headers:{apikey:env.SUPABASE_SERVICE_ROLE_KEY,Authorization:`Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,'Content-Type':'application/json'},
        body:'{}',redirect:'error',signal:AbortSignal.timeout(20000),
      });
      if(!response.ok||await response.json()!=='quota_release_gate_passed')return fail(503,'verification_failed');
      return Response.json({project_ref:PROJECT,check:'registered_quota_admission',version:1,result:'quota_release_gate_passed'},
        {headers:{'Cache-Control':'no-store'}});
    }catch(error){
      if(error instanceof SyntaxError)return fail(400,'invalid_request');
      return fail(503,'verification_failed');
    }
  };
}
