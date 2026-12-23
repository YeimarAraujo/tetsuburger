import 'dart:async';
import 'dart:io';
import 'package:flutter/services.dart';

import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';

import '../../core/config.dart';
import '../../core/driver_api.dart';

class DriverPush {
  DriverPush(this.api, this.onUpdate);
  String? get deviceId => status == 'registered' ? _deviceId : null;
  String status = 'pending';
  static const channel = MethodChannel('tetsu/alert');
  String local = 'pending';
  bool web = false;
  bool realtime = false;
  bool verified = false;
  Future<bool>? _starting;
  String get mode => deviceId != null
      ? 'ios-native'
      : status == 'registration-error'
      ? 'ios-push-error'
      : local == 'granted'
      ? 'ios-local'
      : 'ios-$local';
  String get labStatus => isIOS ? mode : status;
  bool get isIOS => AppConfig.ios;
  String get hint => web
      ? 'PWA de Apple registrada para tu cuenta. Comprueba la recepción con un ensayo.'
      : !verified
      ? 'No se pudo comprobar la PWA. Revisa tu conexión.'
      : 'Para avisos con la app cerrada, abre la PWA de Reparto y activa los avisos.';
  Future<void> report() async {
    if (!isIOS || _disposed) return;
    try {
      final data = await api.call(
        'POST',
        'devices/ios-status',
        body: {'mode': mode, 'realtime': realtime},
      );
      if (_disposed) return;
      web = data['pwa'] == true;
      verified = true;
    } catch (_) {
      verified = false;
      web = false;
    }
  }

  Future<void> alert(
    String id, {
    bool lab = false,
    bool offer = false,
    bool remote = false,
  }) async {
    if (isIOS && !lab && !verified) {
      try {
        await _starting;
      } catch (_) {
        // A failed remote check must not disable permitted local alerts.
      }
    }
    if (_disposed ||
        (isIOS && (remote || (!lab && web) || local != 'granted'))) {
      return;
    }
    try {
      if (isIOS && local == 'granted' && deviceId == null) {
        if (await channel.invokeMethod<bool>('local', {
              'id': id,
              'lab': lab,
              'offer': offer,
            }) ==
            true) {
          return;
        }
      }
      await channel.invokeMethod<void>('ring');
    } catch (_) {
      await SystemSound.play(SystemSoundType.alert);
    }
  }

  String get description => switch (status) {
    'registered' => 'Dispositivo registrado',
    'missing-config' =>
      'Permiso concedido · Falta configurar Firebase en la APK',
    'denied' => 'Avisos desactivados en Ajustes',
    'local' => 'Avisos locales permitidos · Sin push nativo',
    'ios-pending' => 'Permite avisos locales en el iPhone',
    'ios-check' =>
      'No se pudo consultar el permiso local. Revisa Ajustes > Notificaciones > Tetsu Delivery y vuelve a intentarlo.',
    'registration-error' when isIOS =>
      'Registro remoto de Apple pendiente. Revisa los avisos de la PWA.',
    'registration-error' => 'No se pudo registrar el teléfono',
    _ => 'Permite avisos de nuevos pedidos',
  };
  void Function(String, String, bool)? onLab;
  void dispatch(RemoteMessage m, bool open) {
    final code = m.data['lab'];
    if (code is String) {
      onLab?.call(code, m.data['event_id'] as String, open);
      return;
    }
    onUpdate(m.data['delivery_id'], open);
  }

  final DriverApi api;
  final void Function(String?, bool) onUpdate;
  final List<StreamSubscription<dynamic>> _subscriptions = [];
  String? _deviceId;
  bool _disposed = false;
  Future<void>? _tokenRegistration;

  static Future<void>? _startup;
  static Future<void> initialize() => _startup ??= _initialize();
  static Future<void> _initialize() async {
    if (!AppConfig.pushConfigured) return;
    await Firebase.initializeApp(
      options: FirebaseOptions(
        apiKey: AppConfig.firebaseApiKey,
        appId: AppConfig.firebaseAppId,
        messagingSenderId: AppConfig.firebaseSenderId,
        projectId: AppConfig.firebaseProjectId,
      ),
    );
  }

  Future<bool> start({bool requestPermission = false}) async {
    if (_disposed) return false;
    final active = _starting;
    if (active != null) {
      if (!requestPermission) return active;
      await active;
      if (_disposed) return false;
    }
    final task = _start(requestPermission);
    _starting = task;
    try {
      return await task;
    } finally {
      if (_starting == task) _starting = null;
    }
  }

  Future<bool> _start(bool requestPermission) async {
    try {
      return await _registerChannels(requestPermission);
    } finally {
      await report();
    }
  }

  Future<bool> _registerChannels(bool requestPermission) async {
    status = 'registration-error';
    if (isIOS) {
      try {
        local =
            await channel.invokeMethod<String>(
              'notifications',
              requestPermission,
            ) ??
            'pending';
      } on PlatformException {
        local = 'pending';
        status = 'ios-check';
        return false;
      } on MissingPluginException {
        local = 'pending';
        status = 'ios-check';
        return false;
      }
      if (local != 'granted' || !AppConfig.pushConfigured) {
        status = local == 'granted'
            ? 'local'
            : local == 'denied'
            ? 'denied'
            : 'ios-pending';
        return false;
      }
      if (_deviceId != null && !requestPermission) {
        status = 'registered';
        return true;
      }
    }
    if (Platform.isAndroid) {
      final permission = await const MethodChannel(
        'tetsu/alert',
      ).invokeMethod<String>('notifications', requestPermission);
      if (permission != 'granted') {
        status = requestPermission || permission == 'settings'
            ? 'denied'
            : 'pending';
        return false;
      }
    }
    if (!AppConfig.pushConfigured) {
      status = Platform.isAndroid ? 'missing-config' : 'registration-error';
      return false;
    }
    await initialize();
    if (_disposed || Firebase.apps.isEmpty) return false;
    final messaging = FirebaseMessaging.instance;
    if (isIOS && await messaging.getAPNSToken() == null) return false;
    final settings = requestPermission && !Platform.isAndroid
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
        FirebaseMessaging.onMessage.listen((m) => dispatch(m, false)),
        FirebaseMessaging.onMessageOpenedApp.listen((m) => dispatch(m, true)),
        messaging.onTokenRefresh.listen(
          (token) => unawaited(_registerSafely(token)),
        ),
      ]);
      final token = await messaging.getToken();
      if (token != null && !_disposed) await _register(token);
      final initial = await messaging.getInitialMessage();
      if (initial != null && !_disposed) {
        dispatch(initial, true);
      }
      return deviceId != null;
    }
    final token = await messaging.getToken();
    if (token != null && !_disposed) await _register(token);
    return _deviceId != null;
  }

  Future<void> _registerSafely(String token) async {
    try {
      await _register(token);
    } catch (_) {
      if (!_disposed) onUpdate(null, false);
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
      body: {'token': token, 'platform': isIOS ? 'ios' : 'android'},
    );
    final previousId = _deviceId;
    _deviceId = (value as Map)['id'] as String;
    status = 'registered';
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
