import 'package:flutter/material.dart';

const _green = Color(0xff127348);
const _orange = Color(0xffac3605);

class LabBadge extends StatelessWidget {
  const LabBadge(
    this.label, {
    super.key,
    this.icon,
    this.color = _orange,
    this.onTap,
  });
  final String label;
  final IconData? icon;
  final Color color;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Material(
    borderRadius: BorderRadius.circular(22),
    color: color == _orange
        ? const Color(0xfffff0e7)
        : color.withValues(alpha: .09),
    child: InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(22),
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: 7, horizontal: 11),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              Icon(icon, color: color, size: 16),
              const SizedBox(width: 5),
            ],
            Flexible(
              child: Text(
                label,
                style: TextStyle(
                  color: color,
                  fontSize: 10,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            if (onTap != null)
              Icon(Icons.chevron_right, size: 16, color: color),
          ],
        ),
      ),
    ),
  );
}

class LabSessionCard extends StatelessWidget {
  const LabSessionCard({
    super.key,
    required this.code,
    required this.title,
    required this.gps,
    required this.gpsRunning,
    required this.local,
    required this.remote,
    required this.onGps,
    required this.onAlerts,
  });
  final String code, title, gps;
  final bool gpsRunning, local, remote;
  final VoidCallback onGps, onAlerts;

  @override
  Widget build(BuildContext context) => Card(
    margin: const EdgeInsets.only(bottom: 14),
    child: Padding(
      padding: const EdgeInsets.all(18),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            runSpacing: 6,
            spacing: 6,
            children: [
              const Text(
                'MODO DE PRUEBA',
                style: TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1,
                  color: Color(0xff69625e),
                ),
              ),
              LabBadge('Sesión $code'),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            title,
            style: const TextStyle(
              fontSize: 26,
              fontWeight: FontWeight.w900,
              letterSpacing: -.6,
            ),
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              LabBadge(
                gpsRunning ? 'GPS activo' : 'GPS detenido',
                icon: Icons.location_on_outlined,
                color: gpsRunning ? _green : const Color(0xff615b56),
              ),
              LabBadge(
                remote
                    ? 'Avisos activos'
                    : local
                    ? 'Avisos locales'
                    : 'Revisar avisos',
                icon: Icons.notifications_outlined,
                color: remote || local ? _green : _orange,
                onTap: onAlerts,
              ),
            ],
          ),
          const SizedBox(height: 14),
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xfffaf8f6),
              borderRadius: BorderRadius.circular(14),
            ),
            child: Row(
              children: [
                Icon(
                  Icons.my_location,
                  size: 20,
                  color: gpsRunning ? _green : _orange,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    gps,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
          if (!gpsRunning) ...[
            const SizedBox(height: 10),
            FilledButton.icon(
              onPressed: onGps,
              icon: const Icon(Icons.gps_fixed),
              label: const Text('Compartir GPS'),
            ),
          ],
        ],
      ),
    ),
  );
}

class LabOrderCard extends StatelessWidget {
  const LabOrderCard({
    super.key,
    required this.job,
    this.map,
    this.contact,
    this.label,
    this.onPressed,
  });
  final Map job;
  final Widget? map, contact;
  final String? label;
  final VoidCallback? onPressed;

  Widget detail(IconData icon, String text) => Row(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Icon(icon, size: 20, color: const Color(0xffe75012)),
      const SizedBox(width: 10),
      Expanded(
        child: Text(
          text,
          style: const TextStyle(
            color: Color(0xff615b56),
            fontSize: 15,
            fontWeight: FontWeight.w400,
          ),
        ),
      ),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final String stage = job['stage'];
    return Card(
      margin: const EdgeInsets.only(bottom: 14),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 14,
          children: [
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 8,
              runSpacing: 6,
              children: [
                Text(
                  'Pedido #${job["number"]}',
                  style: const TextStyle(
                    fontWeight: FontWeight.w800,
                    fontSize: 19,
                  ),
                ),
                LabBadge(
                  stage,
                  color: switch (stage) {
                    'Listo' || 'Entregado' => _green,
                    'Aceptado' => const Color(0xff2355a7),
                    'Cancelado' => const Color(0xff615b56),
                    _ => _orange,
                  },
                ),
              ],
            ),
            if (stage != 'Cancelado')
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 12),
                child: LinearProgressIndicator(
                  borderRadius: BorderRadius.circular(8),
                  color: _orange,
                  backgroundColor: const Color(0xffffede3),
                  value: switch (stage) {
                    'Entregado' => 1.0,
                    'En camino' => .75,
                    'Aceptado' => .5,
                    _ => .25,
                  },
                ),
              ),
            detail(
              Icons.inventory_2_outlined,
              '${job["qty"]} × ${job["name"]}',
            ),
            detail(
              Icons.location_on_outlined,
              job['address'] ?? 'Destino de prueba',
            ),
            ?map,
            ?contact,
            if (label != null)
              FilledButton(
                onPressed: onPressed,
                child: Text(
                  label!,
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
