// Jembatan ke plugin Android "QrisListener" (hanya aktif di APK).
import { registerPlugin, Capacitor } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
export const QrisListener = registerPlugin('QrisListener');
