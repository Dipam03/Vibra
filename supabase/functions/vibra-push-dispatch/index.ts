// Vibra Android v4.4: FCM HTTP v1 dispatcher.
// Server-only. No Google private key or Supabase service-role key is embedded in the APK.
// Required Edge Function secret: FIREBASE_SERVICE_ACCOUNT_JSON.
// Dispatch authentication secret is stored encrypted in Supabase Vault, accessible via a service_role-only RPC.
// Supabase injects SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY automatically.
import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const json = (status: number, payload: unknown) =>
  new Response(JSON.stringify(payload), { status, headers: {"content-type":"application/json","cache-control":"no-store"} });

async function sameSecret(a: string, b: string) {
  if (!a || !b) return false;
  const digest=async (str:string)=>new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(str)));
  const [left,right]=await Promise.all([digest(a),digest(b)]);
  let mismatch=0;
  for(let i=0;i<left.length;i++)mismatch|=left[i]^right[i];
  return mismatch===0;
}
function base64url(bytes: Uint8Array) {
  let bin="";
  for(const x of bytes)bin+=String.fromCharCode(x);
  return btoa(bin).replace(/\+/g,"-").replace(/\//g,"_").replace(/=/g,"");
}
async function firebaseAccessToken(service: Record<string,string>) {
  if(!service.client_email || !service.private_key || !service.project_id)throw Error("Incomplete Firebase service account");
  const pem=service.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
  const bytes=Uint8Array.from(atob(pem), c=>c.charCodeAt(0));
  const key=await crypto.subtle.importKey("pkcs8",bytes,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
  const now=Math.floor(Date.now()/1000);
  const head=base64url(new TextEncoder().encode(JSON.stringify({alg:"RS256",typ:"JWT"})));
  const claims=base64url(new TextEncoder().encode(JSON.stringify({
    iss:service.client_email,sub:service.client_email,
    scope:"https://www.googleapis.com/auth/firebase.messaging",
    aud:service.token_uri||"https://oauth2.googleapis.com/token",
    iat:now,exp:now+3600
  })));
  const raw=head+"."+claims;
  const sig=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,new TextEncoder().encode(raw)));
  const assertion=raw+"."+base64url(sig);
  const body=new URLSearchParams({
    grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",
    assertion
  });
  const res=await fetch(service.token_uri||"https://oauth2.googleapis.com/token",{
    method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body
  });
  const data=await res.json();
  if(!res.ok||typeof data.access_token!=="string")throw Error("Firebase OAuth token unavailable: "+res.status);
  return data.access_token as string;
}

const encoder=new TextEncoder();
async function deviceHash(token:string){
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(token))),b=>b.toString(16).padStart(2,"0")).join("");
}
async function replySignature(secret:string,content:string){
  const key=await crypto.subtle.importKey("raw",encoder.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return base64url(new Uint8Array(await crypto.subtle.sign("HMAC",key,encoder.encode("vibra-direct-reply-v1:"+content))));
}
async function issueReplyTicket(secret:string,notification:string,token:string){
  const content=base64url(encoder.encode(JSON.stringify({n:notification,d:await deviceHash(token),exp:Math.floor(Date.now()/1000)+86400})));
  return content+"."+await replySignature(secret,content);
}
async function verifyReplyTicket(secret:string,ticket:string){
  if(ticket.length>800)return null;
  const parts=ticket.split(".");
  if(parts.length!==2||!await sameSecret(parts[1],await replySignature(secret,parts[0])))return null;
  try{
    const decoded=parts[0].replace(/-/g,"+").replace(/_/g,"/");
    const c=JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(decoded),ch=>ch.charCodeAt(0))));
    if(!/^[a-f0-9-]{36}$/i.test(c.n)||!/^[a-f0-9]{64}$/.test(c.d)||!Number.isInteger(c.exp)||c.exp<Math.floor(Date.now()/1000))return null;
    return c as {n:string;d:string;exp:number};
  }catch{return null;}
}

