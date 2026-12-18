import 'dart:async';
import 'dart:convert';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';

import '../features/deliveries/delivery.dart';
import 'config.dart';

final driverApiProvider = Provider<DriverApi>((ref) {
  final client = http.Client();
  ref.onDispose(client.close);
  return DriverApi(client, Supabase.instance.client.auth, AppConfig.apiUrl);
});

final dashboardProvider = FutureProvider.autoDispose<DashboardData>(
  (ref) => ref
      .watch(driverApiProvider)
      .dashboard()
      .timeout(
        const Duration(seconds: 18),
        onTimeout: () => throw const DriverFailure(
          'El turno tardó demasiado en cargar. Revisa tu conexión e intenta de nuevo.',
          offline: true,
        ),
      ),
  retry: (_, _) => null,
);

final historyProvider = FutureProvider.autoDispose<List<Delivery>>(
  (ref) => ref.watch(driverApiProvider).history(),
  retry: (_, _) => null,
);

class DriverFailure implements Exception {
  const DriverFailure(
    this.message, {
    this.status,
    this.code,
    this.offline = false,
  });
  final String message;
  final int? status;
  final String? code;
  final bool offline;

  bool get unauthorized => status == 401 || status == 403;
  bool get retryable =>
      offline || status == 408 || status == 429 || (status ?? 0) >= 500;
}

class DriverApi {
  DriverApi(this._client, this._auth, this._baseUrl);
  final http.Client _client;
  final GoTrueClient _auth;
  final String _baseUrl;

  Future<DashboardData> dashboard() async {
    final payload =
        await call('POST', 'shift', body: {}) as Map<String, dynamic>;
    final assigned = (payload['assigned'] as List)
        .map((v) => Delivery.fromJson(v as Map<String, dynamic>, active: true))
        .toList();
    final pending = assigned
        .where((o) => !o.received)
        .map((o) => o.id)
        .toList();
    if (pending.isNotEmpty) {
      unawaited(
        call('POST', 'received', body: {'ids': pending}).catchError((_) {
          return null;
        }),
      );
    }
    return DashboardData(
      driver: Driver.fromJson(payload['driver']),
      active: assigned.firstOrNull,
      assigned: assigned,
      offers: _deliveries(payload['offers']),
    );
  }

  Future<List<Delivery>> history() async =>
      _deliveries(await call('GET', 'deliveries/history'));

  List<Delivery> _deliveries(dynamic items) => (items as List)
      .map((value) => Delivery.fromJson(value as Map<String, dynamic>))
      .toList(growable: false);

  Future<dynamic> call(
    String method,
    String path, {
    Map<String, dynamic>? body,
  }) async {
    final session = _auth.currentSession;
    if (session == null) {
      throw const DriverFailure('Inicia sesión para continuar.', status: 401);
    }
    final root = Uri.parse(_baseUrl);
    final request = http.Request(
      method,
      root.replace(
        pathSegments: [
          ...root.pathSegments.where((segment) => segment.isNotEmpty),
          'api',
          'v1',
          'driver',
          ...path.split('/'),
        ],
      ),
    );
    request.followRedirects = false;
    request.headers['authorization'] = 'Bearer ${session.accessToken}';
    request.headers['accept'] = 'application/json';
    if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    try {
      final response = await _client
          .send(request)
          .then(http.Response.fromStream)
          .timeout(const Duration(seconds: 12));
      final json = _decodeEnvelope(response);
      if (response.statusCode >= 200 &&
          response.statusCode < 300 &&
          json['success'] == true) {
        return json['data'];
      }
      final error = json['error'];
      throw DriverFailure(
        error is Map && error['message'] is String
            ? error['message'] as String
            : 'No fue posible completar la operación.',
        status: response.statusCode,
        code: error is Map && error['code'] is String
            ? error['code'] as String
            : null,
      );
    } on TimeoutException {
      throw const DriverFailure(
        'La conexión tardó demasiado. Intenta de nuevo.',
        offline: true,
      );
    } on http.ClientException {
      throw const DriverFailure(
        'Sin conexión con Tetsu Delivery.',
        offline: true,
      );
    }
  }

  Map<String, dynamic> _decodeEnvelope(http.Response response) {
    try {
      final json = jsonDecode(utf8.decode(response.bodyBytes));
      if (json is Map<String, dynamic> && json['success'] is bool) return json;
    } on FormatException {
      // Gateways may return an HTML error page after a server-side mutation.
    }
    throw DriverFailure(
      'No se pudo confirmar la respuesta del servidor.',
      status: response.statusCode >= 400 ? response.statusCode : 502,
    );
  }
}
