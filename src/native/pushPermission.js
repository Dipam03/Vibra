// Ask the Android system once automatically; user consent remains mandatory.
export const PUSH_PROMPT_KEY='vibra-push-permission-requested-v1';
export function createPushPermissionFlow({check,request,storage}) {
  let attempted=false, pending=null;
  return function ensurePermission({autoPrompt=false}={}) {
    if(pending)return pending;
    pending=(async()=>{
      let permission=await check();
      if(permission.receive==='granted')return permission;
      let recorded=attempted;
      try{recorded=recorded||storage?.getItem(PUSH_PROMPT_KEY)==='1';}catch{}
      // Only prompt on first launch; denials and dismissals are respected.
      if(autoPrompt&&!recorded&&permission.receive==='prompt'){
        permission=await request();
        attempted=true;
        try{storage?.setItem(PUSH_PROMPT_KEY,'1');}catch{}
      }
      return permission;
    })().finally(()=>{pending=null;});
    return pending;
  };
}
