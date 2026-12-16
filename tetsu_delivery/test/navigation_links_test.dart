import 'package:delivery/features/navigation/navigation_links.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test(
    'Apple Maps conserva el numeral de la dirección y el destino por GPS',
    () {
      final stop = NavigationLinks.forStop(
        customer: true,
        address: 'Calle 8 #4-12',
      )!;
      expect(stop.apple.host, 'maps.apple.com');
      expect(stop.apple.queryParameters['daddr'], stop.label);
      expect(stop.apple.queryParameters['dirflg'], 'd');
      final point = NavigationLinks.forStop(
        customer: true,
        route: Uri.https('www.google.com', '/maps/dir/', {
          'destination': '10.45,-73.25',
        }),
      )!;
      expect(point.apple.queryParameters['daddr'], '10.45,-73.25');
    },
  );
  test('Antes de salir solo propone la cocina', () {
    final stop = NavigationLinks.forStop(customer: false, address: 'Cliente')!;
    expect(stop.label, contains('Las Manuelitas'));
    expect(stop.waze.toString(), isNot(contains('Cliente')));
  });
  test('Escapa la dirección y omite el barrio repetido', () {
    final stop = NavigationLinks.forStop(
      customer: true,
      address: 'Calle 8 #4-12, Barrio: Centro',
      neighborhood: 'Centro',
    )!;
    expect(
      stop.label,
      'Calle 8 #4-12, Barrio: Centro, Valledupar, Cesar, Colombia',
    );
    expect(stop.google.queryParameters['destination'], stop.label);
    expect(stop.waze.queryParameters['q'], stop.label);
    expect(stop.android.queryParameters['q'], stop.label);
    expect(stop.android.scheme, 'geo');
  });
  test('Prefiere el punto de entrega validado', () {
    final stop = NavigationLinks.forStop(
      customer: true,
      address: 'Calle 8',
      route: Uri.https('www.google.com', '/maps/dir/', {
        'destination': '10.45,-73.25',
      }),
    )!;
    expect(stop.waze.queryParameters['ll'], '10.45,-73.25');
    expect(stop.google.queryParameters['destination'], '10.45,-73.25');
    expect(stop.waze.queryParameters['navigate'], 'yes');
  });
  test('No inventa la dirección del cliente', () {
    expect(NavigationLinks.forStop(customer: true, address: '  '), isNull);
  });
}
