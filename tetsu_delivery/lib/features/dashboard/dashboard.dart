import 'dart:async';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:flutter/services.dart';
import '../deliveries/dispatch_ui.dart';
import 'package:geolocator/geolocator.dart';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

import '../../core/config.dart';
import '../../core/driver_api.dart';
import '../authentication/login.dart';
import '../deliveries/completion_queue.dart';
import '../deliveries/delivery.dart';
import '../location/location_sharing.dart';
import '../navigation/route_screen.dart';
import '../notifications/driver_push.dart';
import '../lab/lab_screen.dart';

part 'shift_cards.dart';

class DriverDashboard extends ConsumerStatefulWidget {
  const DriverDashboard({super.key, required this.userId, this.email});
  final String userId;
  final String? email;

  @override
  ConsumerState<DriverDashboard> createState() => _DriverDashboardState();
}

class _DriverDashboardState extends ConsumerState<DriverDashboard>
    with WidgetsBindingObserver {
  late final DriverApi api = ref.read(driverApiProvider);
  late final CompletionQueue queue = CompletionQueue(api, widget.userId);
  late final LocationSharing gps = LocationSharing(api);
  final seen = <String>{};
  RealtimeChannel? channel;
  bool connected = false, queued = false;
  String? selected;
  late final DriverPush push = DriverPush(api, (id, open) {
    if (!mounted) return;
    if (open) {
      if (id != null) seen.add(id);
      setState(() {
        selected = id;
        page = 0;
      });
      Navigator.of(context).popUntil((r) => r.isFirst);
    }
    signal();
  });
  bool labOpen = false;
  Future<void> openLab([String? code]) async {
    if (!mounted || labOpen) return;
    if (code != null && ref.read(dashboardProvider).value == null) {
      try {
        await ref.read(dashboardProvider.future);
      } catch (_) {
        return;
      }
      if (!mounted || labOpen) return;
    }
    if (ref.read(dashboardProvider).value?.driver.available != false ||
        gps.sharing ||
        lastActive != null ||
        pending != null) {
      notice('Termina tu entrega y sal del turno real antes de probar.');
      return;
    }
    labOpen = true;
    try {
      await Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) =>
              LabScreen(api: api, push: push, code: code, ring: ring),
        ),
      );
    } finally {
      labOpen = false;
      if (mounted) {
        setState(() => pushReady = push.deviceId != null);
        signal();
      }
    }
  }

  void signal() {
    if (!mounted) return;
    if (busy || refreshing) {
      queued = true;
      return;
    }
    unawaited(refresh());
  }

  Future<void> ring() async {
    try {
      await const MethodChannel('tetsu/alert').invokeMethod('ring');
    } catch (_) {
      await SystemSound.play(SystemSoundType.alert);
    }
  }

  late final Timer poll;
  bool busy = false;
  bool refreshing = false;
  bool foreground = true;
  bool pushReady = false;
  CompletionIntent? pending;
  Delivery? lastActive;
  int page = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    push.onLab = (code, noticeId, open) {
      unawaited(
        api
            .call(
              'POST',
              'lab',
              body: {
                'role': 'driver',
                'code': code,
                'action': 'ack',
                'notice': noticeId,
              },
            )
            .catchError((_) {
              return null;
            }),
      );
      if (open) unawaited(openLab(code));
    };
    if (AppConfig.supabaseUrl.isNotEmpty) {
      channel = Supabase.instance.client
          .channel('shift-${widget.userId}')
          .onPostgresChanges(
            event: PostgresChangeEvent.all,
            schema: 'public',
            table: 'delivery_signals',
            filter: PostgresChangeFilter(
              type: PostgresChangeFilterType.eq,
              column: 'user_id',
              value: widget.userId,
            ),
            callback: (_) => signal(),
          )
          .subscribe((state, error) {
            if (mounted) {
              setState(
                () => connected = state == RealtimeSubscribeStatus.subscribed,
              );
              if (connected) signal();
            }
          });
    }
    poll = Timer.periodic(const Duration(seconds: 20), (timer) {
      if (foreground) unawaited(refresh());
      if (foreground && push.isIOS && timer.tick % 3 == 0) {
        unawaited(enablePush(ask: false));
      }
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(enablePush(ask: false));
      unawaited(refresh(initial: true));
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    foreground = state == AppLifecycleState.resumed;
    if (foreground) {
      unawaited(refresh());
      if (push.isIOS) unawaited(enablePush(ask: false));
    }
  }

  Future<void> refresh({bool initial = false}) async {
    if (!mounted || refreshing || busy) return;
    refreshing = true;
    try {
      final intent = await queue.read();
      if (!mounted) return;
      setState(() => pending = intent);
      if (intent != null) {
        try {
          await queue.sync(intent);
          if (mounted) ref.invalidate(historyProvider);
          notice('Entrega sincronizada. Consulta el estado en Historial.');
          if (mounted) setState(() => page = 1);
        } on DriverFailure catch (error) {
          if (!error.retryable && error.status != 401) notice(error.message);
        }
        final current = await queue.read();
        if (mounted) setState(() => pending = current);
      }
      if (mounted) {
        if (intent != null ||
            (!initial && !ref.read(dashboardProvider).isLoading)) {
          ref.invalidate(dashboardProvider);
        }
        await ref.read(dashboardProvider.future);
      }
    } on DriverFailure {
      // Riverpod retains the server failure for the dashboard.
    } catch (_) {
      notice('No se pudo actualizar el turno. Intenta de nuevo.');
    } finally {
      refreshing = false;
      if (queued && mounted) {
        queued = false;
        signal();
      }
    }
  }

  void notice(String message) {
    if (mounted) {
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(message)));
    }
  }

  Future<void> action(Future<void> Function() invoke) async {
    if (busy || refreshing) return;
    setState(() => busy = true);
    try {
      await invoke();
    } on DriverFailure catch (error) {
      notice(
        error.code == 'CASH_REQUIRES_STAFF'
            ? 'Confirma el recaudo con el equipo para cerrar este pedido.'
            : error.message,
      );
    } catch (_) {
      notice('No se pudo completar la acción. Intenta de nuevo.');
    } finally {
      if (mounted) {
        setState(() => busy = false);
        await refresh();
      }
    }
  }

  Future<void> accept(Delivery order) => action(() async {
    await api.call(
      'POST',
      'deliveries/${order.id}/accept',
      body: {'version': order.version},
    );
    notice('Pedido aceptado.');
  });

  Future<void> complete(Delivery order) => action(() async {
    await queue.save(order);
    try {
      await queue.sync(CompletionIntent(order.id, order.version));
      if (mounted) {
        unawaited(
          showDialog<void>(
            context: context,
            builder: (ctx) => AlertDialog(
              icon: const Icon(
                Icons.check_circle_rounded,
                size: 52,
                color: Colors.teal,
              ),
              title: Text('Pedido #${order.number} entregado'),
              content: Text(
                'Tarifa · ${money(order.rate)}${order.requiresOperator ? "\nFalta confirmar el recaudo en caja." : ""}',
                textAlign: TextAlign.center,
              ),
              actions: [
                FilledButton(
                  onPressed: () => Navigator.pop(ctx),
                  child: const Text('Ver historial'),
                ),
              ],
            ),
          ),
        );
      }
      if (mounted) setState(() => page = 1);
      if (mounted) ref.invalidate(historyProvider);
    } on DriverFailure catch (error) {
      if (!error.retryable) rethrow;
      notice('Entrega pendiente de sincronización.');
    }
  });

  Future<void> enablePush({required bool ask}) async {
    try {
      push.realtime = connected;
      final value = await push.start(requestPermission: ask);
      if (mounted) setState(() => pushReady = value);
      if (ask && !value) {
        notice(push.description);
      }
    } catch (_) {
      if (ask) notice('No se pudo activar el registro de notificaciones.');
    }
  }

  Future<void> signOut() => action(() async {
    if (await queue.read() != null) {
      throw const DriverFailure(
        'Espera a que se sincronice la entrega pendiente.',
      );
    }
    await api.call('PATCH', 'availability', body: {'available': false});
    await gps.stop();
    try {
      await push.disable();
    } catch (_) {
      notice('No se pudo confirmar la desvinculación de las notificaciones.');
    }
    await Supabase.instance.client.auth.signOut(scope: SignOutScope.local);
  });

  @override
  void dispose() {
    poll.cancel();
    if (channel != null) {
      unawaited(Supabase.instance.client.removeChannel(channel!));
    }
    WidgetsBinding.instance.removeObserver(this);
    gps.dispose();
    unawaited(push.stop());
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final snapshot = ref.watch(dashboardProvider);
    final current = snapshot.value;
    final routeOrder =
        current?.assigned.where((o) => o.id == selected).firstOrNull ??
        current?.active;
    ref.listen(dashboardProvider, (_, next) {
      if (next.hasError && next.error is DriverFailure) {
        if ((next.error as DriverFailure).unauthorized) {
          lastActive = null;
          gps.reconcile(null);
        }
      }
      if (next is AsyncData<DashboardData>) {
        final data = next.value;
        final incoming =
            [
              ...data.assigned.where((j) => !j.received && !j.accepted),
              ...data.offers,
            ].where((j) {
              final opened = seen.remove(j.id);
              return seen.add(
                    '${j.id}:${data.offers.contains(j) ? "offer" : "assigned"}:${j.version}',
                  ) &&
                  !opened;
            }).toList();
        if (incoming.isNotEmpty && (foreground || push.isIOS)) {
          final first = incoming.first;
          final offer = data.offers.contains(first);
          if (foreground || push.deviceId == null) {
            unawaited(
              push.alert('${first.id}:${first.version}:$offer', offer: offer),
            );
          }
          if (!data.offers.contains(incoming.first)) {
            selected = incoming.first.id;
            page = 0;
          }
        }
        lastActive =
            data.assigned.where((o) => o.id == selected).firstOrNull ??
            data.active;
        gps.reconcile(
          lastActive,
          available:
              !labOpen &&
              AppConfig.gpsEnabled &&
              data.driver.available &&
              data.driver.tracking,
        );
      }
    });
    return Scaffold(
      appBar: AppBar(
        title: const FittedBox(fit: BoxFit.scaleDown, child: BrandMark()),
        actions: [
          IconButton(
            tooltip: 'Actualizar turno',
            onPressed: () => refresh(),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      bottomNavigationBar: DispatchNav(
        page,
        (index) {
          if (index == 1) ref.invalidate(historyProvider);
          setState(() => page = index);
        },
        route: routeOrder == null
            ? null
            : () => Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) =>
                      RouteScreen(order: routeOrder, api: api, gps: gps),
                ),
              ),
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680),
          child: SafeArea(
            child: switch (page) {
              1 => const _History(),
              2 => _profile(snapshot.value?.driver),
              _ => snapshot.when(
                skipError: false,
                data: _turn,
                loading: () => const Center(
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      CircularProgressIndicator(),
                      SizedBox(height: 16),
                      Text('Consultando tu turno…'),
                    ],
                  ),
                ),
                error: (error, _) => ListView(
                  padding: const EdgeInsets.all(20),
                  children: [
                    if (pending != null)
                      const _Banner('Entrega pendiente de sincronización.'),
                    _Banner(
                      error is DriverFailure
                          ? (error.status == null
                                ? error.message
                                : '${error.message} (HTTP ${error.status})')
                          : 'No pudimos cargar el estado del turno.',
                    ),
                    if (lastActive case final Delivery order
                        when error is DriverFailure && error.offline) ...[
                      _OrderTitle(order),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed:
                            busy || !order.canCompleteInApp || pending != null
                            ? null
                            : () => complete(order),
                        child: Text(
                          order.requiresOperator
                              ? 'Cierre a cargo del operador'
                              : 'Registrar entrega pendiente',
                        ),
                      ),
                    ],
                    OutlinedButton(
                      onPressed: refresh,
                      child: const Text('Reintentar'),
                    ),
                  ],
                ),
              ),
            },
          ),
        ),
      ),
    );
  }

  final inboxKey = GlobalKey();
  Widget _turn(DashboardData data) {
    final active =
        data.assigned.where((o) => o.id == selected).firstOrNull ?? data.active;
    final deliveries = [...data.assigned]
      ..sort(
        (a, b) => a.id == b.id
            ? 0
            : a.id == selected
            ? -1
            : b.id == selected
            ? 1
            : 0,
      );
    return RefreshIndicator(
      onRefresh: refresh,
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(18),
        children: [
          ListTile(
            contentPadding: EdgeInsets.zero,
            leading: const CircleAvatar(
              backgroundColor: _warmSurface,
              child: Icon(Icons.person_outline, color: _tangerine),
            ),
            title: Text(
              data.driver.name,
              style: const TextStyle(fontWeight: FontWeight.bold),
            ),
            subtitle: Text(
              connected ? 'En vivo' : 'Sincronización periódica',
              style: const TextStyle(fontSize: 11),
            ),
            trailing: Text(
              !data.driver.dispatchEnabled
                  ? 'Pausado'
                  : data.driver.available
                  ? '● Disponible'
                  : 'Fuera de turno',
              style: TextStyle(
                fontSize: 11,
                color: data.driver.available && data.driver.dispatchEnabled
                    ? Colors.teal
                    : _secondaryInk,
              ),
            ),
          ),
          Card.outlined(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 14),
              child: Column(
                children: [
                  if (data.driver.available &&
                      data.driver.tracking &&
                      AppConfig.gpsEnabled)
                    ListenableBuilder(
                      listenable: gps,
                      builder: (context, _) => ListTile(
                        contentPadding: EdgeInsets.zero,
                        dense: true,
                        onTap: Geolocator.openAppSettings,
                        leading: Icon(
                          Icons.gps_fixed,
                          color: gps.lastSent == null
                              ? Colors.deepOrange
                              : Colors.teal,
                        ),
                        title: const Text('Ubicación'),
                        subtitle: Text(gps.status),
                        trailing: gps.sharing || gps.starting
                            ? null
                            : Wrap(
                                children: [
                                  IconButton(
                                    tooltip: 'Reintentar GPS',
                                    onPressed: () => gps.start(active),
                                    icon: const Icon(Icons.refresh),
                                  ),
                                  IconButton(
                                    tooltip: 'Permisos',
                                    onPressed: Geolocator.openAppSettings,
                                    icon: const Icon(Icons.settings_outlined),
                                  ),
                                ],
                              ),
                      ),
                    )
                  else
                    ListTile(
                      contentPadding: EdgeInsets.zero,
                      leading: const Icon(Icons.gps_fixed),
                      title: const Text('Ubicación'),
                      subtitle: Text(
                        data.driver.available
                            ? 'Seguimiento pausado'
                            : 'GPS detenido',
                      ),
                      onTap: Geolocator.openAppSettings,
                      trailing: const Icon(Icons.chevron_right),
                    ),
                  const Divider(height: 1),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.notifications_none),
                    title: Text(push.isIOS ? 'Avisos locales' : 'Avisos'),
                    subtitle: Text(
                      pushReady ? 'Activados' : 'Revisar permisos',
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () => enablePush(ask: true),
                  ),
                  const Divider(height: 1),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    leading: const Icon(Icons.inventory_2_outlined),
                    title: const Text('Tu bandeja'),
                    subtitle: Text(
                      '${data.assigned.length} asignados · ${data.offers.length} disponibles · ${data.assigned.where((o) => !o.accepted).length} por aceptar',
                    ),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () {
                      final target = inboxKey.currentContext;
                      if (target != null) {
                        Scrollable.ensureVisible(
                          target,
                          duration: const Duration(milliseconds: 250),
                        );
                      }
                    },
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      data.driver.available
                          ? 'Disponible para pedidos'
                          : 'Fuera de turno',
                      style: const TextStyle(color: _ink),
                    ),
                    subtitle: data.driver.tracking && AppConfig.gpsEnabled
                        ? const Text(
                            'En turno compartes GPS incluso al salir de la app.',
                            style: TextStyle(
                              color: _secondaryInk,
                              fontSize: 12,
                            ),
                          )
                        : null,
                    value: data.driver.available,
                    onChanged:
                        busy ||
                            (!data.driver.dispatchEnabled &&
                                !data.driver.available)
                        ? null
                        : (available) => action(() async {
                            await api.call(
                              'PATCH',
                              'availability',
                              body: {'available': available},
                            );
                            if (!available) await gps.stop();
                          }),
                  ),
                ],
              ),
            ),
          ),
          SizedBox(key: inboxKey, height: 8),
          if (active != null) _active(active),
          const SizedBox(height: 16),
          if (!data.driver.dispatchEnabled)
            const _Banner('El despacho está desactivado por administración.'),
          if (pending != null)
            const _Banner('Entrega pendiente de sincronización.'),

          if (deliveries.length > 1)
            DropdownButton<String>(
              isExpanded: true,
              value: active?.id,
              items: deliveries
                  .map(
                    (o) => DropdownMenuItem(
                      value: o.id,
                      child: Text(
                        '#${o.number} · ${o.accepted ? "Aceptado" : "Pendiente"}',
                      ),
                    ),
                  )
                  .toList(),
              onChanged: (id) {
                setState(() => selected = id);
                gps.reconcile(
                  deliveries.firstWhere((o) => o.id == id),
                  available:
                      !labOpen &&
                      AppConfig.gpsEnabled &&
                      data.driver.available &&
                      data.driver.tracking,
                );
              },
            ),

          if (data.driver.dispatchEnabled && active == null) ...[
            Text(
              'Pedidos disponibles',
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 8),
            if (data.offers.isEmpty)
              _Banner(
                data.driver.available
                    ? 'Por ahora no hay pedidos disponibles.'
                    : 'Activa tu disponibilidad para recibir pedidos.',
              ),
            for (final order in data.offers)
              Card.outlined(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (order == data.offers.first)
                        const Text(
                          'Primero en la lista',
                          style: TextStyle(color: _tangerine, fontSize: 11),
                        ),
                      _OrderTitle(order),
                      if (order.distanceMeters case final meters?)
                        Text(
                          '${(meters / 1000).toStringAsFixed(1)} km estimados',
                        ),
                      const SizedBox(height: 12),
                      FilledButton(
                        onPressed: busy || pending != null
                            ? null
                            : () => accept(order),
                        child: const Text('Lo llevo yo'),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _preview(Delivery? order) {
    final p = order == null ? gps.position : null;
    final destination = order?.latitude != null && order?.longitude != null;
    final center = destination
        ? LatLng(order!.latitude!, order.longitude!)
        : p == null
        ? const LatLng(10.463, -73.253)
        : LatLng(p.latitude, p.longitude);
    return ClipRRect(
      borderRadius: BorderRadius.circular(20),
      child: SizedBox(
        height: 155,
        child: Stack(
          children: [
            FlutterMap(
              key: ValueKey(center),
              options: MapOptions(
                initialCenter: center,
                initialZoom: p == null && !destination ? 12 : 16,
                interactionOptions: const InteractionOptions(
                  flags: InteractiveFlag.none,
                ),
              ),
              children: [
                TileLayer(
                  urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                  userAgentPackageName: 'com.tetsuburger.delivery',
                ),
                if (destination || p != null)
                  MarkerLayer(
                    markers: [
                      Marker(
                        point: center,
                        child: Icon(
                          destination ? Icons.place : Icons.my_location,
                          color: _tangerine,
                          size: 28,
                        ),
                      ),
                    ],
                  ),
              ],
            ),
            const Positioned(
              bottom: 0,
              right: 0,
              child: ColoredBox(
                color: Colors.white,
                child: Text(
                  '© OpenStreetMap contributors',
                  style: TextStyle(fontSize: 10),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _active(Delivery order) => Card.outlined(
    child: Padding(
      padding: const EdgeInsets.all(16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            order.accepted
                ? (order.onTheWay ? 'En camino' : 'Aceptado')
                : 'Nueva asignación',
            style: Theme.of(context).textTheme.labelMedium,
          ),
          const SizedBox(height: 12),
          if (order.latitude != null && order.longitude != null)
            _preview(order),
          Container(
            padding: const EdgeInsets.all(16),
            margin: const EdgeInsets.only(bottom: 12),
            decoration: BoxDecoration(
              color: _warmSurface,
              borderRadius: BorderRadius.circular(17),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Pedido #${order.number} · ${order.neighborhood}',
                  style: const TextStyle(
                    color: _ink,
                    fontWeight: FontWeight.bold,
                  ),
                ),
                const SizedBox(height: 10),
                const Text('Tu tarifa', style: TextStyle(color: _secondaryInk)),
                Text(
                  money(order.rate),
                  style: const TextStyle(
                    color: _tangerine,
                    fontSize: 28,
                    fontWeight: FontWeight.w900,
                  ),
                ),
              ],
            ),
          ),
          if (!order.accepted)
            FilledButton.icon(
              onPressed: busy ? null : () => accept(order),
              icon: const Icon(Icons.check),
              label: const Text("Aceptar pedido"),
            ),
          if (order.items.isNotEmpty) ...[
            const Divider(),
            for (final item in order.items)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 4),
                child: Text(item),
              ),
            const Divider(),
          ],
          StopCard(
            name: order.customerName ?? 'Cliente',
            address: order.address ?? 'Dirección pendiente',
            links: order.contact,
            route: () => Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => RouteScreen(order: order, api: api, gps: gps),
              ),
            ),
          ),
          if (order.reference != null) Text(order.reference!),
          if (order.total != null)
            ListTile(
              dense: true,
              contentPadding: EdgeInsets.zero,
              title: const Text('Total del pedido'),
              trailing: Text(money(order.total)),
              subtitle: (order.transfer ?? 0) > 0
                  ? Text('Transferencia · ${money(order.transfer)}')
                  : null,
            ),
          if (order.paymentMethod != null)
            Text('Pago · ${order.paymentMethod}'),
          if (order.requiresOperator)
            const Text(
              'Entrega el efectivo en caja para que el operador confirme el pedido.',
            ),
          if ((order.cash ?? 0) > 0)
            ChangeCard(order.cash!, key: ValueKey((order.id, order.cash))),
          const SizedBox(height: 12),
          if (order.accepted)
            FilledButton(
              onPressed:
                  busy ||
                      !(order.canCompleteInApp || order.canReportHandoff) ||
                      pending != null
                  ? null
                  : () async {
                      final yes = await showDialog<bool>(
                        context: context,
                        builder: (context) => AlertDialog(
                          title: Text(
                            '¿Entregaste el pedido #${order.number}?',
                          ),
                          content: Text(
                            order.requiresOperator
                                ? 'El recaudo quedará pendiente de confirmación en caja.'
                                : 'Confirma solo si el cliente recibió el pedido.',
                          ),
                          actions: [
                            TextButton(
                              onPressed: () => Navigator.pop(context, false),
                              child: const Text('Volver'),
                            ),
                            FilledButton(
                              onPressed: () => Navigator.pop(context, true),
                              child: const Text('Confirmar entrega'),
                            ),
                          ],
                        ),
                      );
                      if (yes == true && mounted) await complete(order);
                    },
              child: Text(
                order.onTheWay ? 'Pedido entregado' : 'Esperando salida',
              ),
            ),
        ],
      ),
    ),
  );

  Widget _profile(Driver? driver) => ListView(
    padding: const EdgeInsets.all(18),
    children: [
      Text(
        driver?.name ?? 'Mi perfil',
        style: Theme.of(context).textTheme.headlineSmall,
      ),
      if (widget.email != null) Text(widget.email!),
      ListTile(
        tileColor: Colors.white,
        onTap: () => openLab(),
        leading: const Icon(Icons.science_outlined),
        title: const Text('Modo prueba · código o QR'),
      ),
      if (driver != null)
        Text(driver.available ? 'Disponible' : 'Fuera de turno'),
      const SizedBox(height: 20),
      if (push.isIOS) ...[
        Text(push.description),
        if (!pushReady)
          Text(push.hint, style: Theme.of(context).textTheme.bodySmall),
      ],
      ListTile(
        tileColor: Colors.white,
        onTap: pushReady ? null : () => enablePush(ask: true),
        leading: const Icon(Icons.notifications_outlined),
        title: Text(
          pushReady
              ? 'Notificaciones activadas'
              : push.isIOS && push.local == 'granted'
              ? 'Comprobar avisos'
              : 'Activar notificaciones',
        ),
      ),
      if (push.isIOS && push.local == 'denied')
        TextButton(
          onPressed: Geolocator.openAppSettings,
          child: const Text('Abrir ajustes'),
        ),
      if (AppConfig.gpsEnabled)
        const Text(
          'El GPS se activa durante el turno y se detiene al salir de servicio.',
        ),
      const SizedBox(height: 16),
      const Text(
        'Para cambios de cuenta, contacta al administrador de Tetsu Burger.',
      ),
      const SizedBox(height: 16),
      ListTile(
        tileColor: Colors.white,
        onTap: busy ? null : signOut,
        leading: const Icon(Icons.logout),
        title: const Text('Cerrar sesión'),
      ),
    ],
  );
}

String money(num? amount) {
  if (amount == null) return 'Tarifa pendiente';
  final digits = amount.round().toString().replaceAllMapped(
    RegExp(r'\B(?=(\d{3})+(?!\d))'),
    (_) => '.',
  );
  return '\$$digits';
}

class _OrderTitle extends StatelessWidget {
  const _OrderTitle(this.order);
  final Delivery order;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Text(
        'Pedido #${order.number}',
        style: Theme.of(
          context,
        ).textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w800),
      ),
      Text('${order.neighborhood} · ${money(order.rate)}'),
      if (order.orderStatus case final state?)
        Text(state.replaceAll('_', ' ').toLowerCase()),
    ],
  );
}

