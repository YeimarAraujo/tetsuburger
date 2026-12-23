import '../deliveries/dispatch_ui.dart';
import '../authentication/login.dart';
import 'lab_cards.dart';
import 'dart:async';
import 'package:flutter/foundation.dart';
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

  int page = 0;
  bool activating = false;
  String? phone;
  String get driverName =>
      data?['drivers']?[data?['me']]?['name'] ?? 'Repartidor';
  Map<String, dynamic> get enrollment => {
    'pushStatus': widget.push.labStatus,
    if (widget.push.deviceId != null) 'device': widget.push.deviceId,
  };
  Future<void> activateAlerts() async {
    if (activating || busy) return;
    setState(() => activating = true);
    try {
      await widget.push.start(requestPermission: true);
      if (mounted && data != null) await run('join', extra: enrollment);
    } catch (_) {
      if (mounted) setState(() => error = 'Reintenta el registro de avisos.');
    } finally {
      if (mounted) setState(() => activating = false);
    }
  }

  Widget alerts() => Card(
    child: ListTile(
      dense: true,
      leading: Icon(
        widget.push.deviceId == null
            ? Icons.notifications_outlined
            : Icons.notifications_active,
        color: Colors.deepOrange,
      ),
      title: Text(widget.push.description),
      trailing: widget.push.deviceId != null
          ? null
          : TextButton(
              onPressed: activating || busy ? null : activateAlerts,
              child: Text(
                activating
                    ? '…'
                    : widget.push.isIOS && widget.push.local == 'granted'
                    ? 'Revisar'
                    : 'Activar avisos',
              ),
            ),
      subtitle: widget.push.status == 'denied'
          ? TextButton(
              onPressed: Geolocator.openAppSettings,
              child: const Text('Abrir ajustes'),
            )
          : widget.push.isIOS && widget.push.deviceId == null
          ? Text(widget.push.hint)
          : null,
    ),
  );
  Future<void> choosePhone() async {
    String raw = phone ?? '';
    final value = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Contacto de prueba'),
        content: TextFormField(
          initialValue: raw,
          keyboardType: TextInputType.phone,
          onChanged: (v) => raw = v,
          decoration: const InputDecoration(
            labelText: 'Celular colombiano',
            helperText:
                'Usa tu número o uno autorizado. Las llamadas y mensajes son reales.',
            helperMaxLines: 4,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancelar'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, raw),
            child: const Text('Usar número'),
          ),
        ],
      ),
    );
    if (value != null && mounted) {
      setState(() {
        phone = testPhone(value);
        error = phone == null ? 'Revisa el número de celular.' : '';
      });
    }
  }

  Map<String, String>? get contact {
    if (phone == null) return null;
    String wa(String msg) =>
        'https://wa.me/$phone?text=${Uri.encodeComponent("PRUEBA · ¡Hola, Cliente de prueba! 👋 Soy $driverName, domiciliario de Tetsu Burger 🍔. Tu pedido ya está listo. $msg")}';
    return {
      'tel': 'tel:+$phone',
      'message': wa(
        'Estoy encargado de llevártelo. ¿Alguna indicación adicional para encontrar tu dirección?',
      ),
      'location': wa(
        '¿Podrías compartirme tu ubicación por WhatsApp, preferiblemente en tiempo real? ¡Muchas gracias!',
      ),
    };
  }

  bool finished(dynamic j) => ['Entregado', 'Cancelado'].contains(j['stage']);
  Future<void> join() async {
    if (activating || busy) return;
    code = labCode(field.text);
    if (code == null) {
      setState(() => error = 'Ingresa los seis dígitos.');
      return;
    }
    if (['pending', 'ios-pending'].contains(widget.push.status) &&
        widget.code == null) {
      await activateAlerts();
    }
    if (!mounted) return;
    await run('join', extra: enrollment);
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
    if (widget.code == null && gps == null && mounted && data != null) {
      await toggleGps();
    }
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
        page = 0;
        phone = null;
        seen.clear();
        firstSnapshot = true;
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
        if (j['stage'] == 'Asignado' &&
            j['driver'] == result['me'] &&
            j['received'] != true) {
          if (seen.add(j['id'].toString() + j['rev'].toString()) &&
              (WidgetsBinding.instance.lifecycleState ==
                      AppLifecycleState.resumed ||
                  (widget.push.isIOS && widget.push.deviceId == null)) &&
              (!firstSnapshot || widget.code == null)) {
            unawaited(
              widget.push.alert(
                'lab:${result["id"]}:${j["id"]}:${j["rev"]}',
                lab: true,
                remote:
                    result['drivers']?[result['me']]?['pushStatus'] ==
                        'ios-pwa' ||
                    (widget.push.isIOS &&
                        result['drivers']?[result['me']]?['alerts'] == true &&
                        widget.push.deviceId == null),
              ),
            );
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
            locationSettings: defaultTargetPlatform == TargetPlatform.iOS
                ? AppleSettings(
                    accuracy: LocationAccuracy.high,
                    activityType: ActivityType.automotiveNavigation,
                    distanceFilter: 0,
                    allowBackgroundLocationUpdates: true,
                    showBackgroundLocationIndicator: true,
                  )
                : AndroidSettings(
                    intervalDuration: const Duration(seconds: 1),
                    accuracy: LocationAccuracy.high,
                    foregroundNotificationConfig:
                        const ForegroundNotificationConfig(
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
          height: MediaQuery.sizeOf(context).height * .43,
          child: ClipRRect(
            borderRadius: BorderRadius.circular(18),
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
                      color: const Color(0xff365cff),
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
        ),
        const Text('© OpenStreetMap contributors'),
      ],
    );
  }

  Widget card(Map job) {
    final visible = route != null && routeJob == job['id'];
    final action = const {
      'Listo': 'accept',
      'Asignado': 'accept',
      'Aceptado': 'depart',
      'En camino': 'deliver',
    }[job['stage']];
    return LabOrderCard(
      job: job,
      map: visible && action != null ? drawRoute(route!) : null,
      contact: action != null && job['driver'] != null
          ? StopCard(
              name: 'Cliente de prueba',
              address: job['address'],
              links: contact,
              configure: choosePhone,
              routeVisible: visible,
              routeBusy: busy && !visible,
              route: () {
                if (visible) {
                  setState(() {
                    route = null;
                    routeJob = null;
                  });
                } else {
                  run('route', job: job);
                }
              },
            )
          : null,
      onPressed: busy || action == null ? null : () => run(action, job: job),
      label: switch (action) {
        'accept' => 'Aceptar pedido',
        'depart' => 'En camino',
        'deliver' => 'Pedido entregado',
        _ => null,
      },
    );
  }

  final offsets = <String, int>{};
  List<Widget> dayGroups() {
    final groups = <String, List<dynamic>>{};
    for (final j in data!['jobs']) {
      if (!finished(j)) continue;
      final key =
          DateTime.tryParse(j['finishedAt'] ?? j['created'] ?? '')
              ?.toUtc()
              .subtract(const Duration(hours: 5))
              .toIso8601String()
              .substring(0, 10) ??
          'Sin fecha';
      (groups[key] ??= []).add(j);
    }
    return (groups.keys.toList()..sort((a, b) => b.compareTo(a))).map((day) {
      final items = groups[day]!;
      final start = (offsets[day] ?? 0) >= items.length ? 0 : offsets[day] ?? 0;
      return ExpansionTile(
        key: ValueKey(day),
        initiallyExpanded: day == groups.keys.first,
        title: Text(day),
        subtitle: Text(
          '${items.length} finalizados · ${items.where((j) => j["stage"] == "Entregado").length} entregados',
        ),
        children: [
          for (final j in items.skip(start).take(10)) card(j),
          if (start > 0)
            TextButton(
              onPressed: () => setState(() => offsets[day] = start - 10),
              child: const Text('Anterior'),
            ),
          if (start + 10 < items.length)
            TextButton(
              onPressed: () => setState(() => offsets[day] = start + 10),
              child: const Text('Siguientes 10'),
            ),
        ],
      );
    }).toList();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: AppBar(
      centerTitle: false,
      title: const FittedBox(fit: BoxFit.scaleDown, child: BrandMark(size: 36)),
    ),
    bottomNavigationBar: data == null
        ? null
        : DispatchNav(page, (i) => setState(() => page = i)),
    body: SafeArea(
      child: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680),
          child: ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (data != null)
                LabSessionCard(
                  title: page == 0
                      ? 'Pedidos'
                      : page == 1
                      ? 'Historial'
                      : driverName,
                  code: code ?? '',
                  gps: gpsText,
                  gpsRunning: gps != null,
                  remote: widget.push.deviceId != null,
                  local: widget.push.isIOS && widget.push.local == 'granted',
                  onGps: toggleGps,
                  onAlerts: () => setState(() => page = 2),
                ),
              if (data == null || page == 2) alerts(),
              if (busy && data == null) const LinearProgressIndicator(),
              if (error.isNotEmpty)
                Container(
                  padding: const EdgeInsets.all(14),
                  margin: const EdgeInsets.only(bottom: 12),
                  decoration: BoxDecoration(
                    color: const Color(0xffffece9),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Text(
                    error,
                    style: const TextStyle(color: Color(0xff9e3027)),
                  ),
                ),
              if (data == null) ...[
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        const Text(
                          'Código de seis dígitos',
                          style: TextStyle(
                            fontWeight: FontWeight.bold,
                            fontSize: 20,
                          ),
                        ),
                        const Text(
                          'Prueba aislada · Sin cambios en caja ni inventario',
                        ),
                        const Padding(
                          padding: EdgeInsets.symmetric(vertical: 12),
                          child: Text(
                            'Al entrar compartes GPS durante el ensayo, incluso en segundo plano. Sal para detenerlo.',
                          ),
                        ),
                        TextField(
                          controller: field,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            letterSpacing: 6,
                            fontSize: 20,
                          ),
                          keyboardType: TextInputType.number,
                          maxLength: 6,
                          decoration: const InputDecoration(
                            prefixIcon: Icon(Icons.pin_outlined),
                            labelText: 'Código de la sesión',
                          ),
                        ),
                        FilledButton(
                          onPressed: busy || activating ? null : join,
                          child: const Text('Entrar a la prueba'),
                        ),
                        OutlinedButton.icon(
                          onPressed: busy ? null : scan,
                          icon: const Icon(Icons.qr_code),
                          label: const Text('Leer QR'),
                        ),
                      ],
                    ),
                  ),
                ),
              ] else if (page == 1) ...[
                if (!(data!['jobs'] as List).any(finished))
                  const Text('Aún no hay entregas finalizadas.'),
                ...dayGroups(),
              ] else if (page == 0) ...[
                if ((data!['jobs'] as List).every(finished))
                  const Text('Esperando pedidos…'),
                for (final j in data!['jobs'])
                  if (!finished(j)) card(j),
              ] else ...[
                Card(
                  child: ListTile(
                    leading: const Icon(Icons.phone_outlined),
                    title: const Text('Contacto de prueba'),
                    subtitle: Text(phone ?? 'Solo durante esta sesión'),
                    onTap: choosePhone,
                    trailing: const Icon(Icons.edit_outlined),
                  ),
                ),
                const Padding(
                  padding: EdgeInsets.all(12),
                  child: Text(
                    'El GPS continúa en segundo plano hasta salir de la prueba.',
                    style: TextStyle(fontSize: 13),
                  ),
                ),
                Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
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
                                        onPressed: () =>
                                            Navigator.pop(ctx, false),
                                        child: const Text('No'),
                                      ),
                                      TextButton(
                                        onPressed: () =>
                                            Navigator.pop(ctx, true),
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

                OutlinedButton(
                  onPressed: () => Navigator.pop(context),
                  child: const Text('Salir de la prueba'),
                ),
              ],
            ],
          ),
        ),
      ),
    ),
  );
}
