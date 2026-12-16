import '../../core/config.dart';

class NavigationLinks {
  const NavigationLinks._(this.label, this.coordinates);
  final String label;
  final String? coordinates;

  static NavigationLinks? forStop({
    required bool customer,
    String? address,
    String? neighborhood,
    Uri? route,
  }) {
    final destination = route?.queryParameters['destination']?.trim() ?? '';
    final pair = destination
        .split(',')
        .map((s) => double.tryParse(s.trim()))
        .toList();
    final hasPoint =
        pair.length == 2 &&
        (pair.first?.abs() ?? double.infinity) <= 90 &&
        (pair.last?.abs() ?? double.infinity) <= 180;
    final point = hasPoint ? '${pair.first},${pair.last}' : null;
    var text = (hasPoint ? '' : destination);
    if (text.isEmpty) {
      text = customer ? (address ?? '').trim() : AppConfig.pickupAddress;
    }
    if (text.isEmpty && point == null) return null;
    final area = neighborhood?.trim() ?? '';
    if (customer &&
        text.isNotEmpty &&
        area.isNotEmpty &&
        area != 'Barrio por confirmar' &&
        !text.toLowerCase().contains(area.toLowerCase()) &&
        !text.toLowerCase().contains('barrio:')) {
      text = '$text, $area';
    }
    if (text.isNotEmpty && !text.toLowerCase().contains('valledupar')) {
      text = '$text, Valledupar, Cesar, Colombia';
    }
    return NavigationLinks._(text.isEmpty ? point! : text, point);
  }

  Uri get google => Uri.https('www.google.com', '/maps/dir/', {
    'api': '1',
    'destination': coordinates ?? label,
    'dir_action': 'navigate',
  });

  Uri get waze => Uri.https('waze.com', '/ul', {
    if (coordinates != null) 'll': coordinates! else 'q': label,
    'navigate': 'yes',
    'utm_source': 'tetsu_delivery',
  });

  Uri get apple => Uri.https('maps.apple.com', '/', {
    'daddr': coordinates ?? label,
    'dirflg': 'd',
  });

  Uri get android =>
      Uri.parse('geo:0,0?q=${Uri.encodeComponent(coordinates ?? label)}');
}