class _Banner extends StatelessWidget {
  const _Banner(this.message);
  final String message;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.all(16),
    margin: const EdgeInsets.only(bottom: 12),
    decoration: BoxDecoration(
      color: const Color(0xfff2eae2),
      borderRadius: BorderRadius.circular(14),
    ),
    child: Semantics(liveRegion: true, child: Text(message)),
  );
}

class _History extends ConsumerStatefulWidget {
  const _History();
  @override
  ConsumerState<_History> createState() => _HistoryState();
}

class _HistoryState extends ConsumerState<_History> {
  Timer? debounce;
  final search = TextEditingController();
  String q = '', day = '', state = 'all';
  int page = 0;
  @override
  void dispose() {
    debounce?.cancel();
    search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final provider = historyProvider((
      q: q,
      day: day,
      state: state,
      page: page,
    ));
    return RefreshIndicator(
      onRefresh: () async {
        ref.invalidate(provider);
      },
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(16),
        children: [
          Text('Historial', style: Theme.of(context).textTheme.headlineSmall),
          const SizedBox(height: 12),
          TextField(
            controller: search,
            maxLength: 90,
            decoration: const InputDecoration(
              counterText: '',
              prefixIcon: Icon(Icons.search),
              hintText: 'Número o barrio',
            ),
            onChanged: (v) {
              debounce?.cancel();
              debounce = Timer(
                const Duration(milliseconds: 250),
                () => setState(() {
                  q = v.trim();
                  page = 0;
                }),
              );
            },
          ),
          Wrap(
            spacing: 6,
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              OutlinedButton.icon(
                icon: const Icon(Icons.calendar_today, size: 16),
                label: Text(day.isEmpty ? 'Fecha' : day),
                onPressed: () async {
                  final d = await showDatePicker(
                    context: context,
                    firstDate: DateTime(2020),
                    lastDate: DateTime.now().add(const Duration(days: 1)),
                  );
                  if (mounted && d != null) {
                    setState(() {
                      day = d.toIso8601String().substring(0, 10);
                      page = 0;
                    });
                  }
                },
              ),
              DropdownButton<String>(
                value: state,
                items: const [
                  DropdownMenuItem(value: 'all', child: Text('Todas')),
                  DropdownMenuItem(
                    value: 'pending',
                    child: Text('Caja pendiente'),
                  ),
                  DropdownMenuItem(value: 'done', child: Text('Sin pendiente')),
                ],
                onChanged: (v) => setState(() {
                  state = v!;
                  page = 0;
                }),
              ),
              IconButton(
                tooltip: 'Restablecer',
                icon: const Icon(Icons.filter_alt_off_outlined),
                onPressed: () {
                  debounce?.cancel();
                  search.clear();
                  setState(() {
                    day = q = '';
                    state = 'all';
                    page = 0;
                  });
                },
              ),
            ],
          ),
          ref
              .watch(provider)
              .when(
                loading: () => const LinearProgressIndicator(),
                error: (e, st) => TextButton(
                  onPressed: () => ref.invalidate(provider),
                  child: const Text('Error al consultar · Reintentar'),
                ),
                data: (data) => Column(
                  children: [
                    Card(
                      child: ExpansionTile(
                        title: Text('${data.count} entregas'),
                        subtitle: Text('Tarifas · ${money(data.total)}'),
                        children: [_Earnings(data.daily)],
                      ),
                    ),
                    if (data.limited)
                      const Text(
                        'Consulta limitada a las últimas 50 entregas.',
                      ),
                    if (data.rows.isEmpty)
                      const _Banner('Sin entregas para esta consulta.'),
                    for (final order in data.rows)
                      Card.outlined(
                        child: ListTile(
                          title: Text(
                            'Pedido #${order.number} · ${order.neighborhood}',
                          ),
                          subtitle: Text(
                            [
                              if (order.deliveredAt != null)
                                '${MaterialLocalizations.of(context).formatCompactDate(order.deliveredAt!.toUtc().subtract(const Duration(hours: 5)))} · ${TimeOfDay.fromDateTime(order.deliveredAt!.toUtc().subtract(const Duration(hours: 5))).format(context)}',
                              if (order.seconds != null)
                                '${(order.seconds! / 60).ceil()} min',
                              order.pendingCash
                                  ? 'Pendiente de caja'
                                  : 'Entregado',
                            ].join('\n'),
                          ),
                          trailing: Text(money(order.rate)),
                        ),
                      ),
                    Wrap(
                      children: [
                        if (page > 0)
                          TextButton(
                            onPressed: () => setState(() => page--),
                            child: const Text('Anterior'),
                          ),
                        if ((page + 1) * 10 < data.count)
                          TextButton(
                            onPressed: () => setState(() => page++),
                            child: const Text('Siguientes 10'),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
        ],
      ),
    );
  }
}
