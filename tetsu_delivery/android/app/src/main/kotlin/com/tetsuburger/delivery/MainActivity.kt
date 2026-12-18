package com.tetsuburger.delivery

import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    private var tone: android.media.MediaPlayer? = null
    override fun configureFlutterEngine(engine: io.flutter.embedding.engine.FlutterEngine) {
        super.configureFlutterEngine(engine)
        io.flutter.plugin.common.MethodChannel(engine.dartExecutor.binaryMessenger,"tetsu/alert").setMethodCallHandler { call, result ->
            if (call.method != "ring") { result.notImplemented() }
            else {
                tone?.release()
                tone = android.media.MediaPlayer.create(this, R.raw.tetsu_dispatch)
                tone?.start()
                result.success(null)
            }
        }
    }
    override fun onDestroy(){ tone?.release(); tone=null; super.onDestroy() }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                "delivery_dispatch_v2",
                "Actualizaciones de domicilio",
                NotificationManager.IMPORTANCE_HIGH
            )
            channel.setSound(android.net.Uri.parse("android.resource://$packageName/raw/tetsu_dispatch"), android.media.AudioAttributes.Builder().setUsage(android.media.AudioAttributes.USAGE_NOTIFICATION).build())
            getSystemService(NotificationManager::class.java)
                .createNotificationChannel(channel)
        }
    }
}
