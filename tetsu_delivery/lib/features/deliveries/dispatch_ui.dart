import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

class DispatchNav extends StatelessWidget {
  const DispatchNav(this.index, this.select, {super.key, this.route});
  final int index;
  final VoidCallback? route;
  final ValueChanged<int> select;
  @override
  Widget build(BuildContext context) => NavigationBar(
    selectedIndex: route != null && index > 0 ? index + 1 : index,
    onDestinationSelected: (i) {
      if (route != null && i == 1) {
        route!();
        return;
      }
      select(route != null && i > 1 ? i - 1 : i);
    },
    destinations: [
      const NavigationDestination(
        icon: Icon(Icons.delivery_dining_outlined),
        selectedIcon: Icon(Icons.delivery_dining),
        label: 'Pedidos',
      ),
      if (route != null)
        const NavigationDestination(
          icon: Icon(Icons.route_outlined),
          label: 'Mi ruta',
        ),
      const NavigationDestination(
        icon: Icon(Icons.receipt_long_outlined),
        selectedIcon: Icon(Icons.receipt_long),
        label: 'Historial',
      ),
      const NavigationDestination(
        icon: Icon(Icons.person_outline),
        selectedIcon: Icon(Icons.person),
        label: 'Perfil',
      ),
    ],
  );
}

class StopCard extends StatelessWidget {
  const StopCard({
    super.key,
    required this.name,
    required this.address,
    this.links,
    this.route,
    this.routeVisible = false,
    this.routeBusy = false,
    this.configure,
  });
  final String name, address;
  final Map? links;
  final VoidCallback? route, configure;
  final bool routeVisible, routeBusy;
  @override
  Widget build(BuildContext context) {
    Widget action(String key, String label, IconData icon) =>
        IconButton.filledTonal(
          tooltip: label,
          style: IconButton.styleFrom(
            backgroundColor: const Color(0xffffeee5),
            foregroundColor: const Color(0xffb43b08),
          ),
          onPressed: links?[key] == null
              ? configure
              : () async {
                  final u = Uri.tryParse(links![key] as String);
                  if (u == null ||
                      !(u.scheme == 'tel' ||
                          (u.scheme == 'https' && u.host == 'wa.me'))) {
                    return;
                  }
                  try {
                    if (await launchUrl(
                      u,
                      mode: LaunchMode.externalApplication,
                    )) {
                      return;
                    }
                  } catch (_) {}
                  if (context.mounted) {
                    ScaffoldMessenger.of(context).showSnackBar(
                      const SnackBar(
                        content: Text('No se pudo abrir la aplicación.'),
                      ),
                    );
                  }
                },
          icon: Icon(icon, size: 19),
        );
    return Container(
      margin: const EdgeInsets.symmetric(vertical: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        border: Border.all(color: const Color(0xffffd2bc)),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const CircleAvatar(
                radius: 18,
                backgroundColor: Color(0xffffeee5),
                child: Icon(Icons.person_outline, color: Color(0xffbb4108)),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      name,
                      style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 15,
                      ),
                    ),
                    Text(
                      address,
                      style: const TextStyle(
                        fontSize: 13,
                        color: Color(0xff58616c),
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Wrap(
            crossAxisAlignment: WrapCrossAlignment.center,
            children: [
              if (route != null)
                IconButton.filled(
                  tooltip: routeVisible ? 'Ocultar ruta' : 'Ver ruta',
                  onPressed: routeBusy ? null : route,
                  isSelected: routeVisible,
                  style: IconButton.styleFrom(
                    foregroundColor: Colors.white,
                    backgroundColor: const Color(0xffe75012),
                  ),
                  icon: const Icon(Icons.near_me_outlined),
                  selectedIcon: const Icon(Icons.near_me),
                ),
              action('tel', 'Llamar', Icons.call_outlined),
              action('message', 'WhatsApp', Icons.chat_bubble_outline),
              action('location', 'Pedir ubicación', Icons.share_location),
            ],
          ),
          if (links == null)
            Text(
              configure == null
                  ? 'Sin teléfono válido'
                  : 'Elige un teléfono de prueba al tocar un icono.',
              style: Theme.of(context).textTheme.bodySmall,
            ),
        ],
      ),
    );
  }
}

String? testPhone(String input) {
  final raw = input.replaceAll(RegExp(r'[\s()\-]'), '');
  final m = RegExp(r'^(?:\+?57)?(3\d{9})$').firstMatch(raw);
  return m == null ? null : '57${m[1]}';
}
