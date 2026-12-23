import '../deliveries/dispatch_ui.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'navigation_links.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:latlong2/latlong.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../core/driver_api.dart';
import '../deliveries/delivery.dart';
import '../location/location_sharing.dart';

void openPhone(String phone, void Function(String message) notice) async {
  final normalized = phone.replaceAll(RegExp(r'[^0-9+]'), '');
  if (normalized.isEmpty ||
      !await launchUrl(Uri(scheme: 'tel', path: normalized))) {
    notice('No se pudo abrir el teléfono.');
  }
}

List<LatLng> decodePolyline(String encoded) {
  if (encoded.length > 100000) return const [];
  var index = 0;
  var latitude = 0;
  var longitude = 0;
  final points = <LatLng>[];

  int next() {
    var shift = 0;
    var result = 0;
    while (index < encoded.length && shift <= 30) {
      final unit = encoded.codeUnitAt(index++) - 63;
      if (unit < 0 || unit > 63) throw const FormatException();
      result |= (unit & 31) << shift;
      if (unit < 32) return result.isOdd ? ~(result >> 1) : result >> 1;
      shift += 5;
    }
    throw const FormatException();
  }

  try {
    while (index < encoded.length) {
      latitude += next();
      longitude += next();
      if (latitude.abs() > 9000000 || longitude.abs() > 18000000) {
        return const [];
      }
      points.add(LatLng(latitude / 100000, longitude / 100000));
    }
    return points;
  } on FormatException {
    return const [];
  }
}

class RouteScreen extends ConsumerStatefulWidget {
  const RouteScreen({
    super.key,
    required this.order,
    required this.api,
    required this.gps,
  });
  final Delivery order;
  final DriverApi api;
  final LocationSharing gps;

  @override
  ConsumerState<RouteScreen> createState() => _RouteScreenState();
}

class _RouteScreenState extends ConsumerState<RouteScreen> {
  late Future<_RouteDetails> route = _load();
  DateTime? lastRequest;

