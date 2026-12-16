import 'dart:async';
import 'package:delivery/core/driver_api.dart';
import 'package:delivery/features/dashboard/dashboard.dart';
import 'package:delivery/features/deliveries/delivery.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

class _Api implements DriverApi {
  final first = Completer<DashboardData>();
  int attempts = 0;

  @override
  Future<DashboardData> dashboard() async {
    if (++attempts == 1) return first.future;
    return const DashboardData(
      driver: Driver(name: 'Prueba', available: true, dispatchEnabled: true),
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  for (final timeout in [true, false]) {
    testWidgets(
      timeout
          ? 'La espera termina y permite recuperar el turno'
          : 'Un error de acceso se muestra sin reintentos ocultos',
      (tester) async {
        FlutterSecureStorage.setMockInitialValues({});
        final api = _Api();
        await tester.pumpWidget(
          ProviderScope(
            overrides: [driverApiProvider.overrideWithValue(api)],
            child: const MaterialApp(home: DriverDashboard(userId: 'test')),
          ),
        );
        await tester.pump();
        expect(find.text('Consultando tu turno…'), findsOneWidget);
        if (timeout) {
          await tester.pump(const Duration(seconds: 18));
        } else {
          api.first.completeError(
            const DriverFailure('Acceso denegado', status: 403),
          );
        }
        await tester.pump();
        await tester.pump();
        expect(api.attempts, 1);
        expect(
          find.textContaining(timeout ? 'tardó demasiado' : 'HTTP 403'),
          findsOneWidget,
        );
        await tester.tap(find.text('Reintentar'));
        await tester.pumpAndSettle();
        expect(api.attempts, 2);
        expect(find.text('Pedidos disponibles'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
      },
    );
  }
}
