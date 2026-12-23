import 'package:delivery/core/driver_api.dart';
import 'package:delivery/features/deliveries/completion_queue.dart';
import 'package:delivery/features/deliveries/delivery.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

class _TestApi implements DriverApi {
  DriverFailure? failure;
  String? path;
  Map<String, dynamic>? payload;

  @override
  Future<dynamic> call(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) async {
    expect(method, 'POST');
    this.path = path;
    payload = body;
    if (failure case final error?) throw error;
    return null;
  }

  @override
  Future<DashboardData> dashboard() => throw UnimplementedError();

  @override
  Future<HistoryPage> history(HistoryQuery query) => throw UnimplementedError();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  const order = Delivery(
    id: 'assigned-order',
    version: 5,
    number: '1042',
    neighborhood: 'Los Cortijos',
    rate: 6500,
    status: 'ASSIGNED',
    address: 'Dirección privada',
  );

  setUp(() => FlutterSecureStorage.setMockInitialValues({}));

  test(
    'Conserva el intento tras perder red y reenvía la misma versión',
    () async {
      final api = _TestApi()
        ..failure = const DriverFailure('Sin conexión', offline: true);
      final queue = CompletionQueue(api, 'driver-a');
      await queue.save(order);
      expect(await CompletionQueue(api, 'driver-b').read(), isNull);
      final intent = (await queue.read())!;
      await expectLater(queue.sync(intent), throwsA(isA<DriverFailure>()));
      expect((await queue.read())?.id, 'assigned-order');
      api.failure = null;
      await queue.sync((await queue.read())!);
      expect(api.path, 'deliveries/assigned-order/complete');
      expect(api.payload, {'version': 5});
      expect(await queue.read(), isNull);
    },
  );

  test(
    'Limpia el intento si el servidor informa que el pedido cambió',
    () async {
      final api = _TestApi()
        ..failure = const DriverFailure('Pedido reasignado', status: 409);
      final queue = CompletionQueue(api, 'driver-a');
      await queue.save(order);
      await expectLater(
        queue.sync((await queue.read())!),
        throwsA(isA<DriverFailure>()),
      );
      expect(await queue.read(), isNull);
    },
  );
}
