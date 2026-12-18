// Dijalankan otomatis oleh GitHub Actions SETELAH "npx cap add android".
// Menempelkan plugin pembaca notifikasi ke proyek Android hasil Capacitor.
import fs from 'node:fs';
import path from 'node:path';

const cfg = JSON.parse(fs.readFileSync('capacitor.config.json', 'utf8'));
const pkgDir = path.join('android/app/src/main/java', ...cfg.appId.split('.'));
if (!fs.existsSync(pkgDir)) throw new Error('Folder Java tidak ditemukan: ' + pkgDir);

// 1) Salin file Java (plugin, service, MainActivity)
for (const f of fs.readdirSync('android-overlay')) {
  let src = fs.readFileSync(path.join('android-overlay', f), 'utf8');
  src = src.replace(/^package .*;/m, `package ${cfg.appId};`);
  fs.writeFileSync(path.join(pkgDir, f), src);
  console.log('Salin', f);
}

// 2) Daftarkan service di AndroidManifest.xml
const manifestPath = 'android/app/src/main/AndroidManifest.xml';
let mf = fs.readFileSync(manifestPath, 'utf8');
if (!mf.includes('QrisNotificationService')) {
  const svc = `
        <service
            android:name=".QrisNotificationService"
            android:label="GC Barber QRIS"
            android:exported="true"
            android:permission="android.permission.BIND_NOTIFICATION_LISTENER_SERVICE">
            <intent-filter>
                <action android:name="android.service.notification.NotificationListenerService" />
            </intent-filter>
        </service>
`;
  mf = mf.replace('</application>', svc + '    </application>');
  fs.writeFileSync(manifestPath, mf);
  console.log('Manifest diperbarui');
}

// 2b) Izin untuk membangunkan layar & menampilkan notifikasi layar penuh
{
  let m = fs.readFileSync(manifestPath, 'utf8');
  const izin = [
    'android.permission.WAKE_LOCK',
    'android.permission.USE_FULL_SCREEN_INTENT',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.ACCESS_NETWORK_STATE',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_SPECIAL_USE',
    'android.permission.SYSTEM_ALERT_WINDOW',
    'android.permission.RECEIVE_BOOT_COMPLETED',
    'android.permission.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS',
  ];
  const baru = izin.filter((i) => !m.includes(i));
  if (baru.length) {
    const baris = baru.map((i) => `    <uses-permission android:name="${i}" />\n`).join('');
    m = m.replace('<application', baris + '    <application');
    fs.writeFileSync(manifestPath, m);
    console.log('Izin ditambahkan:', baru.join(', '));
  }
}

