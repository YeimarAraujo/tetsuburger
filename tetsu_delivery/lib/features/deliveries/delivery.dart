class Delivery {
  const Delivery({
    required this.id,
    required this.version,
    required this.number,
    required this.neighborhood,
    required this.rate,
    required this.status,
    this.latitude,
    this.longitude,
    this.distanceMeters,
    this.orderStatus,
    this.address,
    this.customerName,
    this.customerPhone,
    this.reference,
    this.paymentMethod,
    this.items = const [],
    this.total,
    this.transfer,
    this.cash,
    this.deliveredAt,
    this.pendingCash = false,
    this.received = false,
    this.accepted = false,
    this.contact,
    this.seconds,
  });

  factory Delivery.fromJson(
    Map<String, dynamic> json, {
    bool active = false,
  }) => Delivery(
    id: json['id'] as String,
    version: (json['version'] as num?)?.toInt() ?? 1,
    number: json['order_number'].toString(),
    neighborhood: (json['neighborhood'] as String?) ?? 'Barrio por confirmar',
    rate: _number(json['rate']),
    status: json['status'] as String,
    latitude: active
        ? _number(json['destination']?['latitude'])?.toDouble()
        : null,
    longitude: active
        ? _number(json['destination']?['longitude'])?.toDouble()
        : null,
    distanceMeters: _number(json['distance_meters']),
    orderStatus: json['order_status'] as String?,
    address: active ? json['address'] as String? : null,
    customerName: active ? json['customer_name'] as String? : null,
    customerPhone: active ? json['customer_phone'] as String? : null,
    reference: active ? json['reference'] as String? : null,
    paymentMethod: active ? json['payment_method'] as String? : null,
    items: active
        ? [
            for (final item in json['items'] ?? [])
              '${item["quantity"]} × ${item["product_name"]}',
          ]
        : const [],
    total: active ? _number(json['total']) : null,
    transfer: active ? _number(json['transfer_amount']) : null,
    cash: active ? _number(json['cash_to_collect']) : null,
    contact: active ? (json['contact'] as Map?)?.cast<String, String>() : null,
    received: json['received_at'] != null,
    accepted: json['accepted_at'] != null,
    seconds: (json['duration_seconds'] as num?)?.toInt(),
    pendingCash: json["pending_cash"] == true,
    deliveredAt: DateTime.tryParse(json['delivered_at']?.toString() ?? ''),
  );

  static num? _number(dynamic value) => num.tryParse(value?.toString() ?? '');

  final double? latitude, longitude;
  final String id;
  final int version;
  final String number;
  final String neighborhood;
  final num? total, transfer;
  final List<String> items;
  final num? rate;
  final String status;
  final num? distanceMeters;
  final String? orderStatus;
  final String? address;
  final String? customerName;
  final String? customerPhone;
  final String? reference;
  final String? paymentMethod;
  final num? cash;
  final DateTime? deliveredAt;
  final bool pendingCash, accepted, received;
  final int? seconds;
  final Map<String, String>? contact;
  bool get canReportHandoff =>
      onTheWay && (paymentMethod == "EFECTIVO" || paymentMethod == "MIXTO");

  bool get requiresOperator => paymentMethod != 'TRANSFERENCIA';
  bool get canCompleteInApp => onTheWay && !requiresOperator;

  bool get onTheWay => orderStatus == 'EN_CAMINO' || status == 'EN_CAMINO';
}

class Driver {
  const Driver({
    required this.name,
    required this.available,
    required this.dispatchEnabled,
    this.tracking = false,
  });

  factory Driver.fromJson(Map<String, dynamic> json) => Driver(
    name: json['name'] as String,
    available: json['available'] == true,
    tracking: json["tracking"] == true,
    dispatchEnabled: json['dispatch_enabled'] == true,
  );

  final String name;
  final bool available;
  final bool dispatchEnabled, tracking;
}

class DashboardData {
  const DashboardData({
    required this.driver,
    this.active,
    this.offers = const [],
    this.assigned = const [],
  });

  final Driver driver;
  final Delivery? active;
  final List<Delivery> offers, assigned;
}
