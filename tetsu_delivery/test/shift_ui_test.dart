import 'package:delivery/features/authentication/login.dart';
import 'package:delivery/features/dashboard/dashboard.dart';
import 'package:delivery/features/deliveries/dispatch_ui.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('Ruta sin texto visible, se abre y se oculta al segundo toque', (
    t,
  ) async {
    var visible = false;
    await t.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StatefulBuilder(
            builder: (_, update) => StopCard(
              name: 'Cliente',
              address: 'Destino',
              routeVisible: visible,
              route: () => update(() => visible = !visible),
            ),
          ),
        ),
      ),
    );
    expect(find.text('Ver ruta'), findsNothing);
    await t.tap(find.byTooltip('Ver ruta'));
    await t.pumpAndSettle();
    expect(visible, isTrue);
    await t.tap(find.byTooltip('Ocultar ruta'));
    await t.pumpAndSettle();
    expect(visible, isFalse);
  });

  testWidgets('Ingreso y vueltas en pantalla estrecha', (t) async {
    t.view.physicalSize = const Size(320, 640);
    t.view.devicePixelRatio = 1;
    addTearDown(t.view.resetPhysicalSize);
    addTearDown(t.view.resetDevicePixelRatio);
    await t.pumpWidget(const MaterialApp(home: DriverLogin()));
    await t.pumpAndSettle();
    expect(t.takeException(), isNull);
    await t.pumpWidget(
      const MaterialApp(home: Scaffold(body: ChangeCard(35000))),
    );
    await t.tap(find.text('Cobrar en efectivo'));
    await t.pumpAndSettle();
    await t.tap(find.text(money(50000)));
    await t.pumpAndSettle();
    expect(find.text('Devolver ${money(15000)}'), findsOneWidget);
    await t.enterText(find.byType(TextField), '20000');
    await t.pump();
    expect(find.text('Faltan ${money(15000)}'), findsOneWidget);
    await t.tap(find.text('Exacto'));
    await t.pump();
    expect(find.text('Devolver ${money(0)}'), findsOneWidget);
    expect(t.takeException(), isNull);
  });
}
