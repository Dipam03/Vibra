import React from 'react';

// React routes with stable screen landmarks. Their HTML content is supplied by
// the preserved Vibra controller until each screen's actions are migrated.
function FeatureScreen({html}) {
  return <div className="react-feature-surface" dangerouslySetInnerHTML={{__html:html||''}}/>;
}
export const HomeScreen=FeatureScreen;
export const ExploreScreen=FeatureScreen;
export const ReelsScreen=FeatureScreen;
export const ProfileScreen=FeatureScreen;
export const MessagesScreen=FeatureScreen;
export const NotificationsScreen=FeatureScreen;
export const SearchScreen=FeatureScreen;
const screens={home:HomeScreen,explore:ExploreScreen,reels:ReelsScreen,profile:ProfileScreen,messages:MessagesScreen,notifications:NotificationsScreen,search:SearchScreen};
export function Screen({view,html}) {
  const Page=screens[view]||HomeScreen;
  // Key avoids React reusing the wrong route's rendered media elements.
  return <section id="screen" className="screen"><Page key={view} html={html}/></section>;
}