function notificationText(kind:string) {
  switch(kind) {
    case "message":return ["New message","Someone sent you a message on Vibra."];
    case "mention":return ["You were mentioned","Someone mentioned you in a Vibra post or comment."];
    case "story_mention":return ["Story mention","Someone mentioned you in a Vibra story."];
    case "story_like":return ["Story like","Someone liked your Vibra story."];
    case "friend_joined":return ["Someone you may know","A new account is connected to someone you follow."];
    case "like":return ["New like","Someone liked your post on Vibra."];
    case "comment":return ["New comment","Someone commented on your post."];
    case "follow":return ["New follower","Someone started following you."];
    case "follow_request":return ["Follow request","Someone requested to follow you."];
    case "follow_accept":return ["Follow accepted","Your follow request was accepted."];
    default:return ["Vibra activity","You have a new notification."];
  }
}
// Limit notification content without breaking Unicode Bengali or emoji.
function previewText(input: unknown, limit: number): string {
  const clean=String(input??"").replace(/[\u0000-\u001f\u007f-\u009f]/g," ").replace(/\s+/g," ").trim();
  const chars=Array.from(clean);
  return chars.length>limit?chars.slice(0,limit-1).join("")+"…":clean;
}
function messagePreview(message: {body?: string; media_type?: string; media_path?: string; shared_post_id?: string}, reel=false): string {
  const body=previewText(message.body,160);
  if(message.shared_post_id)return reel?"Shared a reel":"Shared a post";
  if(message.media_path){
    const media=String(message.media_type||"").toLowerCase();
    const label=media.includes("video")?"Sent a video":media.includes("audio")?"Sent a voice message":"Sent a photo";
    return body?previewText(label+": "+body,160):label;
  }
  return body||"Sent you a message";
}

type Queue = { notification_id:string; user_id:string; kind:string; attempts:number; last_attempt_at:string|null };

