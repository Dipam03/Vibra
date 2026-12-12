#!/usr/bin/env python3
"""Post-process the generated Capacitor Android project for Vibra."""
from pathlib import Path
from shutil import copy2

root = Path(__file__).resolve().parent.parent
android = root / 'android' / 'app' / 'src' / 'main'
manifest = android / 'AndroidManifest.xml'
if not manifest.exists():
    raise SystemExit('Run npx cap add android first')

xml = manifest.read_text(encoding='utf-8')
if 'android.permission.POST_NOTIFICATIONS' not in xml:
    xml = xml.replace('<application', '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n    <application', 1)
    manifest.write_text(xml, encoding='utf-8')
if 'android:scheme="vibra"' not in xml:
    intent = '''
            <!-- PKCE OAuth callback. Add vibra://auth to Supabase Redirect URLs. -->
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="vibra" android:host="auth" />
            </intent-filter>
'''
    if '</activity>' not in xml:
        raise SystemExit('No MainActivity found')
    xml = xml.replace('</activity>', intent + '        </activity>', 1)
    manifest.write_text(xml, encoding='utf-8')

# Replace only the Capacitor message service; inherited token callbacks remain intact.
if 'xmlns:tools=' not in xml:
    xml = xml.replace('<manifest', '<manifest xmlns:tools="http://schemas.android.com/tools"', 1)
if 'VibraMessagingService' not in xml:
    services = '''
        <service android:name="com.capacitorjs.plugins.pushnotifications.MessagingService" tools:node="remove" />
        <service android:name=".VibraMessagingService" android:exported="false">
            <intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT" /></intent-filter>
        </service>
        <receiver android:name=".VibraReplyReceiver" android:exported="false" />
'''
    xml = xml.replace('</application>', services + '    </application>', 1)
    manifest.write_text(xml, encoding='utf-8')

# The plugin declares Firebase Messaging as an implementation dependency, so the
# app module needs its own compile-time dependency for our subclass.
import re
plugin_gradle=root/'node_modules'/'@capacitor'/'push-notifications'/'android'/'build.gradle'
version_match=re.search(r"firebaseMessagingVersion\s*=.*?\:\s*['\"]([0-9.]+)['\"]",plugin_gradle.read_text(encoding='utf-8'))
if not version_match:
    raise SystemExit('Cannot identify the installed Firebase Messaging library version')
app_gradle=root/'android'/'app'/'build.gradle'
gradle=app_gradle.read_text(encoding='utf-8')
if 'Vibra native direct reply Firebase dependency' not in gradle:
    gradle += '\n// Vibra native direct reply Firebase dependency\ndependencies {\n    implementation "com.google.firebase:firebase-messaging:' + version_match.group(1) + '"\n}\n'
    app_gradle.write_text(gradle,encoding='utf-8')

native_src=root/'native-android'
java_dir=android/'java'/'com'/'dipam03'/'vibra'
java_dir.mkdir(parents=True,exist_ok=True)
for filename in ['VibraMessagingService.java','VibraReplyReceiver.java']:
    copy2(native_src/filename,java_dir/filename)
res=android / 'res'
(res/'drawable').mkdir(parents=True,exist_ok=True)
copy2(native_src/'vibra_notification_icon.xml',res/'drawable'/'vibra_notification_icon.xml')
icon = root / 'public' / 'icon-192.png'
maskable = root / 'public' / 'icon-maskable-512.png'
if not icon.exists() or not maskable.exists():
    raise SystemExit('Missing Vibra brand icons')
for folder in sorted(res.glob('mipmap-*')):
    if not folder.is_dir() or folder.name.endswith('v26'):
        continue
    copy2(icon, folder / 'ic_launcher.png')
    copy2(icon, folder / 'ic_launcher_round.png')

drawable = res / 'drawable-nodpi'
drawable.mkdir(parents=True,exist_ok=True)
copy2(maskable,drawable / 'vibra_launcher_foreground.png')
adaptive = res / 'mipmap-anydpi-v26'
adaptive.mkdir(parents=True,exist_ok=True)
xml = '''<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@android:color/black"/>
    <foreground android:drawable="@drawable/vibra_launcher_foreground"/>
</adaptive-icon>
'''
for name in ['ic_launcher.xml','ic_launcher_round.xml']:
    (adaptive/name).write_text(xml,encoding='utf-8')
print('Vibra native manifest and app icons prepared.')

# Native media autoplay uses a genuine installed app WebView (browser policies still apply to web).
activity = java_dir / 'MainActivity.java'
if activity.exists():
    source = activity.read_text(encoding='utf-8')
    if 'setMediaPlaybackRequiresUserGesture' not in source:
        hook = '''
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
        getWindow().setStatusBarColor(android.graphics.Color.BLACK);
        getWindow().setNavigationBarColor(android.graphics.Color.BLACK);
    }
'''
        if 'void onCreate(' in source:
            raise SystemExit('Unexpected MainActivity lifecycle implementation')
        source = re.sub(r'(class MainActivity extends BridgeActivity\s*\{)', lambda m: m.group(1) + hook, source, count=1)
        if 'setMediaPlaybackRequiresUserGesture' not in source:
            raise SystemExit('Could not configure native media playback')
        activity.write_text(source, encoding='utf-8')
