import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

import '../../core/config.dart';
import '../../core/driver_api.dart';

class DriverPush {
  DriverPush(this.api, this.onUpdate);
  final DriverApi api;
  final void Function() onUpdate;
  final List<StreamSubscription<dynamic>> _subscriptions = [];
  String? _deviceId;
  bool _disposed = false;
  Future<void>? _tokenRegistration;

  static Future<void> initialize() async {
    if (!AppConfig.pushConfigured) return;
    await Firebase.initializeApp(
      options: const FirebaseOptions(
        apiKey: AppConfig.firebaseApiKey,
        appId: AppConfig.firebaseAppId,
        messagingSenderId: AppConfig.firebaseSenderId,
        projectId: AppConfig.firebaseProjectId,
      ),
    );
  }

  Future<bool> start({bool requestPermission = false}) async {
    if (_disposed || Firebase.apps.isEmpty) return false;
    final messaging = FirebaseMessaging.instance;
    final settings = requestPermission
        ? await messaging.requestPermission()
        : await messaging.getNotificationSettings();
    if (_disposed ||
        !{
          AuthorizationStatus.authorized,
          AuthorizationStatus.provisional,
        }.contains(settings.authorizationStatus)) {
      return false;
    }
    if (_subscriptions.isEmpty) {
      _subscriptions.addAll([
        FirebaseMessaging.onMessage.listen((_) => onUpdate()),
        FirebaseMessaging.onMessageOpenedApp.listen((_) => onUpdate()),
        messaging.onTokenRefresh.listen(
          (token) => unawaited(_registerSafely(token)),
        ),
      ]);
      if (await messaging.getInitialMessage() != null && !_disposed) onUpdate();
    }
    final token = await messaging.getToken();
    if (token != null && !_disposed) await _register(token);
    return _deviceId != null;
  }

  Future<void> _registerSafely(String token) async {
    try {
      await _register(token);
    } catch (_) {
      if (!_disposed) onUpdate();
    }
  }

  Future<void> _register(String token) async {
    await _tokenRegistration;
    if (_disposed) return;
    final operation = _saveToken(token);
    _tokenRegistration = operation;
    try {
      await operation;
    } finally {
      if (_tokenRegistration == operation) _tokenRegistration = null;
    }
  }

  Future<void> _saveToken(String token) async {
    final value = await api.call(
      'POST',
      'devices',
      body: {'token': token, 'platform': 'android'},
    );
    final previousId = _deviceId;
    _deviceId = (value as Map)['id'] as String;
    if (previousId != null && previousId != _deviceId) {
      await api.call('DELETE', 'devices/$previousId');
    }
  }

  Future<void> disable() async {
    await stop();
    try {
      await _tokenRegistration;
    } catch (_) {
      // The registration may already have failed.
    }
    try {
      if (_deviceId case final id?) await api.call('DELETE', 'devices/$id');
    } finally {
      if (Firebase.apps.isNotEmpty) {
        await FirebaseMessaging.instance.deleteToken();
      }
      _deviceId = null;
    }
  }

  Future<void> stop() async {
    _disposed = true;
    final subscriptions = List.of(_subscriptions);
    _subscriptions.clear();
    for (final subscription in subscriptions) {
      await subscription.cancel();
    }
  }
}
