// ============================================================================
//  patch-android.mjs – passt das von Capacitor erzeugte Android-Projekt an.
//  Laeuft im GitHub-Build nach "npx cap add android" + "npx cap sync android".
//  Wirft bei Fehlern -> der Build bricht sichtbar ab statt still kaputt zu sein.
//
//  1. Mikrofon-Berechtigungen (Stimmgeraet, Tonerkennung, Rhythmus)
//  2. AdMob-App-ID (ohne eigene ID: Googles Test-App-ID)
//  3. Ruecksprung nach Google-Login: jazzflow://auth  -> oeffnet die App
//  4. Erinnerungen: KEIN "exakter Wecker" (SCHEDULE_EXACT_ALARM entfernen,
//     Play-Richtlinie). Lokale Hinweise kommen dann auf ein paar Minuten genau.
//  3b. Geteilte Sessions/Sets: jazzflow://import#jf=…  (Knopf auf der Web-Seite)
//  3c. App-Link https://jazz-flow.base44.app/daily-session/sessions#jf=… oeffnet
//      direkt die App – nur wenn die Domain /.well-known/assetlinks.json liefert
//      (sonst oeffnet der Link wie bisher den Browser). Nur DIESER Pfad.
//  5. Teilen-Ziel: JazzFlow erscheint im Teilen-Menue fuer HTML-Dateien
//     (iReal-Pro-Export) -> Change Game. Plugin + MainActivity aus native/android/.
//  6. Code-Optimierung (Play-Warnung "Verschleierung 0 %"): R8 im Release an.
//     Capacitor-Bruecke + Plugins bleiben per Keep-Regeln unangetastet.
//     Die Mapping-Datei steckt automatisch im AAB (Absturzberichte lesbar).
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';

const MANIFEST = 'android/app/src/main/AndroidManifest.xml';
// Googles offizielle Test-App-ID (zeigt nur Testanzeigen). Echte ID spaeter per GitHub-Secret.
const ADMOB_APP_ID = process.env.ADMOB_APP_ID_ANDROID || 'ca-app-pub-3940256099942544~3347511713';

let xml = fs.readFileSync(MANIFEST, 'utf8');
const before = xml;

function insertOnce(key, marker, snippet, where) {
  if (xml.includes(key)) return; // schon drin
  const i = xml.indexOf(marker);
  if (i < 0) throw new Error('Marker nicht gefunden: ' + marker);
  xml = where === 'before' ? xml.slice(0, i) + snippet + xml.slice(i) : xml.slice(0, i + marker.length) + snippet + xml.slice(i + marker.length);
}

// 1. Berechtigungen
insertOnce('android.permission.RECORD_AUDIO', '<uses-permission android:name="android.permission.INTERNET" />', `
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />`, 'after');

// 2. AdMob-App-ID
insertOnce('com.google.android.gms.ads.APPLICATION_ID', '</application>', `
        <meta-data
            android:name="com.google.android.gms.ads.APPLICATION_ID"
            android:value="${ADMOB_APP_ID}" />
    `, 'before');

// 3. Deep-Link fuer den Login-Ruecksprung
insertOnce('android:scheme="jazzflow"', '        </activity>', `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="jazzflow" android:host="auth" />
            </intent-filter>
`, 'before');

// 3b. Import-Links (Fixphase 4) im selben Filter wie der Login-Ruecksprung
insertOnce('android:host="import"', '<data android:scheme="jazzflow" android:host="auth" />', `
                <data android:scheme="jazzflow" android:host="import" />`, 'after');

// 3c. https-App-Link nur fuer die Import-Seite (autoVerify: Android prueft assetlinks.json)
insertOnce('android:pathPrefix="/daily-session/sessions"', '        </activity>', `
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="jazz-flow.base44.app" android:pathPrefix="/daily-session/sessions" />
            </intent-filter>
`, 'before');

// 4. Exakte Wecker-Berechtigung des Benachrichtigungs-Plugins entfernen
if (!xml.includes('xmlns:tools=')) {
  xml = xml.replace('<manifest xmlns:android="http://schemas.android.com/apk/res/android"',
    '<manifest xmlns:android="http://schemas.android.com/apk/res/android"\n    xmlns:tools="http://schemas.android.com/tools"');
}
insertOnce('android.permission.SCHEDULE_EXACT_ALARM', '<uses-permission android:name="android.permission.INTERNET" />', `
    <uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM" tools:node="remove" />`, 'after');

