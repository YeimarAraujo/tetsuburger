import 'package:flutter/foundation.dart';

class AppConfig {
  static const supabaseUrl = String.fromEnvironment('SUPABASE_URL');
  static const supabaseKey = String.fromEnvironment('SUPABASE_PUBLISHABLE_KEY');
  static const apiUrl = String.fromEnvironment('TETSU_API_BASE_URL');
  static const environment = String.fromEnvironment(
    'APP_ENV',
    defaultValue: 'local',
  );
  static const gpsEnabled = bool.fromEnvironment('DELIVERY_GPS_ENABLED');
  static const pickupAddress = String.fromEnvironment(
    'DELIVERY_PICKUP_ADDRESS',
    defaultValue: 'Calle 38 #24-38, barrio La Manuelita, Valledupar, Colombia',
  );
  static bool get embeddedMaps =>
      defaultTargetPlatform == TargetPlatform.android &&
      const bool.fromEnvironment('DELIVERY_EMBEDDED_MAPS');

  static bool get ios => defaultTargetPlatform == TargetPlatform.iOS;
  static String get firebaseAppId => ios
      ? const String.fromEnvironment('FIREBASE_IOS_APP_ID')
      : const String.fromEnvironment('FIREBASE_APP_ID');
  static const firebaseProjectId = String.fromEnvironment(
    'FIREBASE_PROJECT_ID',
  );
  static String get firebaseApiKey => ios
      ? const String.fromEnvironment('FIREBASE_IOS_API_KEY')
      : const String.fromEnvironment('FIREBASE_ANDROID_API_KEY');
  static const firebaseSenderId = String.fromEnvironment('FIREBASE_SENDER_ID');
  static bool get pushConfigured =>
      (defaultTargetPlatform == TargetPlatform.android ||
          (ios && const bool.fromEnvironment('IOS_APNS_ENABLED'))) &&
      firebaseAppId != '' &&
      firebaseProjectId != '' &&
      firebaseApiKey != '' &&
      firebaseSenderId != '';

  static final invalidFields = List<String>.unmodifiable([
    if (!_usableUrl(supabaseUrl)) 'SUPABASE_URL',
    if (supabaseKey.trim().isEmpty) 'SUPABASE_PUBLISHABLE_KEY',
    if (!_usableUrl(apiUrl)) 'TETSU_API_BASE_URL',
  ]);

  static bool _usableUrl(String value) {
    final uri = Uri.tryParse(value);
    if (uri == null ||
        uri.host.isEmpty ||
        uri.userInfo.isNotEmpty ||
        uri.hasFragment ||
        uri.hasQuery) {
      return false;
    }
    return uri.scheme == 'https' ||
        (environment == 'local' &&
            uri.scheme == 'http' &&
            {'127.0.0.1', 'localhost', '10.0.2.2'}.contains(uri.host));
  }
}
