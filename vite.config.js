import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';

const onVercel=process.env.VERCEL==='1'||Boolean(process.env.VERCEL_ENV);
const onAndroid=process.env.VIBRA_ANDROID==='1';
const base=onAndroid?'./':onVercel?'/':'/Vibra/';
// Each host gets a valid standalone PWA scope; no /Vibra/ URLs on Vercel.
function adjustManifest(){
  return {name:'vibra-manifest-base',closeBundle(){
    const manifestPath=join(process.cwd(),'dist','manifest.json');
    if(existsSync(manifestPath)){
      const data=JSON.parse(readFileSync(manifestPath,'utf8'));
      data.id=base;data.start_url=base;data.scope=base;
      writeFileSync(manifestPath,JSON.stringify(data,null,2));
    }
  }};
}
export default defineConfig({
  plugins:[react(),adjustManifest(),{
    name:'vibra-android-html',
    transformIndexHtml(html) {
      // Installed Capacitor apps use the native shell, not web PWA install UI.
      return onAndroid ? html.replace(/<script[^>]*pwa\.js[^>]*><\/script>/i,'') : html;
    }
  }],
  base,
  define: {
    __VIBRA_FCM_CONFIGURED__: JSON.stringify(process.env.VIBRA_FCM_CONFIGURED==='1'),
    // Compile-time guarantee: hide web-only install actions in every Android APK.
    __VIBRA_ANDROID_BUILD__: JSON.stringify(onAndroid)
  },
  build:{outDir:'dist',emptyOutDir:true}
});
