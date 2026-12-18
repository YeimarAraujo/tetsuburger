import 'dart:async';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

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
    if (gps.sharing || lastActive != null || pending != null) {
      notice('Termina tu entrega y detén el GPS real antes de probar.');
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

  Future<void> contactAction(String link) async {
    final uri = Uri.tryParse(link);
    if (uri == null ||
        !(uri.scheme == 'tel' ||
            (uri.scheme == 'https' && uri.host == 'wa.me'))) {
      return;
    }
    try {
      if (await launchUrl(uri, mode: LaunchMode.externalApplication)) return;
    } catch (_) {}
    notice('No se pudo abrir la aplicación de contacto.');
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
    poll = Timer.periodic(const Duration(seconds: 20), (_) {
      if (foreground) unawaited(refresh());
    });
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      unawaited(refresh(initial: true));
      unawaited(enablePush(ask: false));
    });
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    foreground = state == AppLifecycleState.resumed;
    if (foreground) unawaited(refresh());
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
      notice(
        order.requiresOperator
            ? 'Entregado. Falta confirmar el recaudo en caja.'
            : 'Entrega confirmada.',
      );
      if (mounted) setState(() => page = 1);
      if (mounted) ref.invalidate(historyProvider);
    } on DriverFailure catch (error) {
      if (!error.retryable) rethrow;
      notice('Entrega pendiente de sincronización.');
    }
  });

  Future<void> enablePush({required bool ask}) async {
    try {
      final value = await push.start(requestPermission: ask);
      if (mounted) setState(() => pushReady = value);
      if (ask && !value) {
        notice('Las notificaciones no están habilitadas en este dispositivo.');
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
    ref.listen(dashboardProvider, (_, next) {
      if (next.hasError && next.error is DriverFailure) {
        if ((next.error as DriverFailure).unauthorized) {
          lastActive = null;
          gps.reconcile(null);
        }
      }
      if (next is AsyncData<DashboardData>) {
        final data = next.value;
        final incoming = [
          ...data.assigned.where((j) => !j.received && !j.accepted),
          ...data.offers,
        ].where((j) => seen.add(j.id)).toList();
        if (incoming.isNotEmpty && foreground) {
          unawaited(ring());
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
          available: data.driver.available && data.driver.tracking,
        );
      }
    });
    return Scaffold(
      appBar: AppBar(
        title: const BrandMark(),
        actions: [
          IconButton(
            tooltip: 'Actualizar turno',
            onPressed: () => refresh(),
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: page,
        onDestinationSelected: (index) {
          if (index == 1) ref.invalidate(historyProvider);
          setState(() => page = index);
        },
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.delivery_dining_outlined),
            label: 'Pedidos',
          ),
          NavigationDestination(
            icon: Icon(Icons.receipt_long_outlined),
            label: 'Historial',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline),
            label: 'Perfil',
          ),
        ],
      ),
      body: SafeArea(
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
    );
  }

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
          Material(
            color: const Color(0xff202925),
            borderRadius: BorderRadius.circular(24),
            child: Padding(
              padding: const EdgeInsets.all(20),
              child: DefaultTextStyle(
                style: const TextStyle(color: Colors.white, fontSize: 16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Tu turno',
                      style: TextStyle(
                        color: Color(0xffffa669),
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      data.driver.name,
                      style: const TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 10),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: Text(
                        data.driver.available
                            ? 'Disponible para pedidos'
                            : 'Fuera de turno',
                        style: const TextStyle(color: Colors.white),
                      ),
                      value: data.driver.available,
                      onChanged:
                          busy ||
                              (!data.driver.dispatchEnabled &&
                                  !data.driver.available)
                          ? null
                          : (available) => action(() async {
                              if (!available) await gps.stop();
                              await api.call(
                                'PATCH',
                                'availability',
                                body: {'available': available},
                              );
                            }),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 16),
          if (!data.driver.dispatchEnabled)
            const _Banner('El despacho está desactivado por administración.'),
          if (pending != null)
            const _Banner('Entrega pendiente de sincronización.'),
          Text(connected ? '● En vivo' : 'Sincronización periódica'),
          if (data.driver.available &&
              data.driver.tracking &&
              AppConfig.gpsEnabled)
            ListenableBuilder(
              listenable: gps,
              builder: (context, _) => SwitchListTile(
                title: Text(gps.status),
                subtitle: const Text(
                  "GPS de turno · también en segundo plano si el dispositivo lo permite",
                ),
                value: gps.sharing,
                onChanged: pending != null || busy
                    ? null
                    : (value) =>
                          action(() => value ? gps.start(active) : gps.stop()),
              ),
            ),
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
                  available: data.driver.available && data.driver.tracking,
                );
              },
            ),
          if (active != null) _active(active),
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
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 12),
          _OrderTitle(order),
          if (!order.accepted)
            FilledButton.icon(
              onPressed: busy ? null : () => accept(order),
              icon: const Icon(Icons.check),
              label: const Text("Aceptar pedido"),
            ),
          if (order.customerName != null) Text(order.customerName!),
          if (order.address != null) Text(order.address!),
          if (order.reference != null) Text(order.reference!),
          if (order.paymentMethod != null)
            Text('Pago · ${order.paymentMethod}'),
          if (order.requiresOperator)
            const Text(
              'Entrega el efectivo en caja para que el operador confirme el pedido.',
            ),
          if ((order.cash ?? 0) > 0)
            Text('Por recaudar · ${money(order.cash)}'),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton.icon(
                onPressed: () => Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) =>
                        RouteScreen(order: order, api: api, gps: gps),
                  ),
                ),
                icon: const Icon(Icons.map_outlined),
                label: const Text('Ver ruta'),
              ),
              if (order.contact case final c?) ...[
                OutlinedButton.icon(
                  onPressed: () => contactAction(c['tel']!),
                  icon: const Icon(Icons.call_outlined),
                  label: const Text('Llamar'),
                ),
                OutlinedButton.icon(
                  onPressed: () => contactAction(c['message']!),
                  icon: const Icon(Icons.chat_bubble_outline),
                  label: const Text('WhatsApp'),
                ),
                OutlinedButton.icon(
                  onPressed: () => contactAction(c['location']!),
                  icon: const Icon(Icons.share_location),
                  label: const Text('Pedir ubicación'),
                ),
              ] else
                const Text("Teléfono inválido o ausente. Consulta al negocio."),
            ],
          ),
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
      OutlinedButton.icon(
        onPressed: () => openLab(),
        icon: const Icon(Icons.science_outlined),
        label: const Text('Modo prueba · código o QR'),
      ),
      if (driver != null)
        Text(driver.available ? 'Disponible' : 'Fuera de turno'),
      const SizedBox(height: 20),
      if (AppConfig.pushConfigured)
        OutlinedButton.icon(
          onPressed: pushReady ? null : () => enablePush(ask: true),
          icon: const Icon(Icons.notifications_outlined),
          label: Text(
            pushReady ? 'Notificaciones activadas' : 'Activar notificaciones',
          ),
        ),
      if (AppConfig.gpsEnabled)
        const Text('Puedes compartir la ubicación desde un pedido asignado.'),
      const SizedBox(height: 16),
      const Text(
        'Para cambios de cuenta, contacta al administrador de Tetsu Burger.',
      ),
      const SizedBox(height: 16),
      OutlinedButton(
        onPressed: busy ? null : signOut,
        child: const Text('Cerrar sesión'),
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

class _History extends ConsumerWidget {
  const _History();

  @override
  Widget build(BuildContext context, WidgetRef ref) => ref
      .watch(historyProvider)
      .when(
        data: (orders) => RefreshIndicator(
          onRefresh: () async => ref.refresh(historyProvider.future),
          child: ListView(
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.all(18),
            children: [
              Text(
                'Últimas 50 · ${orders.length} entregas',
                style: Theme.of(context).textTheme.titleLarge,
              ),
              const SizedBox(height: 12),
              Text(
                'Tarifas · ${money(orders.fold<num>(0, (n, o) => n + (o.rate ?? 0)))}',
              ),
              if (orders.isEmpty)
                const _Banner('Todavía no tienes entregas registradas.'),
              for (final order in orders)
                Card.outlined(
                  child: ListTile(
                    title: Text(
                      'Pedido #${order.number} · ${order.neighborhood}',
                    ),
                    subtitle: Text(
                      [
                        if (order.deliveredAt != null)
                          '${MaterialLocalizations.of(context).formatCompactDate(order.deliveredAt!.toLocal())} · ${TimeOfDay.fromDateTime(order.deliveredAt!.toLocal()).format(context)}',
                        if (order.seconds != null)
                          '${(order.seconds! / 60).ceil()} min',
                        order.pendingCash ? 'Pendiente de caja' : 'Entregado',
                      ].join('\n'),
                    ),
                    trailing: Text(money(order.rate)),
                  ),
                ),
            ],
          ),
        ),
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (error, _) => ListView(
          padding: const EdgeInsets.all(18),
          children: [
            _Banner(
              error is DriverFailure
                  ? error.message
                  : 'No fue posible cargar el historial.',
            ),
            OutlinedButton(
              onPressed: () => ref.invalidate(historyProvider),
              child: const Text('Reintentar'),
            ),
          ],
        ),
      );
}
