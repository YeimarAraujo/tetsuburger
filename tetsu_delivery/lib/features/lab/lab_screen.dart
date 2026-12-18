import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:latlong2/latlong.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import '../../core/driver_api.dart';
import '../notifications/driver_push.dart';

String? labCode(String raw) {
  final text = raw.trim();
  if (RegExp(r'^\d{6}$').hasMatch(text)) return text;
  final uri = Uri.tryParse(text);
  if (uri == null || uri.scheme != 'https' || uri.path != '/ensayo') {
    return null;
  }
  return RegExp(r'^(\d{6})\.').firstMatch(uri.fragment)?.group(1);
}

class LabScreen extends StatefulWidget {
  const LabScreen({
    super.key,
    required this.api,
    required this.push,
    required this.ring,
    this.code,
  });
  final DriverApi api;
  final DriverPush push;
  final String? code;
  final Future<void> Function() ring;
  @override
  State<LabScreen> createState() => _LabState();
}

class _LabState extends State<LabScreen> {
  final field = TextEditingController();
  Map? data, route;
  String? code, routeJob;
  String error = '', gpsText = 'GPS detenido';
  bool busy = false, sending = false;
  Timer? poll, expiry;
  RealtimeChannel? channel;
  StreamSubscription<Position>? gps;
  final seen = <String>{};
  bool firstSnapshot = true;
  @override
  void initState() {
    super.initState();
    if (widget.code != null) {
      field.text = widget.code!;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (mounted) join();
      });
    }
  }

  Future<dynamic> call(
    String action, [
    Map<String, dynamic> extra = const {},
  ]) => widget.api.call(
    'POST',
    'lab',
    body: {
      'role': 'driver',
      'action': action,
      'code': code,
      if (data != null) 'lab': data!['id'],
      ...extra,
    },
  );
  void fire(String action, [Map<String, dynamic> extra = const {}]) {
    unawaited(
      call(action, extra).catchError((_) {
        return null;
      }),
    );
  }

  Future<void> scan() async {
    bool scanned = false;
    final value = await Navigator.of(context).push<String>(
      MaterialPageRoute(
        builder: (ctx) => Scaffold(
          appBar: AppBar(title: const Text('Escanea la invitación')),
          body: MobileScanner(
            onDetect: (capture) {
              for (final b in capture.barcodes) {
                final c = labCode(b.rawValue ?? '');
                if (!scanned && c != null) {
                  scanned = true;
                  Navigator.pop(ctx, c);
                  return;
                }
              }
            },
          ),
        ),
      ),
    );
    if (value != null && mounted) {
      field.text = value;
      await join();
    }
  }

  Future<void> join() async {
    code = labCode(field.text);
    if (code == null) {
      setState(() => error = 'Ingresa los seis dígitos.');
      return;
    }
    await run(
      'join',
      extra: {if (widget.push.deviceId != null) 'device': widget.push.deviceId},
    );
    if (!mounted || data == null) return;
    poll ??= Timer.periodic(const Duration(seconds: 6), (_) => run('read'));
    expiry ??= Timer(
      DateTime.parse(data!['expires']).difference(DateTime.now()),
      () => close('La sesión terminó.'),
    );
    channel ??= Supabase.instance.client
        .channel('lab-${data!["id"]}')
        .onPostgresChanges(
          event: PostgresChangeEvent.all,
          schema: 'public',
          table: 'dispatch_lab_signals',
          filter: PostgresChangeFilter(
            type: PostgresChangeFilterType.eq,
            column: 'lab',
            value: data!['id'],
          ),
          callback: (_) => run('read'),
        )
        .subscribe();
  }

  void close(String text) {
    poll?.cancel();
    poll = null;
    expiry?.cancel();
    expiry = null;
    unawaited(gps?.cancel());
    gps = null;
    if (channel != null) {
      unawaited(Supabase.instance.client.removeChannel(channel!));
    }
    channel = null;
    if (mounted) {
      setState(() {
        data = null;
        code = null;
        route = null;
        error = text;
        gpsText = 'GPS detenido';
      });
    }
  }

  Future<void> run(
    String action, {
    Map? job,
    Map<String, dynamic> extra = const {},
  }) async {
    if (busy || !mounted || code == null) return;
    setState(() => busy = true);
    try {
      final result =
          await call(action, {
                if (job != null) ...{'job': job['id'], 'rev': job['rev']},
                ...extra,
              })
              as Map;
      if (!mounted || code == null) return;
      if (action == 'route') {
        setState(() {
          route = result;
          routeJob = job!['id'];
          error = '';
        });
        return;
      }
      final jobs = result['jobs'] as List;
      for (final j in jobs) {
        if (j['stage'] == 'Asignado' && j['received'] != true) {
          if (seen.add(j['id'].toString() + j['rev'].toString()) &&
              WidgetsBinding.instance.lifecycleState ==
                  AppLifecycleState.resumed &&
              (!firstSnapshot || widget.code == null)) {
            unawaited(widget.ring());
          }
          unawaited(
            widget.api
                .call(
                  'POST',
                  'lab',
                  body: {
                    'role': 'driver',
                    'code': code,
                    'lab': result['id'],
                    'action': 'seen',
                    'job': j['id'],
                  },
                )
                .catchError((_) {
                  return null;
                }),
          );
        }
      }
      setState(() {
        firstSnapshot = false;
        data = result;
        if (action != 'read' || error.startsWith('Sin conexión')) error = '';
      });
    } on DriverFailure catch (e) {
      if (!mounted) return;
      if (e.status == 410 || e.status == 403) {
        close(e.message);
      } else {
        setState(
          () => error = e.offline ? 'Sin conexión · reintentando' : e.message,
        );
      }
    } catch (_) {
      if (mounted) setState(() => error = 'No se pudo actualizar la prueba.');
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> toggleGps() async {
    if (gps != null) {
      await gps?.cancel();
      gps = null;
      fire('off');
      if (mounted) setState(() => gpsText = 'GPS detenido');
      return;
    }
    try {
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (!mounted || data == null) return;
      if (permission != LocationPermission.always &&
          permission != LocationPermission.whileInUse) {
        throw Exception();
      }
      setState(() => gpsText = 'Esperando posición…');
      gps =
          Geolocator.getPositionStream(
            locationSettings: AndroidSettings(
              intervalDuration: const Duration(seconds: 1),
              accuracy: LocationAccuracy.high,
              foregroundNotificationConfig: const ForegroundNotificationConfig(
                notificationTitle: 'PRUEBA · Tetsu',
                notificationText: 'GPS de ensayo activo',
                enableWakeLock: true,
              ),
            ),
          ).listen(
            (fix) async {
              if (sending ||
                  !mounted ||
                  data == null ||
                  gps == null ||
                  fix.accuracy > 65) {
                return;
              }
              sending = true;
              try {
                final res = await call('gps', {
                  'point': {
                    'latitude': fix.latitude,
                    'longitude': fix.longitude,
                  },
                  'accuracy': fix.accuracy,
                  'at': fix.timestamp.toUtc().toIso8601String(),
                });
                if (mounted && gps != null) {
                  setState(
                    () => gpsText = res['recorded'] == true
                        ? 'GPS compartido · ±${fix.accuracy.round()} m'
                        : 'Esperando nueva posición',
                  );
                }
              } on DriverFailure catch (e) {
                if (e.status == 410 || e.unauthorized) {
                  close(e.message);
                } else if (mounted) {
                  setState(() => gpsText = 'GPS sin conexión');
                }
              } finally {
                sending = false;
              }
            },
            onError: (_) {
              if (mounted) {
                unawaited(gps?.cancel());
                gps = null;
                fire('denied');
                setState(() => gpsText = 'GPS no disponible');
              }
            },
          );
    } catch (_) {
      if (mounted) {
        fire('denied');
        setState(() => gpsText = 'Revisa los permisos de GPS');
      }
    }
  }

  @override
  void dispose() {
    if (data != null) fire('leave');
    poll?.cancel();
    expiry?.cancel();
    unawaited(gps?.cancel());
    if (channel != null) {
      unawaited(Supabase.instance.client.removeChannel(channel!));
    }
    field.dispose();
    super.dispose();
  }

  Widget drawRoute(Map r) {
    final path = (r['path'] as List)
        .map((p) => LatLng((p[0] as num).toDouble(), (p[1] as num).toDouble()))
        .toList();
    if (path.length < 2) return const Text('Ruta incompleta');
    return Column(
      children: [
        Text(
          '${(r["distanceMeters"] / 1000).toStringAsFixed(1)} km · ${(r["durationSeconds"] / 60).ceil()} min',
        ),
        SizedBox(
          height: 240,
          child: FlutterMap(
            key: ValueKey(r),
            options: MapOptions(
              initialCameraFit: CameraFit.bounds(
                bounds: LatLngBounds.fromPoints(path),
                padding: const EdgeInsets.all(20),
              ),
            ),
            children: [
              TileLayer(
                urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                userAgentPackageName: 'com.tetsuburger.delivery',
              ),
              PolylineLayer(
                polylines: [
                  Polyline(
                    points: path,
                    color: Colors.deepOrange,
                    strokeWidth: 5,
                  ),
                ],
              ),
              MarkerLayer(
                markers: [
                  Marker(
                    point: path.first,
                    child: const Icon(Icons.my_location, color: Colors.blue),
                  ),
                  Marker(
                    point: path.last,
                    child: const Icon(Icons.place, color: Colors.red),
                  ),
                ],
              ),
            ],
          ),
        ),
        const Text('© OpenStreetMap contributors'),
      ],
    );
  }

  Widget card(Map job) {
    final action = const {
      'Listo': 'accept',
      'Asignado': 'accept',
      'Aceptado': 'depart',
      'En camino': 'deliver',
    }[job['stage']];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'PRUEBA-${job["number"]} · ${job["stage"]}',
              style: Theme.of(context).textTheme.titleMedium,
            ),
            Text('${job["qty"]} × ${job["name"]} · ${job["address"]}'),
            if (action != null)
              Wrap(
                spacing: 8,
                children: [
                  FilledButton(
                    onPressed: busy ? null : () => run(action, job: job),
                    child: Text(
                      action == 'accept'
                          ? 'Aceptar'
                          : action == 'depart'
                          ? 'Salir en ruta'
                          : 'Pedido entregado',
                    ),
                  ),
                  if (job['driver'] != null)
                    OutlinedButton(
                      onPressed: busy ? null : () => run('route', job: job),
                      child: const Text('Probar ruta'),
                    ),
                ],
              ),
            if (route != null && routeJob == job['id'] && action != null)
              drawRoute(route!),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(title: const Text('Modo prueba')),
    body: ListView(
      padding: const EdgeInsets.all(16),
      children: [
        const Text(
          'ENSAYO · Sin ventas ni consumo de inventario',
          style: TextStyle(
            fontWeight: FontWeight.bold,
            color: Colors.deepOrange,
          ),
        ),
        if (busy) const LinearProgressIndicator(),
        if (error.isNotEmpty) Text(error),
        if (data == null) ...[
          TextField(
            controller: field,
            keyboardType: TextInputType.number,
            maxLength: 6,
            decoration: const InputDecoration(labelText: 'Código de la sesión'),
          ),
          FilledButton(
            onPressed: busy ? null : join,
            child: const Text('Entrar a la prueba'),
          ),
          OutlinedButton.icon(
            onPressed: busy ? null : scan,
            icon: const Icon(Icons.qr_code),
            label: const Text('Leer QR'),
          ),
        ] else ...[
          Text(
            'Sesión $code · ${widget.push.deviceId == null ? "Sin avisos push" : "Avisos registrados"}',
          ),
          SwitchListTile(
            title: Text(gpsText),
            value: gps != null,
            onChanged: (_) => toggleGps(),
          ),
          Wrap(
            spacing: 8,
            children: [
              OutlinedButton(
                onPressed: () async {
                  await widget.ring();
                  if (context.mounted &&
                      await showDialog<bool>(
                            context: context,
                            builder: (ctx) => AlertDialog(
                              title: const Text('¿Escuchaste la alerta?'),
                              actions: [
                                TextButton(
                                  onPressed: () => Navigator.pop(ctx, false),
                                  child: const Text('No'),
                                ),
                                TextButton(
                                  onPressed: () => Navigator.pop(ctx, true),
                                  child: const Text('Sí'),
                                ),
                              ],
                            ),
                          ) ==
                          true) {
                    await run('sound');
                  }
                },
                child: const Text('Probar sonido'),
              ),
              OutlinedButton(
                onPressed: busy ? null : () => run('reconnect'),
                child: const Text('Comprobar conexión'),
              ),
            ],
          ),
          if ((data!['jobs'] as List).isEmpty)
            const Text('Esperando pedidos de prueba…'),
          for (final j in data!['jobs']) card(j),
          OutlinedButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Salir de la prueba'),
          ),
        ],
      ],
    ),
  );
}
