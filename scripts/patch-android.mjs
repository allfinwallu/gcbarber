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
