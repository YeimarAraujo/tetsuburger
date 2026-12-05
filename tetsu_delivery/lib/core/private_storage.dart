import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

const secureStorage = FlutterSecureStorage();

class SecureSessionStorage extends LocalStorage {
  const SecureSessionStorage();

  static const _key = 'tetsu-auth-session';

  @override
  Future<void> initialize() async {}

  @override
  Future<String?> accessToken() => secureStorage.read(key: _key);

  @override
  Future<bool> hasAccessToken() => secureStorage.containsKey(key: _key);

  @override
  Future<void> removePersistedSession() => secureStorage.delete(key: _key);

  @override
  Future<void> persistSession(String persistSessionString) =>
      secureStorage.write(key: _key, value: persistSessionString);
}
