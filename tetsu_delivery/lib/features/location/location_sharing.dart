import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';

import '../../core/driver_api.dart';
import '../deliveries/delivery.dart';

class LocationSharing extends ChangeNotifier {
  LocationSharing(this.api);
  final DriverApi api;

  StreamSubscription<Position>? _subscription;
  Delivery? _delivery;
  DateTime? lastSent;
  Position? position;
  String status = 'Ubicación sin compartir';
  bool _sending = false;
  bool _disposed = false;
  int _generation = 0;

  bool get sharing => _subscription != null;

  Future<void> start(Delivery delivery) async {
    await stop();
    final generation = _generation;
    if (!await Geolocator.isLocationServiceEnabled()) {
      return _update('Activa la ubicación en el dispositivo.');
    }
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    if (_disposed || generation != _generation) return;
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever ||
        permission == LocationPermission.unableToDetermine) {
      return _update(
        'Permite el acceso a tu ubicación en los ajustes del teléfono.',
      );
    }
    _delivery = delivery;
    _subscription =
        Geolocator.getPositionStream(
          locationSettings: defaultTargetPlatform == TargetPlatform.iOS
              ? AppleSettings(
                  accuracy: LocationAccuracy.high,
                  activityType: ActivityType.automotiveNavigation,
                  distanceFilter: 10,
                  allowBackgroundLocationUpdates: false,
                  showBackgroundLocationIndicator: false,
                )
              : AndroidSettings(
                  accuracy: LocationAccuracy.high,
                  intervalDuration: const Duration(seconds: 7),
                  foregroundNotificationConfig:
                      const ForegroundNotificationConfig(
                        notificationTitle: 'Tetsu Delivery',
                        notificationText:
                            'Compartiendo ubicación durante la entrega activa',
                        notificationChannelName: 'Ubicación de entrega',
                        enableWakeLock: false,
                      ),
                ),
        ).listen(
          (position) => unawaited(_send(position)),
          onError: (Object _) {
            unawaited(stop('Ubicación no disponible.'));
          },
        );
    _update('Esperando la confirmación del GPS…');
  }

  void reconcile(Delivery? active) {
    if (_delivery != null &&
        (_delivery!.id != active?.id ||
            _delivery!.version != active?.version ||
            active?.onTheWay != true)) {
      unawaited(stop());
    }
  }

  Future<void> _send(Position fix) async {
    final delivery = _delivery;
    final generation = _generation;
    if (delivery == null || _sending || fix.accuracy > 100) return;
    position = fix;
    final interval = Duration(seconds: fix.speed > 1 ? 7 : 25);
    if (lastSent != null && DateTime.now().difference(lastSent!) < interval) {
      return;
    }
    _sending = true;
    try {
      await api.call(
        'POST',
        'deliveries/${delivery.id}/location',
        body: {
          'version': delivery.version,
          'latitude': fix.latitude,
          'longitude': fix.longitude,
          'accuracy': fix.accuracy,
          'capturedAt': fix.timestamp.toUtc().toIso8601String(),
          if (fix.heading >= 0 && fix.heading < 360) 'heading': fix.heading,
          if (fix.speed >= 0) 'speed': fix.speed,
        },
      );
      if (generation != _generation) return;
      lastSent = DateTime.now();
      _update('Ubicación compartida');
    } on DriverFailure catch (error) {
      if (generation != _generation) return;
      if (error.status == 409 || error.status == 404 || error.unauthorized) {
        await stop('Ubicación detenida. Actualiza el pedido.');
      } else {
        _update('Ubicación pendiente de confirmar');
      }
    } finally {
      _sending = false;
    }
  }

  Future<void> stop([String message = 'Ubicación sin compartir']) async {
    _generation++;
    _delivery = null;
    position = null;
    lastSent = null;
    final subscription = _subscription;
    _subscription = null;
    await subscription?.cancel();
    _update(message);
  }

  void _update(String message) {
    if (_disposed) return;
    status = message;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    unawaited(stop());
    super.dispose();
  }
}
