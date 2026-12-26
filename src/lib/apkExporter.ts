import JSZip from 'jszip';

export interface ApkExportConfig {
  appName: string;
  packageId: string;
  versionName: string;
  versionCode: number;
  appUrl: string;
}

function sanitizePackageId(id: string): string {
  const cleaned = id.toLowerCase().replace(/[^a-z0-9.]/g, '');
  return cleaned.includes('.') ? cleaned : 'com.baccalens.analyzer';
}

function sanitizeUrl(url: string): string {
  try {
    const u = new URL(url);
    return u.origin;
  } catch {
    return 'https://example.com';
  }
}

/**
 * Builds a real, ready-to-compile Android APK project kit (.zip) as a Blob
 * containing Capacitor, TWA (Bubblewrap), build scripts, and Vietnamese instructions.
 */
export async function buildAndroidApkKitBlob(
  config: ApkExportConfig
): Promise<{ blob: Blob; fileName: string }> {
  const zip = new JSZip();
  const appId = sanitizePackageId(config.packageId);
  const originUrl = sanitizeUrl(config.appUrl);
  const host = originUrl.replace(/^https?:\/\//, '');

  const capacitorConfig = {
    appId,
    appName: config.appName.trim() || 'BaccaLens',
    webDir: 'dist',
    server: {
      url: originUrl,
      cleartext: false,
    },
    android: {
      allowMixedContent: false,
      captureInput: true,
      backgroundColor: '#0B0F14',
    },
  };

  const twaManifest = {
    packageId: appId,
    host,
    name: config.appName.trim() || 'BaccaLens',
    launcherName: 'BaccaLens',
    display: 'standalone',
    themeColor: '#0B0F14',
    navigationColor: '#0B0F14',
    navigationColorDark: '#0B0F14',
    navigationDividerColor: '#1E2631',
    backgroundColor: '#0B0F14',
    enableNotifications: false,
    startUrl: '/',
    iconUrl: `${originUrl}/pwa-512x512.png`,
    maskableIconUrl: `${originUrl}/pwa-maskable-512x512.png`,
    splashScreenFadeOutDuration: 300,
    signingKey: {
      path: './android.keystore',
      alias: 'baccalens',
    },
    appVersionName: config.versionName || '1.0.0',
    appVersionCode: Math.max(1, Math.floor(config.versionCode || 1)),
    orientation: 'portrait',
    generatorApp: 'baccalens-apk-kit',
  };

  const kitPackageJson = {
    name: 'baccalens-android-shell',
    private: true,
    version: config.versionName || '1.0.0',
    scripts: {
      'init:android': 'npx cap add android',
      'sync:android': 'npx cap sync android',
      'build:apk:debug': 'cd android && ./gradlew assembleDebug',
      'open:studio': 'npx cap open android',
    },
    dependencies: {
      '@capacitor/android': '^7.0.0',
      '@capacitor/core': '^7.0.0',
    },
    devDependencies: {
      '@capacitor/cli': '^7.0.0',
    },
  };

  const buildScript = `#!/usr/bin/env bash
set -euo pipefail

echo "=== BaccaLens Android APK Builder ==="
echo "1. Cài đặt Capacitor..."
npm install

if [ ! -d "android" ]; then
  echo "2. Khởi tạo dự án Android..."
  npx cap add android
fi

echo "3. Đồng bộ cấu hình tới Android..."
npx cap sync android

echo "4. Biên dịch APK (debug)..."
cd android
chmod +x ./gradlew
./gradlew assembleDebug

echo ""
echo "HOÀN TẤT! File APK nằm tại:"
echo "  android/app/build/outputs/apk/debug/app-debug.apk"
`;

  const readmeVi = `# Hướng dẫn xuất file APK cho ${config.appName}

Lưu ý: Trình duyệt web không thể tự biên dịch trực tiếp file nhị phân \`.apk\`. Gói này chứa toàn bộ cấu hình chuẩn để bạn xuất ra file **APK cài được ngay trên Android** theo 2 cách dễ nhất:

---

## Cách 1: Xuất APK không cần cài code (PWABuilder — Khuyên dùng)

1. Mở trang https://www.pwabuilder.com trên máy tính.
2. Dán đường dẫn ứng dụng: \`${originUrl}\`
3. Nhấn **Start** → chờ kiểm tra Manifest & Service Worker (đã tích hợp sẵn).
4. Chọn **Package for Stores** → **Android** → **Generate Package**.
5. Tải file \`.zip\` về, giải nén và lấy file **\`.apk\`** chép vào điện thoại Android để cài đặt (bật "Cài đặt ứng dụng không rõ nguồn gốc" nếu máy hỏi).

---

## Cách 2: Biên dịch APK bằng Capacitor (Toàn quyền tuỳ biến)

Yêu cầu: Đã cài **Node.js 18+**, **Java JDK 17+**, và **Android Studio / Android SDK**.

\`\`\`bash
# Trong thư mục vừa giải nén:
chmod +x build-apk.sh
./build-apk.sh
\`\`\`

Hoặc mở trực tiếp trong Android Studio:
\`\`\`bash
npm install
npx cap add android
npx cap sync android
npx cap open android
\`\`\`
Trong Android Studio chọn **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

---

## Quyền Android cần thêm (theo dõi trực tiếp màn hình & chạy nổi)

Trong file \`android/app/src/main/AndroidManifest.xml\`, đảm bảo có các dòng:
\`\`\`xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
\`\`\`

## Thông tin cấu hình đã điền sẵn
- **Tên ứng dụng:** ${config.appName}
- **Package ID:** ${appId}
- **Phiên bản:** ${config.versionName} (code ${config.versionCode})
- **URL ứng dụng:** ${originUrl}
`;

  const androidManifestSnippet = `<?xml version="1.0" encoding="utf-8"?>
<!-- Chép các quyền này vào android/app/src/main/AndroidManifest.xml -->
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="${appId}">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
</manifest>
`;

  const overlayGuideVi = `# Bật chế độ chạy đè lên ứng dụng game (Overlay) trên Android

## 1. Dùng ngay trên Chrome/Edge (Không cần cài APK)
- Nhấn nút **Chạy nổi** trên thanh báo nhanh %.
- Trong khung HUD nổi, nhấn **Tách cửa sổ nổi đè lên game (PiP)**.
- Cửa sổ dự đoán % (B / P / T + mẫu cầu) sẽ nổi luôn trên cùng khi bạn chuyển sang cửa sổ game.

## 2. Quyền chạy đè native trong file APK Android (\`SYSTEM_ALERT_WINDOW\`)
File \`AndroidManifest-permissions.xml\` trong gói này đã thêm sẵn quyền:
\`\`\`xml
<uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
<uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
\`\`\`
Sau khi biên dịch APK bằng Android Studio:
1. Vào **Cài đặt → Ứng dụng → ${config.appName} → Hiển thị trên ứng dụng khác** và bật **Cho phép**.
2. Có thể kết hợp **Chia đôi màn hình (Split-Screen)** hoặc **Cửa sổ nổi (Pop-up view)** có sẵn trên Samsung/Xiaomi/OPPO để vừa chơi game vừa theo dõi % dự đoán trực tiếp.
`;

  const githubWorkflow = `name: Build Android APK

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build-apk:
    runs-on: ubuntu-latest
    steps:
      - name: Checkout source
        uses: actions/checkout@v4

      - name: Setup Node.js 20
        uses: actions/setup-node@v4
        with:
          node-version: '20'

      - name: Setup Java 17
        uses: actions/setup-java@v4
        with:
          distribution: 'temurin'
          java-version: '17'

      - name: Setup Android SDK
        uses: android-actions/setup-android@v3

      - name: Install Capacitor dependencies
        run: npm install

      - name: Generate Android project and sync
        run: |
          if [ ! -d "android" ]; then npx cap add android; fi
          npx cap sync android

      - name: Build Debug APK
        working-directory: android
        run: |
          chmod +x ./gradlew
          ./gradlew assembleDebug

      - name: Upload APK artifact
        uses: actions/upload-artifact@v4
        with:
          name: ${appId.replace(/\./g, '-')}-debug-apk
          path: android/app/build/outputs/apk/debug/app-debug.apk
`;

  zip.file('capacitor.config.json', JSON.stringify(capacitorConfig, null, 2));
  zip.file('twa-manifest.json', JSON.stringify(twaManifest, null, 2));
  zip.file('package.json', JSON.stringify(kitPackageJson, null, 2));
  zip.file('build-apk.sh', buildScript);
  zip.file('.github/workflows/build-apk.yml', githubWorkflow);
  zip.file('AndroidManifest-permissions.xml', androidManifestSnippet);
  zip.file('OverlayGuide_VI.md', overlayGuideVi);
  zip.file('README_VI.md', readmeVi);

  const blob = await zip.generateAsync({ type: 'blob' });
  const safeVersion = (config.versionName || '1.0.0').replace(/[^a-zA-Z0-9._-]/g, '');
  return {
    blob,
    fileName: `${appId.replace(/\./g, '-')}-v${safeVersion}-apk-kit.zip`,
  };
}

/**
 * Generates and downloads the Android APK project kit (.zip) locally.
 */
export async function downloadAndroidApkKit(config: ApkExportConfig): Promise<void> {
  const { blob, fileName } = await buildAndroidApkKitBlob(config);
  const downloadUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = downloadUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(downloadUrl), 1500);
}
