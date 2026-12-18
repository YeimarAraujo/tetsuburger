import 'package:delivery/features/lab/lab_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('El lector solo extrae un código válido de ensayo', () {
    expect(labCode("123456"), "123456");
    expect(
      labCode("https://tetsuburger.vercel.app/ensayo#123456.abc"),
      "123456",
    );
    expect(labCode("https://example.org/pedido#123456.abc"), isNull);
    expect(labCode("abcd"), isNull);
  });
}
