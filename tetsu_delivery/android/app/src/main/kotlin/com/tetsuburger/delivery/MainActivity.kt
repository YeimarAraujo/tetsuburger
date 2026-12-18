package com.tetsuburger.delivery

import android.app.NotificationChannel
import android.app.NotificationManager
import android.os.Build
import android.os.Bundle
import io.flutter.embedding.android.FlutterActivity

class MainActivity : FlutterActivity() {
    private var permissionReply: io.flutter.plugin.common.MethodChannel.Result? = null

    private fun notificationState(): String {
        val manager = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != android.content.pm.PackageManager.PERMISSION_GRANTED) return "denied"
        if (Build.VERSION.SDK_INT >= 24 && !manager.areNotificationsEnabled()) return "settings"
        if (Build.VERSION.SDK_INT >= 26 && manager.getNotificationChannel("delivery_dispatch_v2")?.importance == NotificationManager.IMPORTANCE_NONE) return "settings"
        return "granted"
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 7419) {
            permissionReply?.success(notificationState())
            permissionReply = null
        }
    }
    private var tone: android.media.MediaPlayer? = null
    override fun configureFlutterEngine(engine: io.flutter.embedding.engine.FlutterEngine) {
        super.configureFlutterEngine(engine)
        io.flutter.plugin.common.MethodChannel(engine.dartExecutor.binaryMessenger,"tetsu/alert").setMethodCallHandler { call, result ->
            if (call.method == "notifications") {
                val state = notificationState()
                if (state == "denied" && call.arguments == true && permissionReply == null && Build.VERSION.SDK_INT >= 33) {
                    permissionReply = result
                    requestPermissions(arrayOf("android.permission.POST_NOTIFICATIONS"), 7419)
                } else result.success(state)
            } else if (call.method != "ring") { result.notImplemented() }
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
