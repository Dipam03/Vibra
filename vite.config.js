import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join} from 'node:path';

const onVercel=process.env.VERCEL==='1'||Boolean(process.env.VERCEL_ENV);
const base=onVercel?'/':'/Vibra/';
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
  plugins:[react(),adjustManifest()],
  base,
  build:{outDir:'dist',emptyOutDir:true}
});