  Future<void> _gpsRoute() async {
    try {
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever) {
        _notice('Permite el GPS para calcular el recorrido.');
        return;
      }
      final pos = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          timeLimit: Duration(seconds: 10),
        ),
      );
      if (mounted) setState(() => route = _load(pos));
    } catch (_) {
      _notice('No se pudo leer el GPS. Verifica los permisos.');
    }
  }

  Future<_RouteDetails> _load([Position? origin]) async {
    lastRequest = DateTime.now();
    final value = await widget.api.call(
      origin == null ? 'GET' : 'POST',
      'deliveries/${widget.order.id}/route',
      body: origin == null
          ? null
          : {'latitude': origin.latitude, 'longitude': origin.longitude},
    );
    return _RouteDetails(value as Map<String, dynamic>);
  }

  void _reload() {
    if (lastRequest != null &&
        DateTime.now().difference(lastRequest!) < const Duration(seconds: 30)) {
      _notice('Espera unos segundos antes de recalcular.');
      return;
    }
    setState(() => route = _load());
  }

  void _notice(String message) {
    if (mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    }
  }

  Future<void> _open(Uri uri) async {
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } on Exception {
      // Otra aplicación de mapas puede estar disponible.
    }
    _notice(
      'No se pudo abrir el mapa. Prueba otra opción o copia la dirección.',
    );
  }

  @override
  Widget build(BuildContext context) {
    final dashboard = ref.watch(dashboardProvider);
    final assigned = dashboard.value?.assigned
        .where((a) => a.id == widget.order.id)
        .firstOrNull;
    final failure = dashboard.error;
    if ((dashboard.hasValue &&
            (assigned?.id != widget.order.id ||
                assigned?.version != widget.order.version)) ||
        (failure is DriverFailure && failure.unauthorized)) {
      return Scaffold(
        appBar: AppBar(title: const Text('Ruta de entrega')),
        body: const Center(
          child: Text('El pedido ya no está asignado a este turno.'),
        ),
      );
    }
    return _layout(context);
  }

  Widget _layout(BuildContext context) => Scaffold(
    appBar: AppBar(
      title: const Text('Ruta de entrega'),
      actions: [
        IconButton(
          tooltip: 'Ocultar ruta',
          onPressed: () => Navigator.of(context).maybePop(),
          icon: const Icon(Icons.near_me),
        ),
      ],
    ),
    body: SafeArea(
      child: FutureBuilder<_RouteDetails>(
        future: route,
        builder: (context, snapshot) {
          final details = snapshot.data;
          final error = snapshot.error;
          final blocked =
              error is DriverFailure &&
              (error.unauthorized ||
                  error.status == 404 ||
                  error.status == 409);
          final customer =
              details?.target == 'CUSTOMER' ||
              (details?.target == null && widget.order.onTheWay);
          final navigation = blocked
              ? null
              : NavigationLinks.forStop(
                  customer: customer,
                  address: widget.order.address,
                  neighborhood: widget.order.neighborhood,
                  route: details?.navigationUrl,
                );
          return ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Text(
                !customer
                    ? 'Recoge el pedido en la cocina'
                    : 'Pedido #${widget.order.number}',
                style: Theme.of(context).textTheme.headlineSmall,
              ),
              const SizedBox(height: 10),
              if (snapshot.connectionState != ConnectionState.done)
                const LinearProgressIndicator(),
              if (snapshot.hasError)
                const Text('No se pudo actualizar la ruta.'),
              if (details?.warning case final warning?) Text(warning),
              if (details?.distanceMeters case final meters?)
                Text('${(meters / 1000).toStringAsFixed(1)} km estimados'),
              if (details?.durationSeconds case final seconds?)
                Text(
                  '${(seconds / 60).ceil()} min estimados · consultado a las ${TimeOfDay.fromDateTime(details!.receivedAt).format(context)}',
                ),
              const SizedBox(height: 16),
              ListenableBuilder(
                listenable: widget.gps,
                builder: (context, _) {
                  final lastSent = widget.gps.lastSent;

                  final points = details?.points ?? const <LatLng>[];
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(widget.gps.status),
                      if (lastSent != null)
                        Text(
                          'Última señal enviada a las ${TimeOfDay.fromDateTime(lastSent).format(context)}',
                        ),
                      if (!blocked && details?.destination != null) ...[
                        if (details?.pickup case final pickup?)
                          Text('Recogida · $pickup'),
                        const SizedBox(height: 12),
                        SizedBox(
                          height: (MediaQuery.sizeOf(context).height * .57)
                              .clamp(260.0, 620.0)
                              .toDouble(),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(22),
                            child: FlutterMap(
                              key: ValueKey(details!.receivedAt),
                              options: MapOptions(
                                initialCenter: details.destination!,
                                initialZoom: 16,
                                initialCameraFit: points.length < 2
                                    ? null
                                    : CameraFit.coordinates(
                                        coordinates: [
                                          ...points,
                                          details.destination!,
                                        ],
                                        padding: const EdgeInsets.all(28),
                                      ),
                              ),
                              children: [
                                TileLayer(
                                  urlTemplate:
                                      'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                                  userAgentPackageName:
                                      'com.tetsuburger.delivery',
                                ),
                                if (points.length > 1)
                                  PolylineLayer(
                                    polylines: [
                                      Polyline(
                                        points: points,
                                        color: const Color(0xffe75012),
                                        strokeWidth: 5,
                                      ),
                                    ],
                                  ),
                                MarkerLayer(
                                  markers: [
                                    if (widget.gps.position case final p?)
                                      Marker(
                                        point: LatLng(p.latitude, p.longitude),
                                        child: const CircleAvatar(
                                          backgroundColor: Colors.white,
                                          child: Icon(
                                            Icons.navigation,
                                            color: Colors.blue,
                                          ),
                                        ),
                                      ),
                                    if (points.isNotEmpty)
                                      Marker(
                                        point: points.first,
                                        child: const Icon(
                                          Icons.my_location,
                                          color: Colors.blue,
                                        ),
                                      ),
                                    Marker(
                                      point: details.destination!,
                                      alignment: Alignment.topCenter,
                                      width: 40,
                                      height: 40,
                                      child: const Icon(
                                        Icons.location_on,
                                        color: Colors.deepOrange,
                                        size: 40,
                                      ),
                                    ),
                                  ],
                                ),
                                RichAttributionWidget(
                                  attributions: [
                                    TextSourceAttribution(
                                      'OpenStreetMap contributors',
                                      onTap: () => _open(
                                        Uri.parse(
                                          'https://www.openstreetmap.org/copyright',
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ),
                        ),
                        if (customer)
                          StopCard(
                            name: widget.order.customerName ?? 'Cliente',
                            address: widget.order.address ?? '',
                            links: widget.order.contact,
                          ),
                        Text(
                          'Ruta · ${details.provider ?? "Solo se comparten coordenadas al calcular"}',
                        ),
                        FilledButton.icon(
                          onPressed: _gpsRoute,
                          icon: const Icon(Icons.route),
                          label: const Text('Trazar desde mi GPS'),
                        ),
                      ],
                    ],
                  );
                },
              ),
              const SizedBox(height: 20),
              if (navigation != null) ...[
                Card(
                  child: ListTile(
                    leading: const Icon(Icons.place_outlined),
                    title: Text(
                      customer ? 'Dirección de entrega' : 'Punto de recogida',
                    ),
                    subtitle: SelectableText(navigation.label),
                    trailing: IconButton(
                      tooltip: 'Copiar dirección',
                      icon: const Icon(Icons.copy_outlined),
                      onPressed: () async {
                        await Clipboard.setData(
                          ClipboardData(text: navigation.label),
                        );
                        _notice('Dirección copiada.');
                      },
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                if (navigation.coordinates == null)
                  const Text(
                    'Verifica el punto en el mapa antes de iniciar el viaje. La búsqueda usa la dirección escrita.',
                  ),
                const SizedBox(height: 12),
                if (defaultTargetPlatform == TargetPlatform.iOS)
                  FilledButton.icon(
                    onPressed: () => _open(navigation.apple),
                    icon: const Icon(Icons.map_outlined),
                    label: const Text('Ir con Apple Maps'),
                  ),
                FilledButton.icon(
                  onPressed: () => _open(navigation.waze),
                  icon: const Icon(Icons.navigation_outlined),
                  label: const Text('Ir con Waze'),
                ),
                OutlinedButton.icon(
                  onPressed: () => _open(navigation.google),
                  icon: const Icon(Icons.directions_outlined),
                  label: const Text('Abrir en Google Maps'),
                ),
                if (defaultTargetPlatform == TargetPlatform.android)
                  TextButton.icon(
                    onPressed: () => _open(navigation.android),
                    icon: const Icon(Icons.map_outlined),
                    label: const Text('Usar otra app de mapas'),
                  ),
              ] else
                Text(
                  blocked
                      ? 'Actualiza tus pedidos para confirmar la asignación.'
                      : 'Falta la dirección. Confírmala con el operador.',
                ),
              const SizedBox(height: 8),
              OutlinedButton(
                onPressed: _reload,
                child: const Text('Actualizar ruta'),
              ),
            ],
          );
        },
      ),
    ),
  );
}

class _RouteDetails {
  _RouteDetails(Map<String, dynamic> json)
    : target = json['target'] as String?,
      warning = json['warning'] as String?,
      distanceMeters = json['distanceMeters'] as num?,
      durationSeconds = json['durationSeconds'] as num?,
      pickup = json['pickupAddress'] as String?,
      provider = json['provider'] as String?,
      destination = json['destination'] == null
          ? null
          : LatLng(
              (json['destination']['latitude'] as num).toDouble(),
              (json['destination']['longitude'] as num).toDouble(),
            ),
      points = json['path'] is List
          ? (json['path'] as List)
                .map(
                  (p) => LatLng(
                    (p[0] as num).toDouble(),
                    (p[1] as num).toDouble(),
                  ),
                )
                .toList()
          : decodePolyline((json['encodedPolyline'] as String?) ?? ''),
      navigationUrl = _mapsUrl(json['navigationUrl']);

  static Uri? _mapsUrl(dynamic value) {
    final uri = value is String ? Uri.tryParse(value) : null;
    if (uri == null ||
        uri.scheme != 'https' ||
        uri.userInfo.isNotEmpty ||
        !{'www.google.com', 'maps.google.com'}.contains(uri.host) ||
        !uri.path.startsWith('/maps')) {
      return null;
    }
    return uri;
  }

  final String? target;
  final String? warning;
  final num? distanceMeters;
  final num? durationSeconds;
  final String? pickup;
  final String? provider;
  final LatLng? destination;
  final List<LatLng> points;
  final Uri? navigationUrl;
  final DateTime receivedAt = DateTime.now();
}