Deno.serve(async (request:Request)=>{
  if(request.method!=="POST")return json(405,{error:"Method not allowed"});
  let secret=Deno.env.get("PUSH_DISPATCH_SECRET")||"";
  const firebaseSecret=Deno.env.get("FIREBASE_SERVICE_ACCOUNT_JSON")||"";
  const supabaseUrl=Deno.env.get("SUPABASE_URL")||"";
  let serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
  // New Supabase projects also expose secret keys as a JSON map.
  // Use a server-only default key when no legacy service-role key exists.
  if (!serviceKey) {
    try { serviceKey=JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")||"{}").default||""; }
    catch { serviceKey=""; }
  }
  if(!firebaseSecret||!supabaseUrl||!serviceKey) {
    // Booleans only; never log the Firebase service account or Supabase keys.
    console.error("VIBRA_FCM_CONFIGURATION_CHECK",JSON.stringify({
      firebaseServiceAccountConfigured:Boolean(firebaseSecret),
      supabaseUrlConfigured:Boolean(supabaseUrl),
      supabaseServiceKeyConfigured:Boolean(serviceKey)
    }));
    return json(503,{error:"FCM not configured; no notifications dispatched"});
  }
  const supabase=createClient(supabaseUrl,serviceKey,{auth:{autoRefreshToken:false,persistSession:false}});
  if(!secret){
    const {data,error}=await supabase.rpc("vibra_push_read_dispatch_secret");
    if(error || typeof data!=="string" || !data)
      return json(503,{error:"Server dispatcher key not available"});
    secret=data;
  }
  if(request.headers.get("x-vibra-action")==="delivery-receipt"){
    try{
      const raw=await request.text();
      if(raw.length>1600)return json(413,{error:"Receipt too large"});
      const payload=JSON.parse(raw);
      if(typeof payload.ticket!=="string")return json(400,{error:"Invalid receipt"});
      const claim=await verifyReplyTicket(secret,payload.ticket);
      if(!claim)return json(401,{error:"Receipt expired or invalid"});
      const {data,error}=await supabase.rpc("vibra_ack_push_delivery",{p_notification:claim.n,p_device_hash:claim.d});
      if(error||data!==true)return json(409,{error:"Receipt unavailable"});
      return json(200,{ok:true});
    }catch{return json(400,{error:"Invalid receipt"});}
  }
  if(request.headers.get("x-vibra-action")==="direct-reply"){
    // The ticket is scoped to one notification and one active device, not an account login token.
    try{
      const raw=await request.text();
      if(raw.length>20000)return json(413,{error:"Reply too large"});
      const payload=JSON.parse(raw);
      if(typeof payload.ticket!=="string"||typeof payload.body!=="string"||!payload.body.trim()||Array.from(payload.body).length>4000)return json(400,{error:"Invalid reply"});
      const claim=await verifyReplyTicket(secret,payload.ticket);
      if(!claim)return json(401,{error:"Reply expired or invalid"});
      const {error}=await supabase.rpc("vibra_direct_reply",{p_notification:claim.n,p_device_hash:claim.d,p_body:payload.body});
      if(error)return json(409,{error:"Reply unavailable; open Vibra to continue"});
      return json(200,{ok:true});
    }catch{return json(400,{error:"Invalid reply"});}
  }
  if(!await sameSecret(request.headers.get("x-vibra-push-secret")||"",secret))
    return json(401,{error:"Unauthorized"});
  let account:Record<string,string>;
  try {account=JSON.parse(firebaseSecret);if(!account.project_id)throw Error("Missing project ID");}
  catch{return json(503,{error:"Firebase service account JSON not available"})}
  let accessToken:string;
  try {accessToken=await firebaseAccessToken(account);}
  catch(error){console.error("FCM authorization error",String(error));return json(503,{error:"Firebase authorization failed"})}
  const {data:queue,error:queueError}=await supabase.from("push_dispatch_queue")
    .select("notification_id,user_id,kind,attempts,last_attempt_at")
    .is("completed_at",null).lt("attempts",5)
    .order("created_at",{ascending:true}).limit(40);
  if(queueError) return json(500,{error:"Cannot read push queue"});
  let sent=0,failed=0,skipped=0;
  for(const row of (queue||[]) as Queue[]){
    // Claim this row for one worker; retry only after a 90-second timeout.
    const stale=new Date(Date.now()-90000).toISOString();
    if(row.last_attempt_at && row.last_attempt_at>stale)continue;
    let claim=supabase.from("push_dispatch_queue")
      .update({attempts:row.attempts+1,last_attempt_at:new Date().toISOString()})
      .eq("notification_id",row.notification_id).eq("attempts",row.attempts)
      .is("completed_at",null);
    claim=row.last_attempt_at?claim.lt("last_attempt_at",stale):claim.is("last_attempt_at",null);
    const {data:claimed,error:claimError}=await claim.select("notification_id").maybeSingle();
    if(claimError||!claimed)continue;
    try {
      const [{data:n,error:nError},{data:p},{data:devices,error:devError}]=await Promise.all([
        supabase.from("notifications").select("id,user_id,actor_id,target_id,kind,message_id").eq("id",row.notification_id).eq("user_id",row.user_id).maybeSingle(),
        supabase.from("push_preferences").select("enabled,messages,likes,comments,follows,mentions,stories,suggestions").eq("user_id",row.user_id).maybeSingle(),
        supabase.from("push_devices").select("token,direct_reply").eq("user_id",row.user_id).eq("platform","android").limit(15)
      ]);
      if(nError||devError)throw Error("Notification lookup failed");
      const prefKind=(["follow","follow_request","follow_accept"].includes(row.kind))?"follows":
        row.kind==="message"?"messages":row.kind==="like"?"likes":row.kind==="mention"||row.kind==="story_mention"?"mentions":row.kind==="story_like"?"stories":row.kind==="friend_joined"?"suggestions":"comments";
      if(!n||p&&(p.enabled===false||p[prefKind]===false)||!devices?.length) {
        await supabase.from("push_dispatch_queue").update({completed_at:new Date().toISOString(),last_error:null})
          .eq("notification_id",row.notification_id);
        skipped++;continue;
      }
      let [title,body]=notificationText(n.kind);
      if(n.kind==="message" && n.message_id){
        const [{data:m,error:mError},{data:profile,error:profileError},{data:c,error:cError}]=await Promise.all([
          supabase.from("messages").select("id,conversation_id,sender_id,body,media_type,media_path,shared_post_id,hidden_by_recipient").eq("id",n.message_id).maybeSingle(),
          supabase.from("profiles").select("display_name,username").eq("id",n.actor_id).maybeSingle(),
          supabase.from("conversations").select("created_by,recipient_id").eq("id",n.target_id).maybeSingle()
        ]);
        if(mError||profileError||cError)throw Error("Message preview lookup failed");
        const participants=c&&((c.created_by===n.actor_id&&c.recipient_id===n.user_id)||(c.recipient_id===n.actor_id&&c.created_by===n.user_id));
        if(!m||m.hidden_by_recipient||!participants||m.sender_id!==n.actor_id||m.conversation_id!==n.target_id){
          await supabase.from("push_dispatch_queue").update({completed_at:new Date().toISOString(),last_error:null}).eq("notification_id",row.notification_id);
          skipped++;continue;
        }
        let reel=false;
        if(m.shared_post_id){
          const {data:post,error:postError}=await supabase.from("posts").select("is_reel").eq("id",m.shared_post_id).maybeSingle();
          if(postError)throw Error("Shared post lookup failed");
          reel=Boolean(post?.is_reel);
        }
        title=previewText(profile?.display_name,60)|| (profile?.username?"@"+previewText(profile.username,59):"New message");
        body=messagePreview(m,reel);
      }
      let transient=false;
      for(const device of devices){
        const data:Record<string,string>={
          notification_id:String(n.id),kind:String(n.kind),
          target_id:String(n.target_id||""),actor_id:String(n.actor_id||"")
        };
        const direct=n.kind==="message"&&Boolean(n.message_id)&&device.direct_reply===true;
        // FCM data-only delivery allows the native service to construct a RemoteInput action.
        // Other notifications and previous APKs keep the previous notification payload.
        if(direct){
          data.title=title;data.body=body;
          data.reply_ticket=await issueReplyTicket(secret,String(n.id),device.token);
        }
        const message=direct?{token:device.token,data,android:{priority:"high",ttl:"86400s"}}:
          {token:device.token,notification:{title,body},data,android:{priority:"high",notification:{channel_id:row.kind==="message"?"vibra_messages":"vibra_activity"}}};
        const res=await fetch("https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(account.project_id)+"/messages:send",{
          method:"POST",headers:{"authorization":"Bearer "+accessToken,"content-type":"application/json"},
          body:JSON.stringify({message})
        });
        if(res.ok){sent++;continue;}
        const payload=await res.text();
        if(res.status===404 || (res.status===400 && payload.includes("UNREGISTERED"))) {
          await supabase.from("push_devices").delete().eq("user_id",row.user_id).eq("token",device.token);
        } else {transient=true; console.warn("FCM delivery error",res.status);}
      }
      if(transient)throw Error("FCM temporary delivery failure");
      await supabase.from("push_dispatch_queue").update({completed_at:new Date().toISOString(),last_error:null})
        .eq("notification_id",row.notification_id);
    } catch(e) {
      failed++;
      await supabase.from("push_dispatch_queue").update({last_error:String(e).slice(0,300)})
        .eq("notification_id",row.notification_id);
    }
  }
  return json(200,{processed:(queue||[]).length,sent,failed,skipped});
});
