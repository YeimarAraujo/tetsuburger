import 'package:delivery/core/driver_api.dart';
import 'package:delivery/features/notifications/driver_push.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

class _Api extends Fake implements DriverApi {
  bool pwa = false;
  @override
  Future<dynamic> call(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) async {
    expect(path, 'devices/ios-status');
    return {'pwa': pwa};
  }
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  test(
    'iPhone gratuito usa alertas locales y evita repetir las de la PWA',
    () async {
      debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
      final messenger =
          TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
      final calls = <MethodCall>[];
      var permission = 'pending';
      messenger.setMockMethodCallHandler(DriverPush.channel, (call) async {
        if (call.method == 'notifications') return permission;
        calls.add(call);
        return true;
      });
      addTearDown(() {
        messenger.setMockMethodCallHandler(DriverPush.channel, null);
        debugDefaultTargetPlatformOverride = null;
      });
      final api = _Api();
      final push = DriverPush(api, (_, _) {});
      await push.start();
      expect(push.labStatus, 'ios-pending');
      messenger.setMockMethodCallHandler(DriverPush.channel, null);
      await push.start(requestPermission: true);
      expect(push.status, 'ios-check');
      expect(push.labStatus, 'ios-pending');
      messenger.setMockMethodCallHandler(DriverPush.channel, (call) async {
        if (call.method == 'notifications') return permission;
        calls.add(call);
        return true;
      });
      permission = 'denied';
      await push.start(requestPermission: true);
      expect(push.labStatus, 'ios-denied');
      await push.alert('a');
      expect(calls, isEmpty);
      permission = 'granted';
      await push.start(requestPermission: true);
      expect(push.labStatus, 'ios-local');
      expect(push.deviceId, isNull);
      await push.alert('b');
      expect(calls.single.method, 'local');
      api.pwa = true;
      await push.report();
      await push.alert('c');
      await push.alert('d', lab: true, remote: true);
      expect(calls.length, 1);
      await push.stop();
      await push.alert('e', lab: true);
      expect(calls.length, 1);
    },
  );
}