// 5. Teilen-Ziel (nur HTML – so exportiert iReal Pro; kein text/plain, sonst
//    taucht JazzFlow bei jedem geteilten Link auf)
insertOnce('android.intent.action.SEND', '        </activity>', `
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/html" />
            </intent-filter>
`, 'before');

if (xml === before) console.log('AndroidManifest: bereits angepasst');
fs.writeFileSync(MANIFEST, xml);

for (const must of ['RECORD_AUDIO', 'com.google.android.gms.ads.APPLICATION_ID', 'android:scheme="jazzflow"', 'android:host="import"', 'android:pathPrefix="/daily-session/sessions"', 'xmlns:tools=', 'SCHEDULE_EXACT_ALARM" tools:node="remove"', 'android.intent.action.SEND']) {
  if (!xml.includes(must)) throw new Error('Patch fehlgeschlagen: ' + must);
}

// 5b. Java-Dateien: eigenes Plugin + MainActivity, die es anmeldet
const JAVA_DIR = 'android/app/src/main/java/com/sebastianarz/jazzflow';
if (!fs.existsSync(path.join(JAVA_DIR, 'MainActivity.java'))) throw new Error('MainActivity.java nicht gefunden in ' + JAVA_DIR);
for (const f of ['ShareTargetPlugin.java', 'MainActivity.java']) {
  fs.copyFileSync(path.join('native/android', f), path.join(JAVA_DIR, f));
}
console.log('Teilen-Ziel: ShareTargetPlugin + MainActivity kopiert');
console.log('AndroidManifest angepasst (Mikrofon, AdMob ' + (process.env.ADMOB_APP_ID_ANDROID ? 'eigene ID' : 'Test-ID') + ', jazzflow://auth + import, App-Link, ohne exakte Wecker)');

// 6. R8 (Verkleinern + Verschleiern) fuer den Release-Build
const GRADLE = 'android/app/build.gradle';
let gradle = fs.readFileSync(GRADLE, 'utf8');
if (!gradle.includes('minifyEnabled true')) {
  const re = /minifyEnabled false\s*\n(\s*)proguardFiles getDefaultProguardFile\('proguard-android(?:-optimize)?\.txt'\), 'proguard-rules\.pro'/;
  if (!re.test(gradle)) throw new Error('build.gradle: release-Block (minifyEnabled false) nicht gefunden');
  gradle = gradle.replace(re, (m, ind) => `minifyEnabled true\n${ind}proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'`);
  fs.writeFileSync(GRADLE, gradle);
}
if (!gradle.includes('minifyEnabled true')) throw new Error('Patch fehlgeschlagen: minifyEnabled true');

const RULES = 'android/app/proguard-rules.pro';
let rules = fs.existsSync(RULES) ? fs.readFileSync(RULES, 'utf8') : '';
if (!rules.includes('JazzFlow-R8')) {
  rules += `
# ---- JazzFlow-R8 (patch-android.mjs) ----
# Zeilennummern fuer lesbare Absturzberichte behalten
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod
-renamesourcefileattribute SourceFile
# Capacitor-Bruecke (Web <-> nativ, per Reflection/JavascriptInterface)
-keep class com.getcapacitor.** { *; }
-keepclassmembers class * { @android.webkit.JavascriptInterface <methods>; }
# Alle Plugins (Capacitor-Kern, Community, eigenes ShareTargetPlugin)
-keep @com.getcapacitor.annotation.CapacitorPlugin public class * { *; }
-keep public class * extends com.getcapacitor.Plugin { *; }
-keep class com.capacitorjs.plugins.** { *; }
-keep class com.getcapacitor.community.** { *; }
-keep class com.sebastianarz.jazzflow.** { *; }
# Cordova-Kompatibilitaet von Capacitor
-keep class org.apache.cordova.** { *; }
-dontwarn org.apache.cordova.**
`;
  fs.writeFileSync(RULES, rules);
}
console.log('R8: Release-Build verkleinert + verschleiert (Keep-Regeln fuer Capacitor/Plugins)');
