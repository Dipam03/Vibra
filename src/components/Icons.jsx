import React from 'react';

const paths = {
  home: <><path d="m3 10 9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 22v-8h6v8"/></>,
  explore: <><circle cx="12" cy="12" r="10"/><path d="m16.2 7.8-2.7 5.7-5.7 2.7 2.7-5.7z"/></>,
  reels: <><rect x="4" y="11" width="16" height="11" rx="2"/><path d="m4 11-2-5 17-5 2 5-17 5ZM7 4l4 6m3-8 4 6"/></>,
  create: <><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M12 8v8M8 12h8"/></>,
  user: <><circle cx="12" cy="12" r="10"/><circle cx="12" cy="10" r="3"/><path d="M5.5 19c1.2-4.4 11.8-4.4 13 0"/></>,
  heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>,
  send: <><path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/></>,
  download: <><path d="M12 3v13m-5-5 5 5 5-5M4 19h16"/></>,
};
export function Icon({name,size=23,className=''}) {
  return <svg className={`lucide ${className}`} aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{paths[name]||paths.user}</svg>;
}
