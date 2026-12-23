import 'package:delivery/features/lab/lab_cards.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  for (final width in [320.0, 430.0]) {
    testWidgets('Tarjetas de ensayo a $width px con texto ampliado', (t) async {
      t.view.physicalSize = Size(width, 850);
      t.view.devicePixelRatio = 1;
      addTearDown(t.view.resetPhysicalSize);
      addTearDown(t.view.resetDevicePixelRatio);
      var accepted = false;
      var reviewed = false;
      await t.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: MediaQuery(
              data: MediaQueryData(
                size: Size(width, 850),
                textScaler: TextScaler.linear(1.4),
              ),
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  LabSessionCard(
                    code: '524530',
                    title: 'Pedidos',
                    gps: 'GPS compartido · ±4 m',
                    gpsRunning: true,
                    local: true,
                    remote: false,
                    onGps: () {},
                    onAlerts: () => reviewed = true,
                  ),
                  LabOrderCard(
                    job: const {
                      'stage': 'Listo',
                      'number': 1,
                      'qty': 1,
                      'name': 'Combo navideño',
                      'address': 'Destino de prueba',
                    },
                    label: 'Aceptar pedido',
                    onPressed: () => accepted = true,
                  ),
                ],
              ),
            ),
          ),
        ),
      );
      expect(t.takeException(), isNull);
      expect(find.text('Listo'), findsOneWidget);
      await t.tap(find.text('Avisos locales'));
      expect(reviewed, isTrue);
      await t.ensureVisible(find.text('Aceptar pedido'));
      await t.pumpAndSettle();
      expect(
        t.getSize(find.byType(FilledButton)).width,
        greaterThan(width - 80),
      );
      await t.tap(find.text('Aceptar pedido'));
      expect(accepted, isTrue);
      expect(t.takeException(), isNull);
    });
  }
}
