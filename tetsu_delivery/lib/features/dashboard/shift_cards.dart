part of 'dashboard.dart';

const _tangerine = Color(0xffff844c);
const _coal = Color(0xff151311);

class _Metrics extends StatelessWidget {
  const _Metrics(this.data);
  final DashboardData data;
  @override
  Widget build(BuildContext context) {
    final counts = {
      'Asignados': data.assigned.length,
      'Por aceptar': data.assigned.where((d) => !d.accepted).length,
      'Disponibles': data.offers.length,
    };
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        for (final e in counts.entries)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 9),
            decoration: BoxDecoration(
              color: const Color(0xff2c2723),
              borderRadius: BorderRadius.circular(13),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  e.value.toString(),
                  style: const TextStyle(
                    fontWeight: FontWeight.w900,
                    color: _tangerine,
                    fontSize: 21,
                  ),
                ),
                Text(
                  e.key,
                  style: const TextStyle(fontSize: 12, color: Colors.white),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class ChangeCard extends StatefulWidget {
  const ChangeCard(this.due, {super.key});
  final num due;
  @override
  State<ChangeCard> createState() => _ChangeCardState();
}

class _ChangeCardState extends State<ChangeCard> {
  final paid = TextEditingController();
  @override
  void dispose() {
    paid.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final diff = (int.tryParse(paid.text) ?? 0) - widget.due;
    return Material(
      color: _coal,
      borderRadius: BorderRadius.circular(18),
      child: ExpansionTile(
        iconColor: _tangerine,
        collapsedIconColor: _tangerine,
        shape: const Border(),
        title: const Text(
          'Cobrar en efectivo',
          style: TextStyle(color: Colors.white, fontSize: 14),
        ),
        subtitle: Text(
          money(widget.due),
          style: const TextStyle(
            color: _tangerine,
            fontSize: 24,
            fontWeight: FontWeight.w800,
          ),
        ),
        childrenPadding: const EdgeInsets.all(12),
        children: [
          TextField(
            controller: paid,
            keyboardType: TextInputType.number,
            inputFormatters: [
              FilteringTextInputFormatter.digitsOnly,
              LengthLimitingTextInputFormatter(9),
            ],
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(
              filled: true,
              fillColor: Colors.white,
              hintText: 'Efectivo recibido',
            ),
          ),
          Wrap(
            spacing: 6,
            children: [
              for (final amount in <num>{
                widget.due,
                20000,
                50000,
                100000,
              }.where((v) => v >= widget.due))
                ActionChip(
                  label: Text(amount == widget.due ? 'Exacto' : money(amount)),
                  onPressed: () =>
                      setState(() => paid.text = amount.round().toString()),
                ),
            ],
          ),
          if (paid.text.isNotEmpty)
            Text(
              (diff < 0 ? 'Faltan ' : 'Devolver ') + money(diff.abs()),
              style: const TextStyle(
                color: Colors.white,
                fontWeight: FontWeight.bold,
                fontSize: 19,
              ),
            ),
        ],
      ),
    );
  }
}

class _Earnings extends StatefulWidget {
  const _Earnings(this.orders);
  final List<Delivery> orders;
  @override
  State<_Earnings> createState() => _EarningsState();
}

class _EarningsState extends State<_Earnings> {
  int? selected;
  DateTime day(DateTime time) {
    final local = time.toUtc().subtract(const Duration(hours: 5));
    return DateTime.utc(local.year, local.month, local.day);
  }

  @override
  Widget build(BuildContext context) {
    final start = day(DateTime.now()).subtract(const Duration(days: 6));
    final totals = List<num>.filled(7, 0);
    for (final o in widget.orders) {
      if (o.deliveredAt == null) continue;
      final i = day(o.deliveredAt!).difference(start).inDays;
      if (i >= 0 && i < 7) totals[i] += o.rate ?? 0;
    }
    final peak = totals.fold<num>(1, (p, v) => v > p ? v : p);
    final date = start.add(Duration(days: selected ?? 0));
    return Container(
      margin: const EdgeInsets.only(bottom: 18),
      padding: const EdgeInsets.all(18),
      decoration: BoxDecoration(
        color: _coal,
        borderRadius: BorderRadius.circular(24),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            selected == null
                ? 'Tarifas · últimos 7 días'
                : 'Tarifas · ${date.day}/${date.month}',
            style: const TextStyle(color: Colors.white),
          ),
          Text(
            money(
              selected == null
                  ? totals.fold<num>(0, (s, v) => s + v)
                  : totals[selected!],
            ),
            style: const TextStyle(
              color: _tangerine,
              fontSize: 32,
              fontWeight: FontWeight.w900,
            ),
          ),
          const SizedBox(height: 16),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              for (int i = 0; i < 7; i++)
                Expanded(
                  child: Semantics(
                    button: true,
                    label: money(totals[i]),
                    selected: selected == i,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: () =>
                          setState(() => selected = selected == i ? null : i),
                      child: SizedBox(
                        height: 100,
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.end,
                          children: [
                            Container(
                              height: 4 + 42 * totals[i] / peak,
                              width: 22,
                              decoration: BoxDecoration(
                                color: (selected ?? 6) == i
                                    ? _tangerine
                                    : const Color(0xff736961),
                                borderRadius: BorderRadius.circular(5),
                              ),
                            ),
                            Text(
                              'LMXJVSD'[start.add(Duration(days: i)).weekday -
                                  1],
                              style: const TextStyle(
                                color: Colors.white,
                                fontSize: 12,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
          if (widget.orders.length >= 50)
            const Text(
              'Solo las últimas 50 entregas. El total puede ser parcial.',
              style: TextStyle(color: Colors.white70),
            ),
        ],
      ),
    );
  }
}
