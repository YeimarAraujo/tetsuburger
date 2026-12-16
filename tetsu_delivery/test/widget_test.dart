import 'package:delivery/features/authentication/login.dart';
import 'package:delivery/features/dashboard/dashboard.dart';
import 'package:delivery/features/deliveries/delivery.dart';
import 'package:delivery/features/navigation/route_screen.dart';
import 'package:delivery/main.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets(
    'El arranque sin configuración informa sin lanzar una excepción',
    (tester) async {
      await tester.pumpWidget(const TetsuDelivery());
      await tester.pumpAndSettle();
      expect(
        find.textContaining('La app necesita la configuración'),
        findsOneWidget,
      );
      expect(find.textContaining('SUPABASE_PUBLISHABLE_KEY'), findsOneWidget);
      expect(tester.takeException(), isNull);
    },
  );

  final offer = {
    'id': 'delivery-1',
    'version': 3,
    'order_number': 1042,
    'neighborhood': 'Los Cortijos',
    'rate': 6500,
    'status': 'OFFERED',
    'order_status': 'LISTO',
    'customer_phone': '5551234',
    'address': 'Dirección de prueba',
  };

  test('Ofertas e historial ignoran datos privados del cliente', () {
    final delivery = Delivery.fromJson(offer);
    expect(delivery.rate, 6500);
    expect(delivery.version, 3);
    expect(delivery.address, isNull);
    expect(delivery.customerPhone, isNull);
    expect(delivery.onTheWay, isFalse);
  });

  test('Una asignación puede mostrar la dirección y el estado del pedido', () {
    final delivery = Delivery.fromJson({
      ...offer,
      'order_status': 'EN_CAMINO',
      'status': 'ASSIGNED',
    }, active: true);
    expect(delivery.onTheWay, isTrue);
    expect(delivery.address, 'Dirección de prueba');
  });

  test('Solo una transferencia en camino se cierra desde el móvil', () {
    for (final method in ['EFECTIVO', 'MIXTO', 'TRANSFERENCIA', null]) {
      for (final state in ['LISTO', 'EN_CAMINO']) {
        final order = Delivery.fromJson({
          ...offer,
          'order_status': state,
          'payment_method': method,
        }, active: true);
        expect(
          order.canCompleteInApp,
          method == 'TRANSFERENCIA' && state == 'EN_CAMINO',
        );
      }
    }
  });

  test('Los importes se muestran como pesos enteros', () {
    expect(money(6500), r'$6.500');
    expect(money(null), 'Tarifa pendiente');
  });

  test('La ruta rechaza una polilínea incompleta', () {
    expect(decodePolyline('_'), isEmpty);
    final points = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(points.length, 3);
    expect(points.first.latitude, closeTo(38.5, 0.00001));
  });

  testWidgets('El formulario informa que las credenciales son requeridas', (
    tester,
  ) async {
    await tester.pumpWidget(const MaterialApp(home: DriverLogin()));
    await tester.ensureVisible(find.text('Ingresar'));
    await tester.tap(find.text('Ingresar'));
    await tester.pump();
    expect(find.text('Escribe tu correo.'), findsOneWidget);
    expect(find.text('Escribe tu contraseña.'), findsOneWidget);
  });
}
