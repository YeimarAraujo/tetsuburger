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

  bool _attempted = false;
  bool starting = false;
  Future<void> start(Delivery? delivery) async {
    if (_disposed || starting || sharing) return;
    _attempted = true;
    starting = true;
    _delivery = delivery;
    final epoch = ++_generation;
    try {
      await _start();
    } catch (_) {
      if (epoch == _generation) _update('GPS no disponible. Reintenta.');
    } finally {
      if (epoch == _generation) {
        starting = false;
        _update(status);
      }
    }
  }

  Future<void> _start() async {
    final generation = _generation;
    if (!await Geolocator.isLocationServiceEnabled()) {
      return _update('Activa la ubicación en el dispositivo.');
    }
    var permission = await Geolocator.checkPermission();
    if (_disposed || generation != _generation) return;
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
    _subscription =
        Geolocator.getPositionStream(
          locationSettings: defaultTargetPlatform == TargetPlatform.iOS
              ? AppleSettings(
                  accuracy: LocationAccuracy.high,
                  activityType: ActivityType.automotiveNavigation,
                  distanceFilter: 0,
                  allowBackgroundLocationUpdates: true,
                  showBackgroundLocationIndicator: true,
                )
              : AndroidSettings(
                  accuracy: LocationAccuracy.high,
                  intervalDuration: const Duration(seconds: 1),
                  foregroundNotificationConfig:
                      const ForegroundNotificationConfig(
                        notificationTitle: 'Tetsu Delivery',
                        notificationText:
                            'Compartiendo ubicación durante tu turno',
                        notificationChannelName: 'Ubicación de entrega',
                        enableWakeLock: true,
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

  void reconcile(Delivery? active, {bool available = false}) {
    if (!available) {
      unawaited(stop());
      return;
    }
    if (!sharing) {
      if (starting) _delivery = active;
      if (!_attempted) unawaited(start(active));
      return;
    }
    if (active?.id != _delivery?.id || active?.version != _delivery?.version) {
      _generation++;
      _delivery = active;
      lastSent = null;
      position = null;
    }
  }

  Future<void> _send(Position fix) async {
    final delivery = _delivery;
    final generation = _generation;
    if (!sharing ||
        _sending ||
        fix.accuracy > 65 ||
        fix.speed > 65 ||
        DateTime.now().difference(fix.timestamp).inSeconds > 45) {
      return;
    }
    final old = position;
    if (old != null && !fix.timestamp.isAfter(old.timestamp)) return;
    final moved =
        old == null ||
        Geolocator.distanceBetween(
              old.latitude,
              old.longitude,
              fix.latitude,
              fix.longitude,
            ) >
            8;
    final interval = Duration(
      milliseconds: delivery == null
          ? 30000
          : fix.speed >= 1 || moved
          ? 900
          : 15000,
    );
    if (lastSent != null && DateTime.now().difference(lastSent!) < interval) {
      return;
    }
    _sending = true;
    try {
      final result = await api.call(
        'POST',
        'deliveries/${delivery?.id ?? "shift"}/location',
        body: {
          'version': delivery?.version ?? 0,
          'latitude': fix.latitude,
          'longitude': fix.longitude,
          'accuracy': fix.accuracy,
          'capturedAt': fix.timestamp.toUtc().toIso8601String(),
          if (fix.heading >= 0 && fix.heading < 360) 'heading': fix.heading,
          if (fix.speed >= 0) 'speed': fix.speed,
        },
      );
      if (generation != _generation) return;
      if (result is Map && result['recorded'] == false) {
        return _update('Esperando una posición precisa');
      }
      position = fix;
      lastSent = DateTime.now();
      _update('Ubicación compartida');
    } on DriverFailure catch (error) {
      if (generation != _generation) return;
      if (error.status == 404 || error.unauthorized) {
        await stop('Ubicación detenida. Actualiza el pedido.');
      } else if (error.status == 409) {
        try {
          final data = await api.dashboard();
          if (generation != _generation) return;
          reconcile(
            data.active,
            available: data.driver.available && data.driver.tracking,
          );
        } catch (_) {
          if (generation == _generation) _update('Reconectando GPS…');
        }
      } else {
        _update('Ubicación pendiente de confirmar');
      }
    } finally {
      _sending = false;
    }
  }

  Future<void> stop([String message = 'Ubicación sin compartir']) async {
    _attempted = false;
    starting = false;
    _generation++;
    _delivery = null;
    position = null;
    lastSent = null;
    final subscription = _subscription;
    _subscription = null;
    await subscription?.cancel();
    if (subscription != null && _generation > 0 && !sharing) {
      unawaited(
        api.call("DELETE", "deliveries/shift/location").catchError((_) {
          return null;
        }),
      );
    }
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
