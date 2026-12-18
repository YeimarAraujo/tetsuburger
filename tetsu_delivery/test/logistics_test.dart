import 'package:delivery/features/deliveries/dispatch_ui.dart';
import 'dart:async';
import 'package:delivery/core/driver_api.dart';
import 'package:delivery/features/deliveries/delivery.dart';
import 'package:delivery/features/location/location_sharing.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';

class _Auth implements GoTrueClient {
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Api extends DriverApi {
  _Api() : super(http.Client(), _Auth(), 'https://test.invalid');
  final receipts = <Object?>[];
  @override
  Future<dynamic> call(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) async {
    if (path == 'received') {
      receipts.add(body?['ids']);
      return {};
    }
    return <String, dynamic>{
      'driver': {'name': 'Luis', 'available': true, 'tracking': true},
      'assigned': [
        for (final n in [1, 2, 3])
          <String, dynamic>{
            'id': 'id$n',
            'order_number': n,
            'status': 'ASSIGNED',
            if (n != 1) 'received_at': '2026-12-17',
            if (n == 3) 'accepted_at': '2026-12-17',
          },
      ],
      'offers': [],
    };
  }
}

class _NoGps extends GeolocatorPlatform {
  @override
  Future<bool> isLocationServiceEnabled() async => true;
  @override
  Future<LocationPermission> checkPermission() async =>
      LocationPermission.deniedForever;
}

class _Live extends _NoGps {
  final fixes = StreamController<Position>();
  int starts = 0;
  @override
  Future<LocationPermission> checkPermission() async =>
      LocationPermission.whileInUse;
  @override
  Stream<Position> getPositionStream({LocationSettings? locationSettings}) {
    starts++;
    return fixes.stream;
  }
}

void main() {
  test('Normaliza contactos locales sin aceptar teléfonos incompletos', () {
    expect(testPhone('+57 300 123 4567'), '573001234567');
    expect(testPhone('3001234567'), '573001234567');
    expect(testPhone('123'), isNull);
  });
  test('Turno sin pedidos inicia un solo GPS y lo cancela al salir', () async {
    final previous = GeolocatorPlatform.instance;
    final live = _Live();
    GeolocatorPlatform.instance = live;
    final gps = LocationSharing(_Api());
    try {
      gps.reconcile(null, available: true);
      gps.reconcile(null, available: true);
      await Future<void>.delayed(Duration.zero);
      expect(live.starts, 1);
      expect(live.fixes.hasListener, isTrue);
      gps.reconcile(null);
      await Future<void>.delayed(Duration.zero);
      expect(live.fixes.hasListener, isFalse);
    } finally {
      gps.dispose();
      GeolocatorPlatform.instance = previous;
      await live.fixes.close();
    }
  });
  test('Solo confirma la recepción de asignaciones nuevas', () async {
    final api = _Api();
    final data = await api.dashboard();
    expect(data.driver.tracking, isTrue);
    expect(data.assigned.length, 3);
    expect(data.assigned.last.accepted, isTrue);
    expect(data.assigned.first.accepted, isFalse);
    expect(api.receipts, [
      ['id1'],
    ]);
  });
  test(
    'Un registro histórico no expone el contacto y mantiene la duración',
    () {
      final job = Delivery.fromJson({
        'id': 'a',
        'order_number': 5,
        'status': 'COMPLETED',
        'duration_seconds': 218,
        'contact': {'tel': 'tel:+573001234567'},
      });
      expect(job.contact, isNull);
      expect(job.seconds, 218);
    },
  );
  test('Con permiso denegado no inicia el GPS', () async {
    final original = GeolocatorPlatform.instance;
    GeolocatorPlatform.instance = _NoGps();
    final gps = LocationSharing(_Api());
    try {
      await gps.start(null);
      expect(gps.sharing, isFalse);
      expect(gps.status, contains('ajustes'));
    } finally {
      gps.dispose();
      GeolocatorPlatform.instance = original;
    }
  });
}
