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

typedef HistoryQuery = ({String q, String day, String state, int page});
typedef HistoryPage = ({
  List<Delivery> rows,
  int count,
  num total,
  Map<String, num> daily,
  bool limited,
});
final historyProvider = FutureProvider.autoDispose
    .family<HistoryPage, HistoryQuery>(
      (ref, query) => ref.watch(driverApiProvider).history(query),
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

  Future<HistoryPage> history(HistoryQuery query) async {
    final params = Uri(
      queryParameters: {
        'page': query.page.toString(),
        'day': query.day,
        'q': query.q,
        'state': query.state,
      },
    );
    final data = await call('GET', 'deliveries/history$params');
    if (data is List) {
      final daily = <String, num>{};
      final rows = _deliveries(data).where((o) {
        final key =
            o.deliveredAt
                ?.toUtc()
                .subtract(const Duration(hours: 5))
                .toIso8601String()
                .substring(0, 10) ??
            '';
        if (query.day.isNotEmpty && key != query.day ||
            query.state != 'all' &&
                o.pendingCash != (query.state == 'pending') ||
            !'#${o.number} ${o.neighborhood}'.toLowerCase().contains(
              query.q.toLowerCase(),
            )) {
          return false;
        }
        if (key.isNotEmpty) daily[key] = (daily[key] ?? 0) + (o.rate ?? 0);
        return true;
      }).toList();
      return (
        rows: rows.skip(query.page * 10).take(10).toList(),
        count: rows.length,
        total: rows.fold<num>(0, (s, o) => s + (o.rate ?? 0)),
        daily: daily,
        limited: data.length >= 50,
      );
    }
    return (
      rows: _deliveries(data['rows']),
      count: data['count'] as int,
      total: data['total'] as num,
      daily: Map<String, num>.from(data['daily']),
      limited: data['limited'] == true,
    );
  }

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
          ...Uri.parse(path).pathSegments,
        ],
        query: Uri.parse(path).query,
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