// 3) Tanda tangan tetap (supaya APK baru bisa menimpa APK lama tanpa uninstall)
const gradlePath = 'android/app/build.gradle';
let gr = fs.readFileSync(gradlePath, 'utf8');
if (!gr.includes('android-signing')) {
  gr = gr.replace(/android\s*\{/, `android {
    signingConfigs {
        debug {
            storeFile file('../../android-signing/debug.keystore')
            storePassword 'android'
            keyAlias 'androiddebugkey'
            keyPassword 'android'
        }
    }`);
  fs.writeFileSync(gradlePath, gr);
  console.log('build.gradle diperbarui');
}

// 4) Foreground Service (notifikasi permanen) + pemulai saat HP menyala + akses mesin TTS
{
  let m = fs.readFileSync(manifestPath, 'utf8');
  if (!m.includes('QrisForegroundService')) {
    const komponen = `
        <service
            android:name=".QrisForegroundService"
            android:exported="false"
            android:foregroundServiceType="specialUse"
            android:stopWithTask="false">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Mendengarkan pembayaran QRIS masuk dan membacakannya" />
        </service>

        <receiver android:name=".BootReceiver" android:exported="true">
            <intent-filter>
                <action android:name="android.intent.action.BOOT_COMPLETED" />
                <action android:name="android.intent.action.QUICKBOOT_POWERON" />
                <action android:name="android.intent.action.MY_PACKAGE_REPLACED" />
            </intent-filter>
        </receiver>
`;
    m = m.replace('</application>', komponen + '    </application>');
    fs.writeFileSync(manifestPath, m);
    console.log('Foreground service didaftarkan');
  }
  m = fs.readFileSync(manifestPath, 'utf8');
  if (!m.includes('TTS_SERVICE')) {
    const q = `    <queries>
        <intent>
            <action android:name="android.intent.action.TTS_SERVICE" />
        </intent>
    </queries>
`;
    m = m.replace('<application', q + '    <application');
    fs.writeFileSync(manifestPath, m);
    console.log('queries TTS ditambahkan');
  }
}

// 5) OkHttp (WebSocket Supabase Realtime di service)
{
  let g = fs.readFileSync(gradlePath, 'utf8');
  if (!g.includes('okhttp')) {
    g = g.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'com.squareup.okhttp3:okhttp:4.12.0'");
    fs.writeFileSync(gradlePath, g);
    console.log('okhttp ditambahkan');
  }
}

// 6) Ikon aplikasi = logo GC Barbershop (menggantikan ikon bawaan Capacitor) + layar pembuka hitam
{
  const srcRes = 'android-icons/res', dstRes = 'android/app/src/main/res';
  if (fs.existsSync(srcRes)) {
    // hapus ikon bawaan (png/webp/xml) supaya tidak bentrok nama
    for (const d of fs.readdirSync(dstRes)) {
      if (!d.startsWith('mipmap')) continue;
      for (const f of fs.readdirSync(path.join(dstRes, d))) {
        if (f.startsWith('ic_launcher')) fs.rmSync(path.join(dstRes, d, f));
      }
    }
    fs.cpSync(srcRes, dstRes, { recursive: true, force: true });
    const stylesPath = path.join(dstRes, 'values/styles.xml');
    if (fs.existsSync(stylesPath)) {
      const st = fs.readFileSync(stylesPath, 'utf8');
      if (st.includes('@drawable/splash')) fs.writeFileSync(stylesPath, st.replaceAll('@drawable/splash', '@color/gc_splash_bg'));
    }
    console.log('Ikon aplikasi & layar pembuka diganti dengan logo GC Barbershop');
  }
}

// 7) Firebase Cloud Messaging (FCM): pembangun HP saat chat masuk
{
  const gsSrc = 'google-services.json';
  if (!fs.existsSync(gsSrc)) {
    console.log('PERINGATAN: google-services.json tidak ada di folder utama repo -> FCM tidak aktif (APK tetap jalan).');
  } else {
    const gs = JSON.parse(fs.readFileSync(gsSrc, 'utf8'));
    const paket = (gs.client || []).map((c) => c.client_info?.android_client_info?.package_name);
    if (!paket.includes(cfg.appId)) {
      throw new Error(
        `google-services.json tidak punya aplikasi Android "${cfg.appId}" (isinya: ${paket.join(', ') || 'kosong'}). ` +
        'Tambahkan aplikasi Android dengan package name persis itu di Firebase, unduh ulang google-services.json.');
    }
    fs.copyFileSync(gsSrc, 'android/app/google-services.json');
    console.log('google-services.json disalin');
  }

  // library FCM
  let g = fs.readFileSync(gradlePath, 'utf8');
  if (!g.includes('firebase-messaging')) {
    g = g.replace(/dependencies\s*\{/, "dependencies {\n    implementation 'com.google.firebase:firebase-messaging:24.1.0'");
    console.log('firebase-messaging ditambahkan');
  }
  // plugin google-services (template Capacitor biasanya sudah punya; ini cadangan)
  if (!g.includes('com.google.gms.google-services')) {
    g += `\ntry {\n    def servicesJSON = file('google-services.json')\n    if (servicesJSON.text) {\n        apply plugin: 'com.google.gms.google-services'\n    }\n} catch(Exception e) {\n    logger.info("google-services.json tidak ditemukan")\n}\n`;
  }
  fs.writeFileSync(gradlePath, g);
  const rootGradle = 'android/build.gradle';
  let rg = fs.readFileSync(rootGradle, 'utf8');
  if (!rg.includes('com.google.gms:google-services')) {
    rg = rg.replace(/dependencies\s*\{/, "dependencies {\n        classpath 'com.google.gms:google-services:4.4.2'");
    fs.writeFileSync(rootGradle, rg);
    console.log('classpath google-services ditambahkan');
  }

  // service penerima FCM di manifest
  let m = fs.readFileSync(manifestPath, 'utf8');
  if (!m.includes('GcFcmService')) {
    const svc = `
        <service android:name=".GcFcmService" android:exported="false">
            <intent-filter>
                <action android:name="com.google.firebase.MESSAGING_EVENT" />
            </intent-filter>
        </service>
`;
    m = m.replace('</application>', svc + '    </application>');
    fs.writeFileSync(manifestPath, m);
    console.log('GcFcmService didaftarkan');
  }
}
