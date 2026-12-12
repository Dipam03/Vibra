import React from 'react';
import {createRoot} from 'react-dom/client';
import './styles.css';
import './react.css';
import './mobile-premium.css';
import './messages.css';
import App from './App.jsx';
import './native/androidBridge.js';
import { Capacitor } from '@capacitor/core';

// Set before first React paint: native APK never shows web install CTA.
if (__VIBRA_ANDROID_BUILD__ === true || Capacitor.isNativePlatform()) {
  document.documentElement.classList.add('vibra-native-app');
}

// The old working config.js is still supported; .env also works at build time.
const current=window.VIBRA_CONFIG||{};
if((!current.supabaseUrl || current.supabaseUrl.includes('YOUR-')) && import.meta.env.VITE_SUPABASE_URL) {
  window.VIBRA_CONFIG={
    supabaseUrl:import.meta.env.VITE_SUPABASE_URL,
    supabasePublishableKey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY||''
  };
}
createRoot(document.getElementById('root')).render(<App/>);
