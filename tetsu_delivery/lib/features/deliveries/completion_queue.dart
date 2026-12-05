import 'dart:convert';

import '../../core/driver_api.dart';
import '../../core/private_storage.dart';
import 'delivery.dart';

class CompletionQueue {
  CompletionQueue(this.api, this.userId);
  final DriverApi api;
  final String userId;

  String get _key => 'tetsu-pending-delivery-$userId';

  Future<CompletionIntent?> read() async {
    final value = await secureStorage.read(key: _key);
    if (value == null) return null;
    final json = jsonDecode(value) as Map<String, dynamic>;
    return CompletionIntent(json['id'] as String, json['version'] as int);
  }

  Future<void> save(Delivery delivery) => secureStorage.write(
    key: _key,
    value: jsonEncode({'id': delivery.id, 'version': delivery.version}),
  );

  Future<void> clear() => secureStorage.delete(key: _key);

  Future<void> sync(CompletionIntent intent) async {
    try {
      await api.call(
        'POST',
        'deliveries/${intent.id}/complete',
        body: {'version': intent.version},
      );
      await clear();
    } on DriverFailure catch (error) {
      if (!error.retryable && error.status != 401) await clear();
      rethrow;
    }
  }
}

class CompletionIntent {
  const CompletionIntent(this.id, this.version);
  final String id;
  final int version;
}
