package com.gcbarber.kasir;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/**
 * Penerima kiriman FCM (prioritas tinggi, data-only). Kiriman ini hanya "pembangun": isi chat diambil dan
 * dibunyikan oleh QrisForegroundService (jalur yang sama dengan realtime, jadi tidak dobel).
 */
public class GcFcmService extends FirebaseMessagingService {
    @Override
    public void onNewToken(String token) {
        super.onNewToken(token);
        GcFcm.kirim(getApplicationContext(), token);
    }

    @Override
    public void onMessageReceived(RemoteMessage message) {
        super.onMessageReceived(message);
        QrisForegroundService.mulaiDariFcm(getApplicationContext());
    }
}
